"""Member-authorized shared boards, measured receipts and opaque upload staging."""
import hashlib
import io
import json
import re
import threading
import uuid
from datetime import datetime, timedelta, timezone

from flask import g, request
from werkzeug.datastructures import FileStorage

try:
    from .storage import connect, utcnow
except ImportError:
    from storage import connect, utcnow

SCHEMA = '''
CREATE TABLE IF NOT EXISTS decisions (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), author_id INTEGER NOT NULL REFERENCES users(id),
 editor_id INTEGER NOT NULL REFERENCES users(id), source_message_id TEXT REFERENCES messages(id),
 revision INTEGER NOT NULL, content TEXT NOT NULL DEFAULT '', e2ee_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS decisions_room ON decisions(room_id,created_at);
CREATE TABLE IF NOT EXISTS message_commits(message_id TEXT PRIMARY KEY REFERENCES messages(id), committed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS message_journeys(message_id TEXT PRIMARY KEY REFERENCES messages(id), transport_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS decrypt_receipts(message_id TEXT NOT NULL REFERENCES messages(id), user_id INTEGER NOT NULL REFERENCES users(id), device_id TEXT NOT NULL, received_at TEXT NOT NULL, PRIMARY KEY(message_id,user_id,device_id));
CREATE TABLE IF NOT EXISTS resumable_uploads (
 id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), owner_id INTEGER NOT NULL REFERENCES users(id),
 client_id TEXT NOT NULL, e2ee_json TEXT NOT NULL, total_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
 expires_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', message_id TEXT REFERENCES messages(id), UNIQUE(owner_id,client_id));
CREATE TABLE IF NOT EXISTS upload_chunks(upload_id TEXT NOT NULL REFERENCES resumable_uploads(id) ON DELETE CASCADE, part INTEGER NOT NULL, sha256 TEXT NOT NULL, payload BLOB NOT NULL, PRIMARY KEY(upload_id,part));
'''


def register_features(app, helpers):
    db, success, error = helpers['db'], helpers['success'], helpers['APIError']
    auth, body = helpers['require_user'], helpers['json_body']
    access, message_access = helpers['room_access'], helpers['message_access']
    envelope_json, protected = helpers['envelope_json'], helpers['encrypted_room']
    connection = connect(app.config['DATABASE'])
    connection.executescript(SCHEMA)
    connection.close()
    lock = threading.RLock()
    chunk_size = 262144

    def decision_json(row):
        value = dict(row)
        value['e2ee'] = json.loads(value.pop('e2ee_json')) if row['e2ee_json'] else None
        return value

    def decision_payload(data, room, item_id, source, revision):
        if protected(room):
            if set(data) - {'id', 'source_message_id', 'revision', 'e2ee'}:
                raise error('Encrypted boards accept ciphertext only.')
            envelope = data.get('e2ee')
            if not isinstance(envelope, dict) or not isinstance(envelope.get('context'), dict):
                raise error('Provide the encrypted decision envelope.')
            context = dict(envelope['context'])
            if type(context.pop('board_revision', None)) is not int or envelope['context'].get('board_revision') != revision:
                raise error('The encrypted decision revision is invalid.')
            value = dict(envelope, context=context)
            envelope_json(value, room, 'decision', item_id, source)
            return '', json.dumps(envelope, sort_keys=True, separators=(',', ':'))
        if 'e2ee' in data:
            raise error('This board requires server-readable content.')
        return helpers['text'](data.get('content'), 'content', 1, 12000), None

    @app.route('/api/rooms/<room_id>/decisions', methods=['GET', 'POST'])
    @auth
    def decisions(room_id):
        room, _ = access(room_id)
        if request.method == 'GET':
            return success(decisions=[decision_json(row) for row in db().execute('SELECT * FROM decisions WHERE room_id=? ORDER BY created_at,id LIMIT 1000', (room_id,))], editing_policy='members-edit-author-delete')
        helpers['rate_limit']('decisions', 60)
        data = body()
        item_id = data.get('id')
        try:
            if str(uuid.UUID(item_id)) != item_id:
                raise ValueError
        except (ValueError, TypeError, AttributeError):
            raise error('Provide a UUID decision ID.')
        source = data.get('source_message_id')
        if source is not None:
            if not isinstance(source, str) or not 1 <= len(source) <= 100:
                raise error('Provide a valid source message ID.')
            message = message_access(source)
            if message['room_id'] != room_id or message['deleted_at']:
                raise error('Choose an available source message in this room.')
        content, envelope = decision_payload(data, room, item_id, source, 1)
        db().execute('BEGIN IMMEDIATE')
        try:
            previous = db().execute('SELECT * FROM decisions WHERE id=?', (item_id,)).fetchone()
            if previous:
                if previous['room_id'] != room_id or previous['author_id'] != g.user['id'] or previous['content'] != content or previous['e2ee_json'] != envelope or previous['source_message_id'] != source:
                    raise error('This decision ID is already in use.', 409)
                db().rollback()
                return success(decision=decision_json(previous), duplicate=True)
            if db().execute('SELECT COUNT(*) FROM decisions WHERE room_id=?', (room_id,)).fetchone()[0] >= 1000:
                raise error('This board is full.', 409)
            now = utcnow()
            db().execute('INSERT INTO decisions VALUES(?,?,?,?,?,1,?,?,?,?)', (item_id, room_id, g.user['id'], g.user['id'], source, content, envelope, now, now))
            db().commit()
        except Exception:
            db().rollback()
            raise
        return success(201, decision=decision_json(db().execute('SELECT * FROM decisions WHERE id=?', (item_id,)).fetchone()))

    @app.route('/api/rooms/<room_id>/decisions/<item_id>', methods=['PUT', 'PATCH', 'DELETE'])
    @auth
    def change_decision(room_id, item_id):
        room, _ = access(room_id)
        data = body()
        revision = data.get('revision')
        if type(revision) is not int or revision < 1:
            raise error('Provide the current decision revision.')
        db().execute('BEGIN IMMEDIATE')
        try:
            row = db().execute('SELECT * FROM decisions WHERE id=? AND room_id=?', (item_id, room_id)).fetchone()
            if not row:
                raise error('This decision is unavailable.', 404)
            if row['revision'] != revision:
                raise error('This decision changed. Refresh the board before saving.', 409)
            if request.method == 'DELETE':
                if row['author_id'] != g.user['id']:
                    raise error('Only the author can remove this decision.', 403)
                db().execute('DELETE FROM decisions WHERE id=?', (item_id,))
            else:
                if 'source_message_id' in data and data['source_message_id'] != row['source_message_id']:
                    raise error('A decision source cannot be changed.')
                content, envelope = decision_payload(data, room, item_id, row['source_message_id'], revision + 1)
                db().execute('UPDATE decisions SET revision=revision+1,editor_id=?,content=?,e2ee_json=?,updated_at=? WHERE id=?', (g.user['id'], content, envelope, utcnow(), item_id))
            db().commit()
        except Exception:
            db().rollback()
            raise
        if request.method == 'DELETE':
            return success(deleted=True)
        return success(decision=decision_json(db().execute('SELECT * FROM decisions WHERE id=?', (item_id,)).fetchone()))

    @app.route('/api/messages/<message_id>/journey', methods=['GET'])
    @auth
    def journey(message_id):
        message = message_access(message_id)
        if message['deleted_at']:
            raise error('This message is unavailable.', 404)
        recorded = db().execute('SELECT transport_json FROM message_journeys WHERE message_id=?', (message_id,)).fetchone()
        metadata = json.loads(recorded['transport_json'] if recorded else message['encryption_json'])
        events = []
        for name, key in [('server_received', 'server_received_at'), ('noise_acknowledged', 'acknowledged_at')]:
            if metadata.get(key):
                event = {'stage': name, 'at': metadata[key]}
                if name == 'noise_acknowledged' and metadata.get('round_trip_ms') is not None:
                    event['round_trip_ms'] = metadata['round_trip_ms']
                events.append(event)
        commit = db().execute('SELECT committed_at FROM message_commits WHERE message_id=?', (message_id,)).fetchone()
        if commit:
            events.append({'stage': 'database_committed', 'at': commit['committed_at']})
        for row in db().execute('SELECT user_id,device_id,received_at FROM decrypt_receipts WHERE message_id=? ORDER BY received_at', (message_id,)):
            events.append({'stage': 'browser_decrypted', 'at': row['received_at'], 'user_id': row['user_id'], 'device_id': row['device_id'], 'self_reported': True})
        return success(message_id=message_id, client_id=message['client_id'], events=events, scope='Noise acknowledges the server-to-loopback relay hop. Browser decrypt receipts are device reports, not identity verification.')

    @app.post('/api/messages/<message_id>/journey/decrypted')
    @auth
    def decrypted(message_id):
        message = message_access(message_id)
        room, _ = access(message['room_id'])
        if message['deleted_at'] or not protected(room):
            raise error('An available encrypted message is required.')
        data = body()
        device = helpers['request_id'](data.get('device_id'), required=True)
        if set(data) != {'device_id'}:
            raise error('Only an opaque device ID is accepted.')
        helpers['rate_limit']('decrypt_receipts', 120)
        db().execute('BEGIN IMMEDIATE')
        try:
            existing = db().execute('SELECT 1 FROM decrypt_receipts WHERE message_id=? AND user_id=? AND device_id=?', (message_id, g.user['id'], device)).fetchone()
            if not existing and db().execute('SELECT COUNT(*) FROM decrypt_receipts WHERE message_id=? AND user_id=?', (message_id, g.user['id'])).fetchone()[0] >= 20:
                raise error('Receipt device limit reached.', 409)
            db().execute('INSERT OR IGNORE INTO decrypt_receipts VALUES(?,?,?,?)', (message_id, g.user['id'], device, utcnow()))
            db().commit()
        except Exception:
            db().rollback()
            raise
        return success(recorded=True)

    def upload_json(row):
        return {**{key: row[key] for key in ('id', 'room_id', 'client_id', 'total_bytes', 'sha256', 'expires_at', 'status')}, 'chunk_size': chunk_size,
                'received': [part[0] for part in db().execute('SELECT part FROM upload_chunks WHERE upload_id=? ORDER BY part', (row['id'],))]}

    def upload_access(upload_id):
        row = db().execute('SELECT * FROM resumable_uploads WHERE id=? AND owner_id=?', (upload_id, g.user['id'])).fetchone()
        if not row:
            raise error('This upload is unavailable.', 404)
        access(row['room_id'])
        if row['status'] == 'cancelled' or (row['expires_at'] < utcnow() and row['status'] != 'complete'):
            if not db().in_transaction:
                db().execute('DELETE FROM upload_chunks WHERE upload_id=?', (upload_id,))
                db().execute("UPDATE resumable_uploads SET status='cancelled' WHERE id=? AND status='active'", (upload_id,))
                db().commit()
            raise error('This upload expired or was cancelled. Start again.', 410)
        return row

    @app.post('/api/rooms/<room_id>/uploads')
    @auth
    def start_upload(room_id):
        room, _ = access(room_id)
        if not protected(room):
            raise error('Resumable uploads require an encrypted room.')
        helpers['rate_limit']('upload', 20, 300)
        data = body()
        if set(data) != {'client_id', 'e2ee', 'total_bytes', 'sha256'}:
            raise error('Provide only the encrypted upload manifest, size and ciphertext hash.')
        client_id = helpers['request_id'](data['client_id'], required=True)
        envelope = envelope_json(data['e2ee'], room, 'file', client_id)
        size, digest = data['total_bytes'], data['sha256']
        if type(size) is not int or not 16 <= size <= app.config['MAX_FILE_BYTES'] + 16:
            raise error('The encrypted upload size is invalid.', 413)
        if not isinstance(digest, str) or not re.fullmatch('[0-9a-f]{64}', digest):
            raise error('Provide the ciphertext SHA-256 hash.')
        db().execute('BEGIN IMMEDIATE')
        try:
            now = utcnow()
            db().execute("DELETE FROM upload_chunks WHERE upload_id IN (SELECT id FROM resumable_uploads WHERE expires_at<? AND status='active')", (now,))
            db().execute("UPDATE resumable_uploads SET status='cancelled' WHERE expires_at<? AND status='active'", (now,))
            old = db().execute('SELECT * FROM resumable_uploads WHERE owner_id=? AND client_id=?', (g.user['id'], client_id)).fetchone()
            if old:
                if any(old[k] != v for k, v in [('room_id', room_id), ('e2ee_json', envelope), ('total_bytes', size), ('sha256', digest)]):
                    raise error('This request ID is already in use.', 409)
                db().commit()
                return success(upload=upload_json(upload_access(old['id'])), duplicate=True)
            active = db().execute("SELECT COUNT(*),COALESCE(SUM(total_bytes),0) FROM resumable_uploads WHERE owner_id=? AND status='active'", (g.user['id'],)).fetchone()
            used = db().execute('SELECT COALESCE(SUM(a.size),0) FROM attachments a JOIN messages m ON m.id=a.message_id WHERE m.author_id=? AND m.deleted_at IS NULL', (g.user['id'],)).fetchone()[0]
            reserved = db().execute("SELECT COALESCE(SUM(total_bytes),0) FROM resumable_uploads WHERE status='active'").fetchone()[0]
            total = db().execute('SELECT COALESCE(SUM(size),0) FROM attachments').fetchone()[0]
            if active[0] >= 4 or active[1] + used + size > app.config['MAX_STORAGE_BYTES'] or reserved + total + size > app.config['MAX_TOTAL_STORAGE_BYTES']:
                raise error('Upload staging or storage quota reached.', 413)
            upload_id = str(uuid.uuid4())
            expires = (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat(timespec='milliseconds')
            db().execute('INSERT INTO resumable_uploads(id,room_id,owner_id,client_id,e2ee_json,total_bytes,sha256,expires_at) VALUES(?,?,?,?,?,?,?,?)', (upload_id, room_id, g.user['id'], client_id, envelope, size, digest, expires))
            db().commit()
        except Exception:
            db().rollback()
            raise
        return success(201, upload=upload_json(upload_access(upload_id)))

    @app.route('/api/uploads/<upload_id>', methods=['GET', 'DELETE'])
    @auth
    def upload_status(upload_id):
        with lock:
            if request.method == 'DELETE':
                db().execute('BEGIN IMMEDIATE')
                try:
                    row = upload_access(upload_id)
                    if row['status'] == 'complete':
                        raise error('The upload has already completed.', 409)
                    db().execute('DELETE FROM upload_chunks WHERE upload_id=?', (upload_id,))
                    db().execute("UPDATE resumable_uploads SET status='cancelled' WHERE id=?", (upload_id,))
                    db().commit()
                except Exception:
                    db().rollback()
                    raise
                return success(cancelled=True)
            row = upload_access(upload_id)
            return success(upload=upload_json(row))

    @app.put('/api/uploads/<upload_id>/chunks/<int:part>')
    @auth
    def put_chunk(upload_id, part):
        with lock:
            db().execute('BEGIN IMMEDIATE')
            try:
                row = upload_access(upload_id)
                expected = min(chunk_size, row['total_bytes'] - part * chunk_size)
                if row['status'] != 'active' or expected <= 0:
                    raise error('This upload chunk is unavailable.', 409)
                if request.content_length != expected:
                    raise error('The upload chunk has an invalid size.', 413)
                payload = request.get_data(cache=False)
                digest = hashlib.sha256(payload).hexdigest()
                if request.headers.get('X-Chunk-SHA256') != digest or len(payload) != expected:
                    raise error('The upload chunk failed its checksum.')
                old = db().execute('SELECT sha256 FROM upload_chunks WHERE upload_id=? AND part=?', (upload_id, part)).fetchone()
                if old and old[0] != digest:
                    raise error('This chunk number already contains different ciphertext.', 409)
                db().execute('INSERT OR IGNORE INTO upload_chunks VALUES(?,?,?,?)', (upload_id, part, digest, payload))
                db().commit()
            except Exception:
                db().rollback()
                raise
            return success(upload=upload_json(row))

    @app.post('/api/uploads/<upload_id>/complete')
    @auth
    def complete_upload(upload_id):
        with lock:
            row = upload_access(upload_id)
            if row['status'] == 'complete':
                return success(message=helpers['message_json'](message_access(row['message_id'])), duplicate=True)
            parts = db().execute('SELECT part,payload FROM upload_chunks WHERE upload_id=? ORDER BY part', (upload_id,)).fetchall()
            count = (row['total_bytes'] + chunk_size - 1) // chunk_size
            if len(parts) != count or [p['part'] for p in parts] != list(range(count)):
                raise error('Upload all chunks before completing.', 409)
            payload = b''.join(p['payload'] for p in parts)
            if len(payload) != row['total_bytes'] or hashlib.sha256(payload).hexdigest() != row['sha256']:
                raise error('The complete ciphertext failed its integrity check.', 409)
            room, _ = access(row['room_id'])
            upload = FileStorage(stream=io.BytesIO(payload), filename='payload.bin', content_type='application/octet-stream')
            return helpers['upload_encrypted_file'](room, upload, {'client_id': row['client_id'], 'e2ee': row['e2ee_json']}, resume_upload_id=upload_id)
