"""Authenticated, room-authorized API for Noise Chat.

Legacy rooms trust the server with plaintext. Opt-in private rooms accept only
opaque browser-encrypted envelopes. Every message has one canonical DB row.
"""
from __future__ import annotations

from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from functools import wraps
import base64
import binascii
import csv
import hashlib
import hmac
import io
import json
import logging
import mimetypes
import math
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
import uuid
from urllib.parse import quote

from flask import Flask, g, jsonify, redirect, render_template, request, send_file, send_from_directory, session
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash
from cryptography.exceptions import InvalidTag

try:
    from .storage import connect, initialize, utcnow
except ImportError:
    from storage import connect, initialize, utcnow

ROOT = Path(__file__).resolve().parents[1]
logger = logging.getLogger('noise.app')
REACTIONS = {'👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏', '🎉', '✨'}
EXTENSIONS = {'txt', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'json', 'mp4', 'mp3', 'zip', '7z'}
MIME_TYPES = {'txt': 'text/plain', 'csv': 'text/csv', 'json': 'application/json', 'pdf': 'application/pdf',
              'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'gif': 'image/gif', 'webp': 'image/webp'}
E2EE_MODE = 'browser-aesgcm-v1'


class APIError(Exception):
    def __init__(self, message, status=400, errors=None, retry_after=None):
        super().__init__(message)
        self.message, self.status, self.errors = message, status, errors
        self.retry_after = retry_after


def _load_secret(directory):
    configured = os.environ.get('NOISE_SECRET_KEY') or os.environ.get('SECRET_KEY')
    if configured:
        if len(configured) < 32:
            raise RuntimeError('Configure a session secret with at least 32 characters.')
        return configured
    if os.environ.get('NOISE_ENV') == 'production':
        raise RuntimeError('NOISE_SECRET_KEY must be configured in production.')
    path = Path(directory) / 'session-secret'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.parent.chmod(0o700)
    if path.is_symlink():
        raise RuntimeError('The local session secret must not be a symbolic link.')
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        value = path.read_text().strip()
    else:
        value = secrets.token_hex(32)
        with os.fdopen(fd, 'w') as handle:
            handle.write(value)
            handle.flush()
            os.fsync(handle.fileno())
    if len(value) < 32:
        raise RuntimeError('Restore a valid local session secret before starting the application.')
    path.chmod(0o600)
    return value


def create_app(test_config=None):
    app = Flask(__name__)
    supplied_directory = (test_config or {}).get('DATA_DIR') or os.environ.get('NOISE_DATA_DIR')
    directory = Path(supplied_directory or ROOT / '.local').expanduser().resolve()
    # An explicit data directory is an isolation boundary, not just a key-folder
    # preference. Without an override, keep the existing repository data paths.
    records_directory = directory if supplied_directory else ROOT / 'web_ui'
    production = os.environ.get('NOISE_ENV') == 'production'
    app.config.update(
        DATABASE=str(records_directory / 'users.db'),
        LEGACY_CHAT_PATH=str(records_directory / 'chat_data.json'),
        UPLOAD_FOLDER=str(records_directory / 'uploads'), DATA_DIR=str(directory),
        MAX_FILE_BYTES=20 * 1024 * 1024, MAX_CONTENT_LENGTH=20 * 1024 * 1024 + 128 * 1024,
        MAX_E2EE_CIPHERTEXT_BYTES=64 * 1024,
        MAX_STORAGE_BYTES=200 * 1024 * 1024, MAX_TOTAL_STORAGE_BYTES=2 * 1024 * 1024 * 1024,
        MAX_MESSAGE_CHARS=8000, PASSWORD_MIN_LENGTH=12,
        MAX_SAVED_MESSAGES=5000, MAX_EXPORT_MESSAGES=10000, MAX_EXPORT_BYTES=16 * 1024 * 1024,
        SESSION_COOKIE_NAME='noise_session', SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE='Lax', SESSION_COOKIE_SECURE=production,
        PERMANENT_SESSION_LIFETIME=timedelta(hours=12), SESSION_REFRESH_EACH_REQUEST=False,
        RATE_LIMIT_ENABLED=True, TRANSPORT_ENABLED=True,
        CHAT_PORT=int(os.environ.get('NOISE_CHAT_PORT', '0')),
        PUBLIC_BASE_URL=os.environ.get('NOISE_PUBLIC_BASE_URL', ''),
        PRODUCTION=production,
    )
    if test_config:
        app.config.update(test_config)
    app.secret_key = app.config.get('SECRET_KEY') or _load_secret(app.config['DATA_DIR'])
    if os.environ.get('NOISE_TRUST_PROXY') == '1':
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
    trusted = os.environ.get('NOISE_TRUSTED_HOSTS')
    if trusted:
        app.config['TRUSTED_HOSTS'] = [value.strip() for value in trusted.split(',') if value.strip()]
    app.extensions['noise_files'] = initialize(app.config['DATABASE'], app.config['LEGACY_CHAT_PATH'],
                                              app.config['UPLOAD_FOLDER'], app.config['DATA_DIR'])
    manager = app.config.get('TRANSPORT_MANAGER')
    if manager is None and app.config['TRANSPORT_ENABLED']:
        try:
            from .transport import TransportManager
        except ImportError:
            from transport import TransportManager
        manager = TransportManager(data_dir=app.config['DATA_DIR'], host='127.0.0.1',
                                   port=app.config['CHAT_PORT'], autostart=True)
    app.extensions['noise_transport'] = manager
    rate_windows = defaultdict(deque)
    rate_lock = threading.Lock()
    last_rate_cleanup = [0.0]
    jobs = {}
    jobs_lock = threading.Lock()
    benchmark_lock = threading.Lock()
    app.extensions['noise_jobs'] = jobs

    def db():
        if 'db' not in g:
            g.db = connect(app.config['DATABASE'])
        return g.db

    @app.teardown_appcontext
    def close_database(error=None):
        connection = g.pop('db', None)
        if connection is not None:
            connection.close()

    def success(http_status=200, **data):
        return jsonify(success=True, **data), http_status

    def record_message_commit(message_id, metadata):
        # Keep original-send measurements immutable when later edits replace
        # the message's current transport metadata. Never copy payload fields.
        observed = {key: metadata[key] for key in ('server_received_at', 'acknowledged_at', 'round_trip_ms') if key in metadata}
        db().execute('INSERT OR IGNORE INTO message_commits VALUES(?,?)', (message_id, utcnow()))
        db().execute('INSERT OR IGNORE INTO message_journeys VALUES(?,?)', (message_id, json.dumps(observed)))
        db().commit()

    def user_public(user):
        return {'id': user['id'], 'username': user['username'],
                'display_name': user['display_name'] or user['username'],
                'email': user['email'] or '', 'avatar_color': user['avatar_color'] or '#246b52',
                'created_at': user['created_at']}

    def json_body():
        value = request.get_json(silent=True)
        if not isinstance(value, dict):
            raise APIError('Send a JSON object with the required fields.')
        return value

    def text(value, field, minimum=0, maximum=200, strip=True):
        if not isinstance(value, str):
            raise APIError(f'{field} must be text.', errors={field: 'Enter text.'})
        value = value.strip() if strip else value
        if not minimum <= len(value) <= maximum or '\x00' in value:
            raise APIError(f'{field} must contain {minimum}–{maximum:,} characters.',
                           errors={field: f'Use {minimum}–{maximum:,} characters.'})
        return value

    def require_user(fn):
        @wraps(fn)
        def wrapped(*args, **kwargs):
            if g.user is None:
                raise APIError('Your session has ended. Sign in to continue.', 401)
            return fn(*args, **kwargs)
        return wrapped

    def rate_limit(group, maximum, window=60):
        if not app.config['RATE_LIMIT_ENABLED']:
            return
        identity = f'u:{g.user["id"]}' if getattr(g, 'user', None) else f'ip:{request.remote_addr}'
        key = (group, identity)
        now = time.monotonic()
        with rate_lock:
            if now - last_rate_cleanup[0] > 30:
                for stale in list(rate_windows):
                    if not rate_windows[stale] or rate_windows[stale][-1] < now - 600:
                        rate_windows.pop(stale, None)
                last_rate_cleanup[0] = now
            if key not in rate_windows and len(rate_windows) >= 20000:
                raise APIError('The server is busy. Wait a minute and try again.', 503)
            queue = rate_windows[key]
            while queue and queue[0] <= now - window:
                queue.popleft()
            if len(queue) >= maximum:
                retry_after = max(1, math.ceil(queue[0] + window - now))
                raise APIError(f'Too many requests. Try again in {retry_after} seconds.', 429, retry_after=retry_after)
            queue.append(now)

    def csrf_token():
        if 'csrf' not in session:
            session['csrf'] = secrets.token_urlsafe(32)
        return session['csrf']

    def new_session(user):
        previous_token = session.get('sid')
        if isinstance(previous_token, str):
            db().execute('DELETE FROM auth_sessions WHERE token_hash=?', (hashlib.sha256(previous_token.encode()).hexdigest(),))
        session.clear()
        token = secrets.token_urlsafe(32)
        now = datetime.now(timezone.utc)
        db().execute('INSERT INTO auth_sessions(token_hash,user_id,auth_version,created_at,expires_at) VALUES(?,?,?,?,?)',
                     (hashlib.sha256(token.encode()).hexdigest(), user['id'], user['auth_version'], now.isoformat(),
                      (now + app.config['PERMANENT_SESSION_LIFETIME']).isoformat()))
        db().execute('DELETE FROM auth_sessions WHERE expires_at < ?', (now.isoformat(),))
        db().commit()
        session.update(sid=token, csrf=secrets.token_urlsafe(32))
        session.permanent = True
        g.user = user

    def room_access(room_id, member=True):
        room = db().execute('SELECT * FROM rooms WHERE id=?', (room_id,)).fetchone()
        if room is None:
            raise APIError('This room is unavailable.', 404)
        membership = db().execute('SELECT * FROM memberships WHERE room_id=? AND user_id=?', (room_id, g.user['id'])).fetchone()
        if not membership and (member or room['visibility'] == 'private'):
            raise APIError('Join this room before opening its conversation.' if room['visibility'] == 'public' else 'This room is unavailable.', 403 if room['visibility'] == 'public' else 404)
        return room, membership

    def message_access(message_id):
        message = db().execute('SELECT * FROM messages WHERE id=?', (message_id,)).fetchone()
        if message is None:
            raise APIError('This message is unavailable.', 404)
        room_access(message['room_id'])
        return message

    def transport_status():
        if not manager:
            return {'connected': False, 'available': False, 'message': 'The Noise transport is not configured.'}
        try:
            return manager.status(g.user['id'] if g.user else None)
        except Exception:
            return {'connected': False, 'available': False, 'message': 'The Noise transport is unavailable.'}

    def establish_transport():
        if not manager:
            raise APIError('The Noise transport is unavailable. Retry the connection.', 503)
        try:
            return manager.connect(g.user['id'], g.user['username'])
        except Exception as error:
            logger.warning('Transport connection failed: %s', type(error).__name__)
            raise APIError('The Noise transport could not connect. Retry in a moment.', 503) from error

    def encrypted_transport(payload):
        establish_transport()
        try:
            metadata = manager.send(g.user['id'], payload)
            metadata['acknowledged_at'] = utcnow()
            return metadata
        except Exception as error:
            logger.warning('Transport delivery failed: %s', type(error).__name__)
            raise APIError('This message was not sent. Your draft is safe; reconnect and retry.', 503) from error

    def encrypted_room(room):
        return room['encryption_mode'] == E2EE_MODE

    def request_id(value, required=False):
        if value is None and not required:
            return None
        if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_.-]{1,100}', value):
            raise APIError('The message request ID is invalid.')
        return value

    def envelope_json(value, room, kind, client_id, parent_id=None):
        """Validate routing/format only. Authentication of ciphertext is client-side.

        Exact fields prevent callers from accidentally persisting plaintext as
        arbitrary envelope metadata. Canonical serialization makes retries exact.
        """
        if not isinstance(value, dict) or set(value) != {'v', 'alg', 'kid', 'iv', 'ct', 'context'}:
            raise APIError('Provide a supported browser-encrypted envelope.')
        if type(value['v']) is not int or value['v'] != 1 or value['alg'] != 'A256GCM':
            raise APIError('This browser-encryption version is not supported.')
        if not isinstance(value['kid'], str) or not re.fullmatch(r'[0-9a-f]{64}', value['kid']) or value['kid'] != room['key_id']:
            raise APIError('This encrypted envelope belongs to a different room key.')
        context = value['context']
        if not isinstance(context, dict) or set(context) != {'room_id', 'kind', 'client_id', 'sender_id', 'parent_id', 'revision_id'}:
            raise APIError('The encrypted envelope context is invalid.')
        expected = {'room_id': room['id'], 'kind': kind, 'client_id': client_id,
                    'sender_id': str(g.user['id']), 'parent_id': parent_id}
        if any(context.get(key) != expected_value or type(context.get(key)) is not type(expected_value)
               for key, expected_value in expected.items()):
            raise APIError('The encrypted envelope context does not match this request.')
        revision = context['revision_id']
        try:
            if not isinstance(revision, str) or str(uuid.UUID(revision)) != revision:
                raise ValueError
        except (ValueError, AttributeError):
            raise APIError('The encrypted envelope revision ID is invalid.') from None
        for field, minimum, maximum in [('iv', 12, 12), ('ct', 16, app.config['MAX_E2EE_CIPHERTEXT_BYTES'])]:
            encoded = value[field]
            if not isinstance(encoded, str) or len(encoded) > (maximum * 4 + 2) // 3 or not re.fullmatch(r'[A-Za-z0-9_-]+', encoded):
                raise APIError('The encrypted envelope has invalid or oversized ciphertext.')
            try:
                decoded = base64.b64decode(encoded + '=' * (-len(encoded) % 4), altchars=b'-_', validate=True)
            except (ValueError, binascii.Error):
                raise APIError('The encrypted envelope encoding is invalid.') from None
            if not minimum <= len(decoded) <= maximum or base64.urlsafe_b64encode(decoded).rstrip(b'=').decode() != encoded:
                raise APIError('The encrypted envelope encoding or size is invalid.')
        return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True)

    def encrypted_body(data, allowed):
        if set(data) - set(allowed):
            raise APIError('Encrypted rooms accept ciphertext only; remove plaintext fields.')

    def browser_transport(envelope):
        # Base64 expands valid browser messages beyond the legacy relay's
        # 32,000-byte content cap. Every fragment is independently acknowledged;
        # the database retains the exact complete envelope, never a truncation.
        chunks = [envelope[offset:offset + 24000] for offset in range(0, len(envelope), 24000)]
        if len(chunks) == 1:
            metadata = encrypted_transport(envelope)
        else:
            digest = hashlib.sha256(envelope.encode('ascii')).hexdigest()
            for index, chunk in enumerate(chunks):
                metadata = encrypted_transport(json.dumps({'kind': 'browser-e2ee-fragment', 'sha256': digest,
                    'part': index + 1, 'parts': len(chunks), 'data': chunk}, separators=(',', ':')))
        metadata.update(browser_encrypted=True, transport_chunks=len(chunks),
                        envelope_bytes=len(envelope), payload_kind='browser_ciphertext',
                        scope='The browser encrypted this payload. Noise acknowledged every opaque envelope fragment; the server stores ciphertext and routing metadata.')
        return metadata

    def message_json(message):
        author = db().execute('SELECT id,username,display_name,avatar_color FROM users WHERE id=?', (message['author_id'],)).fetchone()
        sender = author['username'] if author else (message['legacy_sender'] or 'Imported message')
        deleted = bool(message['deleted_at'])
        room = db().execute('SELECT * FROM rooms WHERE id=?', (message['room_id'],)).fetchone()
        protected = encrypted_room(room)
        reactions = defaultdict(list)
        if not deleted and not protected:
            for reaction in db().execute('SELECT r.emoji,u.username FROM reactions r JOIN users u ON u.id=r.user_id WHERE r.message_id=? ORDER BY r.created_at', (message['id'],)):
                reactions[reaction['emoji']].append(reaction['username'])
            for reaction in db().execute('SELECT emoji,username FROM legacy_reactions WHERE message_id=?', (message['id'],)):
                if reaction['username'] not in reactions[reaction['emoji']]:
                    reactions[reaction['emoji']].append(reaction['username'])
        metadata = json.loads(message['encryption_json'] or '{}')
        metadata.pop('full_encrypted_hex', None)
        value = {'id': message['id'], 'message_id': message['id'], 'seq': message['seq'],
                 'room_id': message['room_id'], 'sender_id': message['author_id'], 'sender': sender,
                 'room_name': room['name'], 'encryption_mode': room['encryption_mode'], 'key_id': room['key_id'],
                 'e2ee': json.loads(message['e2ee_json']) if not deleted and message['e2ee_json'] else None,
                 'client_id': message['client_id'],
                 'display_name': (author['display_name'] or sender) if author else sender,
                 'avatar_color': (author['avatar_color'] or '#246b52') if author else '#65776d',
                 'content': '[Message deleted]' if deleted else ('' if protected else message['content']), 'timestamp': message['created_at'],
                 'type': message['type'], 'edited': bool(message['edited_at']), 'last_edited': message['edited_at'],
                 'deleted': deleted, 'reactions': dict(reactions), 'parent_id': message['parent_id'],
                 'is_saved': bool(not deleted and g.user and db().execute(
                     'SELECT 1 FROM saved_messages WHERE user_id=? AND message_id=?',
                     (g.user['id'], message['id'])).fetchone()),
                 'encryption': metadata,
                 'edit_history': [] if deleted else [
                     {'content': '' if protected else row['content'], 'edited_at': row['edited_at'],
                      **({'e2ee': json.loads(row['e2ee_json']) if row['e2ee_json'] else None,
                          'room_id': message['room_id'], 'client_id': message['client_id'], 'sender_id': message['author_id'],
                          'parent_id': message['parent_id'], 'encryption_mode': room['encryption_mode'], 'key_id': room['key_id']} if protected else {})}
                     for row in db().execute('SELECT content,edited_at,e2ee_json FROM message_versions WHERE message_id=? ORDER BY id', (message['id'],))],
                 'encrypted_reactions': [] if deleted or not protected else [
                     {'sender_id': row['user_id'], 'sender': row['username'], 'e2ee': json.loads(row['e2ee_json'])}
                     for row in db().execute('SELECT r.*,u.username FROM encrypted_reactions r JOIN users u ON u.id=r.user_id WHERE r.message_id=? ORDER BY r.user_id', (message['id'],))]}
        if message['parent_id']:
            parent = db().execute('SELECT m.*,u.username FROM messages m LEFT JOIN users u ON u.id=m.author_id WHERE m.id=? AND m.room_id=?',
                                  (message['parent_id'], message['room_id'])).fetchone()
            if parent:
                value['parent'] = {'id': parent['id'], 'message_id': parent['id'], 'sender': parent['username'] or parent['legacy_sender'] or 'Imported message',
                                   'content': '[Message deleted]' if parent['deleted_at'] else ('' if protected else parent['content']), 'deleted': bool(parent['deleted_at']),
                                   'room_id': parent['room_id'], 'sender_id': parent['author_id'], 'client_id': parent['client_id'],
                                   'type': parent['type'], 'parent_id': parent['parent_id'], 'encryption_mode': room['encryption_mode'], 'key_id': room['key_id'],
                                   'e2ee': json.loads(parent['e2ee_json']) if not parent['deleted_at'] and parent['e2ee_json'] else None}
        attachment = db().execute('SELECT * FROM attachments WHERE message_id=?', (message['id'],)).fetchone()
        if attachment and not deleted:
            value['file_info'] = {'id': attachment['id'], 'filename': attachment['original_name'], 'size': attachment['size'],
                                  'mime_type': attachment['mime_type'], 'url': '/api/files/' + attachment['id'],
                                  'download_url': '/api/files/' + attachment['id'], 'sha256': attachment['sha256'],
                                  'encrypted_at_rest': True}
            if protected:
                value['file_info'].update(browser_encrypted=True, encryption_mode=E2EE_MODE,
                                          ciphertext_sha256=attachment['sha256'])
        return value

    def room_json(room):
        membership = db().execute('SELECT * FROM memberships WHERE room_id=? AND user_id=?', (room['id'], g.user['id'])).fetchone()
        count = db().execute('SELECT COUNT(*) FROM memberships WHERE room_id=?', (room['id'],)).fetchone()[0]
        value = {'id': room['id'], 'name': room['name'], 'description': room['description'], 'visibility': room['visibility'],
                 'encryption_mode': room['encryption_mode'], 'key_id': room['key_id'],
                 'is_member': bool(membership), 'member_count': count, 'created_by': room['creator_id'], 'created_at': room['created_at'],
                 'role': 'owner' if room['creator_id'] == g.user['id'] else ('member' if membership else None),
                 'unread_count': 0, 'last_message': None}
        if membership:
            value['invite_code'] = room['invite_code'] if room['visibility'] == 'private' else None
            value['unread_count'] = db().execute('SELECT COUNT(*) FROM messages WHERE room_id=? AND seq>? AND (author_id IS NULL OR author_id!=?)',
                                                 (room['id'], membership['last_read_seq'], g.user['id'])).fetchone()[0]
            last = db().execute('SELECT * FROM messages WHERE room_id=? ORDER BY seq DESC LIMIT 1', (room['id'],)).fetchone()
            if last:
                value['last_message'] = message_json(last)
        return value

    @app.before_request
    def security_boundary():
        g.user = None
        g.style_nonce = secrets.token_urlsafe(24)
        if app.config['PRODUCTION'] and not request.is_secure and request.path != '/health':
            raise APIError('HTTPS is required for this deployment.', 400)
        if request.path.startswith('/static/'):
            relative = request.path.removeprefix('/static/')
            if relative not in {'brand.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg'}:
                segments = relative.split('/')
                allowed_suffixes = {'.js', '.css', '.woff', '.woff2', '.ttf', '.otf', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif'}
                build_root = Path(app.static_folder) / 'build'
                candidate = Path(app.static_folder) / relative
                if (not relative.startswith('build/') or any(not segment or segment.startswith('.') for segment in segments)
                        or (candidate.suffix.lower() not in allowed_suffixes and relative != 'build/offline-assets.json') or build_root.is_symlink()
                        or not candidate.resolve().is_relative_to(build_root.resolve())):
                    raise APIError('This asset is unavailable.', 404)
            return None
        token = session.get('sid')
        if isinstance(token, str):
            found = db().execute('''SELECT u.* FROM auth_sessions s JOIN users u ON u.id=s.user_id
                                    WHERE s.token_hash=? AND s.auth_version=u.auth_version AND s.expires_at>?''',
                                 (hashlib.sha256(token.encode()).hexdigest(), utcnow())).fetchone()
            if found:
                g.user = found
                seen = found['last_seen_at']
                if not seen or (datetime.now(timezone.utc) - datetime.fromisoformat(seen)).total_seconds() > 30:
                    db().execute('UPDATE users SET last_seen_at=? WHERE id=?', (utcnow(), found['id']))
                    db().commit()
            else:
                session.clear()
        if request.path.startswith('/api/'):
            rate_limit('all', 600, 60)
            if request.method in ('POST', 'PUT', 'PATCH', 'DELETE'):
                origin = request.headers.get('Origin')
                if origin and origin.rstrip('/') != request.host_url.rstrip('/'):
                    raise APIError('This request came from another site. Reload this page and retry.', 403)
                provided = request.headers.get('X-CSRF-Token', '')
                expected = session.get('csrf', '')
                if not isinstance(provided, str) or not expected or not hmac.compare_digest(provided.encode(), expected.encode()):
                    raise APIError('This page has expired. Reload it and try again.', 403)

    @app.after_request
    def security_headers(response):
        style_nonce = getattr(g, 'style_nonce', None) or secrets.token_urlsafe(24)
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['X-Frame-Options'] = 'DENY'
        response.headers['Referrer-Policy'] = 'same-origin'
        response.headers['Permissions-Policy'] = 'camera=(self), microphone=(), geolocation=()'
        response.headers.setdefault('Content-Security-Policy', f"default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'nonce-{style_nonce}'; style-src-attr 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        if request.is_secure:
            response.headers['Strict-Transport-Security'] = 'max-age=31536000'
        if request.path == '/service-worker.js':
            response.headers['Cache-Control'] = 'no-cache'
        elif request.path.startswith('/api/') or not request.path.startswith('/static/'):
            response.headers['Cache-Control'] = 'no-store'
        elif request.path.endswith(('.js', '.css', '.woff2')):
            response.headers['Cache-Control'] = 'public, max-age=0, must-revalidate'
        if response.status_code == 429 and 'Retry-After' not in response.headers:
            response.headers['Retry-After'] = '60'
        return response

    @app.errorhandler(APIError)
    def api_error(error):
        response = jsonify(success=False, message=error.message, errors=error.errors or {})
        response.status_code = error.status
        if error.retry_after:
            response.headers['Retry-After'] = str(error.retry_after)
        return response

    @app.errorhandler(413)
    def upload_too_large(error):
        return jsonify(success=False, message='This file is too large. Choose a file up to 20 MB.'), 413

    @app.errorhandler(Exception)
    def unexpected(error):
        if isinstance(error, HTTPException):
            return jsonify(success=False, message=error.description), error.code
        logger.exception('Request failed: %s %s', request.method, request.path)
        return jsonify(success=False, message='The server could not complete this request. Please retry.'), 500

    @app.get('/health')
    def health():
        return success(status='ok', service='Noise Chat', version='2')

    @app.get('/')
    @app.get('/login')
    @app.get('/signup')
    @app.get('/app')
    def frontend():
        return render_template('frontend.html')

    @app.get('/service-worker.js')
    def service_worker():
        response = send_from_directory(app.static_folder, 'service-worker.js', mimetype='application/javascript')
        response.headers['Cache-Control'] = 'no-cache'
        response.headers['Service-Worker-Allowed'] = '/'
        return response

    @app.get('/manifest.webmanifest')
    def manifest():
        return send_from_directory(app.static_folder, 'manifest.webmanifest', mimetype='application/manifest+json')

    @app.get('/offline')
    def offline():
        return send_from_directory(app.static_folder, 'offline.html', mimetype='text/html')

    @app.get('/api/session')
    def get_session():
        return success(user=user_public(g.user) if g.user else None, csrf_token=csrf_token(),
                       limits={'max_message_chars': app.config['MAX_MESSAGE_CHARS'], 'max_file_bytes': app.config['MAX_FILE_BYTES'],
                               'max_storage_bytes': app.config['MAX_STORAGE_BYTES'],
                               'password_min_length': app.config['PASSWORD_MIN_LENGTH']},
                       transport=transport_status(),
                       security={'mode': 'per-room', 'browser_e2ee': True, 'supported_room_modes': ['server-readable', E2EE_MODE], 'attachments_encrypted_at_rest': True,
                                 'messages_encrypted_at_rest': False, 'https': request.is_secure},
                       capabilities={'gif_provider': bool(os.environ.get('GIPHY_API_KEY')), 'external_link_previews': False,
                                     'browser_e2ee': E2EE_MODE, 'encrypted_reactions': True})

    @app.post('/api/auth/signup')
    def signup():
        rate_limit('signup', 10, 300)
        data = json_body()
        username = text(data.get('username', ''), 'username', 3, 32)
        if not re.fullmatch(r'[A-Za-z0-9_.-]+', username):
            raise APIError('Use letters, numbers, dots, hyphens or underscores for your username.', errors={'username': 'Use letters, numbers, dots, hyphens or underscores.'})
        password = text(data.get('password', ''), 'password', app.config['PASSWORD_MIN_LENGTH'], 256, strip=False)
        email = text(data.get('email', ''), 'email', 0, 254)
        if email and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
            raise APIError('Enter a valid email address, or leave it blank.', errors={'email': 'Enter a valid email address.'})
        created_at = utcnow()
        try:
            cursor = db().execute('INSERT INTO users(username,email,password_hash,created_at,display_name,avatar_color) VALUES(?,?,?,?,?,?)',
                                  (username, email, generate_password_hash(password), created_at, username, '#246b52'))
            uid = cursor.lastrowid
            db().execute("INSERT INTO memberships(room_id,user_id,joined_at) VALUES('main',?,?)", (uid, created_at))
            db().commit()
        except sqlite3.IntegrityError:
            db().rollback()
            raise APIError('That username is already taken. Choose another one.', 409, {'username': 'This username is taken.'})
        user = db().execute('SELECT * FROM users WHERE id=?', (uid,)).fetchone()
        new_session(user)
        try:
            establish_transport()
        except APIError:
            pass
        return success(201, user=user_public(user), csrf_token=csrf_token(), transport=transport_status())

    @app.post('/api/auth/login')
    def login():
        rate_limit('login', 20, 300)
        data = json_body()
        username = text(data.get('username', ''), 'username', 1, 64)
        password = text(data.get('password', ''), 'password', 1, 256, strip=False)
        user = db().execute('SELECT * FROM users WHERE username=? COLLATE NOCASE', (username,)).fetchone()
        # A valid fixed hash keeps unknown-user checks computationally comparable.
        if '_DUMMY_PASSWORD_HASH' not in app.config:
            app.config['_DUMMY_PASSWORD_HASH'] = generate_password_hash(secrets.token_urlsafe(24))
        dummy_hash = app.config['_DUMMY_PASSWORD_HASH']
        valid = check_password_hash(user['password_hash'] if user else dummy_hash, password)
        if not user or not valid:
            raise APIError('The username or password is incorrect.', 401, {'password': 'Check your username and password.'})
        new_session(user)
        try:
            establish_transport()
        except APIError:
            pass
        return success(user=user_public(user), csrf_token=csrf_token(), transport=transport_status())

    @app.post('/api/auth/logout')
    @require_user
    def logout():
        uid = g.user['id']
        db().execute('DELETE FROM auth_sessions WHERE token_hash=?', (hashlib.sha256(session['sid'].encode()).hexdigest(),))
        db().commit()
        remaining = db().execute('SELECT COUNT(*) FROM auth_sessions WHERE user_id=? AND expires_at>?', (uid, utcnow())).fetchone()[0]
        if manager and not remaining:
            manager.disconnect(uid)
        session.clear()
        return success(user=None, csrf_token=csrf_token())

    @app.post('/api/transport/reconnect')
    @require_user
    def reconnect_transport():
        rate_limit('reconnect', 20)
        return success(transport=establish_transport())

    @app.get('/api/rooms')
    @require_user
    def list_rooms():
        result = db().execute('''SELECT r.* FROM rooms r WHERE r.visibility='public' OR EXISTS
                                (SELECT 1 FROM memberships m WHERE m.room_id=r.id AND m.user_id=?)
                                ORDER BY r.id!='main',r.created_at,r.name''', (g.user['id'],)).fetchall()
        return success(rooms=[room_json(room) for room in result])

    @app.get('/api/rooms/<room_id>')
    @require_user
    def get_room(room_id):
        room, _ = room_access(room_id, member=False)
        return success(room=room_json(room))

    @app.post('/api/rooms')
    @require_user
    def create_room():
        rate_limit('create_room', 10, 300)
        data = json_body()
        name = text(data.get('name', ''), 'name', 1, 80)
        description = text(data.get('description', ''), 'description', 0, 300)
        visibility = data.get('visibility', 'public')
        if visibility not in ('public', 'private'):
            raise APIError('Choose public or private room visibility.')
        mode = data.get('encryption_mode', 'server-readable')
        key_id = data.get('key_id')
        if mode not in ('server-readable', E2EE_MODE):
            raise APIError('Choose a supported room encryption mode.')
        if mode == E2EE_MODE:
            if visibility != 'private':
                raise APIError('Browser-encrypted rooms must be private.')
            if not isinstance(key_id, str) or not re.fullmatch(r'[0-9a-f]{64}', key_id):
                raise APIError('Provide the browser-generated room key identifier.')
        elif key_id is not None:
            raise APIError('A room key identifier requires browser encryption.')
        room_id = str(uuid.uuid4())
        now = utcnow()
        db().execute('INSERT INTO rooms(id,name,description,visibility,creator_id,invite_code,created_at,updated_at,encryption_mode,key_id) VALUES(?,?,?,?,?,?,?,?,?,?)',
                     (room_id, name, description, visibility, g.user['id'], secrets.token_urlsafe(24) if visibility == 'private' else None, now, now, mode, key_id))
        db().execute('INSERT INTO memberships(room_id,user_id,joined_at) VALUES(?,?,?)', (room_id, g.user['id'], now))
        db().commit()
        return success(201, room=room_json(db().execute('SELECT * FROM rooms WHERE id=?', (room_id,)).fetchone()))

    @app.post('/api/rooms/<room_id>/join')
    @require_user
    def join_room(room_id):
        rate_limit('join_room', 30)
        room = db().execute('SELECT * FROM rooms WHERE id=?', (room_id,)).fetchone()
        if not room:
            raise APIError('This room is unavailable.', 404)
        existing = db().execute('SELECT 1 FROM memberships WHERE room_id=? AND user_id=?', (room_id, g.user['id'])).fetchone()
        if room['visibility'] == 'private' and not existing:
            data = json_body()
            supplied = data.get('invite_code', '')
            if not room['invite_code'] or not isinstance(supplied, str) or not hmac.compare_digest(supplied.encode(), room['invite_code'].encode()):
                raise APIError('This private room needs a valid invitation link.', 403)
        db().execute('INSERT OR IGNORE INTO memberships(room_id,user_id,joined_at) VALUES(?,?,?)', (room_id, g.user['id'], utcnow()))
        db().commit()
        return success(room=room_json(room))

    @app.post('/api/rooms/<room_id>/leave')
    @require_user
    def leave_room(room_id):
        room_access(room_id)
        if room_id == 'main':
            raise APIError('The Main Room is your shared starting point and cannot be left.')
        db().execute('DELETE FROM memberships WHERE room_id=? AND user_id=?', (room_id, g.user['id']))
        db().commit()
        return success(message='You left the room.')

    @app.post('/api/rooms/<room_id>/read')
    @require_user
    def mark_read(room_id):
        room_access(room_id)
        maximum = db().execute('SELECT COALESCE(MAX(seq),0) FROM messages WHERE room_id=?', (room_id,)).fetchone()[0]
        data = request.get_json(silent=True) or {}
        if not isinstance(data, dict):
            raise APIError('Send a valid read position.')
        position = data.get('last_read_seq', maximum)
        if isinstance(position, bool) or not isinstance(position, int) or position < 0:
            raise APIError('The read position is invalid.')
        position = min(position, maximum)
        db().execute('UPDATE memberships SET last_read_seq=MAX(last_read_seq,?) WHERE room_id=? AND user_id=?', (position, room_id, g.user['id']))
        db().commit()
        return success(last_read_seq=position)

    @app.get('/api/rooms/<room_id>/messages')
    @require_user
    def messages(room_id):
        room, _ = room_access(room_id)
        try:
            limit = max(1, min(int(request.args.get('limit', 50)), 100))
            before = int(request.args['before']) if request.args.get('before') else None
        except (ValueError, TypeError):
            raise APIError('The message page cursor is invalid.')
        around = request.args.get('around')
        if around:
            target = db().execute('SELECT seq FROM messages WHERE id=? AND room_id=?', (around, room_id)).fetchone()
            if target is None:
                raise APIError('This message is unavailable in this room.', 404)
            older = db().execute('SELECT * FROM messages WHERE room_id=? AND seq<=? ORDER BY seq DESC LIMIT ?',
                                 (room_id, target['seq'], limit // 2 + 1)).fetchall()
            newer = db().execute('SELECT * FROM messages WHERE room_id=? AND seq>? ORDER BY seq ASC LIMIT ?',
                                 (room_id, target['seq'], max(0, limit - len(older)))).fetchall()
            found = list(reversed(older)) + list(newer)
            has_more = bool(found and db().execute('SELECT 1 FROM messages WHERE room_id=? AND seq<? LIMIT 1', (room_id, found[0]['seq'])).fetchone())
            return success(messages=[message_json(message) for message in found], has_more=has_more,
                           next_cursor=found[0]['seq'] if has_more else None, room=room_json(room), around=around)
        query, params = 'SELECT * FROM messages WHERE room_id=?', [room_id]
        if before:
            query += ' AND seq<?'
            params.append(before)
        query += ' ORDER BY seq DESC LIMIT ?'
        params.append(limit + 1)
        found = db().execute(query, params).fetchall()
        has_more = len(found) > limit
        found = found[:limit]
        return success(messages=[message_json(message) for message in reversed(found)], has_more=has_more,
                       next_cursor=found[-1]['seq'] if has_more and found else None, room=room_json(room))

    @app.get('/api/saved')
    @require_user
    def saved_messages():
        rate_limit('saved_list', 120)
        try:
            limit = int(request.args.get('limit', '50'))
            cursor = int(request.args['cursor']) if 'cursor' in request.args else None
            if not 1 <= limit <= 100 or (cursor is not None and not 1 <= cursor <= 9223372036854775807):
                raise ValueError
        except (ValueError, TypeError):
            raise APIError('Use a valid saved-message cursor and a page size from 1 to 100.')
        # Membership is checked at read time. A bookmark is only a reference,
        # never a second plaintext copy that could outlive room access/deletion.
        available = '''FROM saved_messages s JOIN messages m ON m.id=s.message_id
                       JOIN memberships rm ON rm.room_id=m.room_id AND rm.user_id=s.user_id
                       WHERE s.user_id=? AND m.deleted_at IS NULL'''
        total = db().execute('SELECT COUNT(*) ' + available, (g.user['id'],)).fetchone()[0]
        params = [g.user['id']]
        paging = ''
        if cursor is not None:
            paging = ' AND s.id<?'
            params.append(cursor)
        found = db().execute('SELECT m.*,s.id AS saved_id,s.created_at AS saved_at ' + available + paging +
                             ' ORDER BY s.id DESC LIMIT ?', (*params, limit + 1)).fetchall()
        has_more = len(found) > limit
        page = found[:limit]
        return success(messages=[dict(message_json(message), saved_at=message['saved_at']) for message in page],
                       has_more=has_more, next_cursor=page[-1]['saved_id'] if has_more else None, total=total)

    @app.get('/api/rooms/<room_id>/export')
    @require_user
    def export_room(room_id):
        rate_limit('room_export', 6)
        format_name = request.args.get('format', 'json')
        if format_name not in ('json', 'markdown'):
            raise APIError('Choose JSON or Markdown for the room export.')
        connection = db()
        # One read snapshot keeps the room metadata, count and transcript
        # consistent if someone sends, edits or deletes during an export.
        connection.execute('BEGIN')
        try:
            room, _ = room_access(room_id)
            protected = encrypted_room(room)
            if protected and format_name == 'markdown':
                raise APIError('Encrypted rooms require a browser-decrypted export. The server can export ciphertext JSON only.')
            count, content_bytes = connection.execute('''SELECT COUNT(*),COALESCE(SUM(
                CASE WHEN deleted_at IS NULL THEN length(CAST(content AS BLOB)) + COALESCE(length(e2ee_json),0) ELSE 0 END),0)
                FROM messages WHERE room_id=?''', (room_id,)).fetchone()
            if count > app.config['MAX_EXPORT_MESSAGES'] or content_bytes > app.config['MAX_EXPORT_BYTES']:
                raise APIError('This room is too large for one export. No partial file was created. Contact the operator for a complete archive.', 413)
            rows = connection.execute('''SELECT m.id,m.seq,m.parent_id,m.content,m.type,m.created_at,m.edited_at,m.deleted_at,
                u.username,u.display_name,m.legacy_sender,a.id AS file_id,a.original_name,a.size,a.mime_type,a.sha256
                FROM messages m LEFT JOIN users u ON u.id=m.author_id
                LEFT JOIN attachments a ON a.message_id=m.id
                WHERE m.room_id=? ORDER BY m.seq''', (room_id,)).fetchall() if not protected else []
            exported = []
            # Bound the serialized payload too, including escaping, metadata and
            # reactions. The client always gets the complete snapshot or an error.
            serialized_bytes = 0
            if protected:
                for row in connection.execute('SELECT * FROM messages WHERE room_id=? ORDER BY seq', (room_id,)):
                    item = message_json(row)
                    # An opaque snapshot retains authentication context and file
                    # receipts; local keys and readable content never reach here.
                    for key in ('encryption', 'is_saved', 'edit_history'):
                        item.pop(key, None)
                    serialized_bytes += len(json.dumps(item, ensure_ascii=False).encode('utf-8'))
                    if serialized_bytes > app.config['MAX_EXPORT_BYTES']:
                        raise APIError('This room is too large for one export. No partial file was created.', 413)
                    exported.append(item)
            for row in rows:
                deleted = bool(row['deleted_at'])
                item = {'id': row['id'], 'seq': row['seq'], 'parent_id': row['parent_id'],
                        'sender': row['username'] or row['legacy_sender'] or 'Imported message',
                        'display_name': row['display_name'] or row['username'] or row['legacy_sender'] or 'Imported message',
                        'content': '[Message deleted]' if deleted else row['content'], 'type': row['type'],
                        'timestamp': row['created_at'], 'last_edited': row['edited_at'], 'deleted': deleted,
                        'reactions': {}}
                if not deleted:
                    reactions = defaultdict(list)
                    reaction_rows = connection.execute('''SELECT r.emoji,u.username FROM reactions r
                        JOIN users u ON u.id=r.user_id WHERE r.message_id=? ORDER BY r.created_at LIMIT 1001''', (row['id'],)).fetchall()
                    legacy_rows = connection.execute('SELECT emoji,username FROM legacy_reactions WHERE message_id=? LIMIT 1001', (row['id'],)).fetchall()
                    if len(reaction_rows) > 1000 or len(legacy_rows) > 1000:
                        raise APIError('This room has too much reaction metadata for one export. No partial file was created. Contact the operator for a complete archive.', 413)
                    for reaction in [*reaction_rows, *legacy_rows]:
                        if reaction['username'] not in reactions[reaction['emoji']]:
                            reactions[reaction['emoji']].append(reaction['username'])
                    item['reactions'] = dict(reactions)
                    if row['file_id']:
                        item['file_info'] = {'id': row['file_id'], 'filename': row['original_name'], 'size': row['size'],
                                             'mime_type': row['mime_type'], 'sha256': row['sha256'],
                                             'download_url': '/api/files/' + quote(row['file_id'], safe=''),
                                             'encrypted_at_rest': True}
                serialized_bytes += len(json.dumps(item, ensure_ascii=False).encode('utf-8'))
                if serialized_bytes > app.config['MAX_EXPORT_BYTES']:
                    raise APIError('This room is too large for one export. No partial file was created. Contact the operator for a complete archive.', 413)
                exported.append(item)
            room_metadata = {key: room[key] for key in ('id', 'name', 'description', 'visibility', 'created_at')}
            if protected:
                room_metadata.update(encryption_mode=room['encryption_mode'], key_id=room['key_id'])
            exported_at = utcnow()
            scope = ('Plaintext snapshot of current messages, replies, reactions and attachment manifests. '
                     'Deleted content and edit history are excluded. File bytes are not embedded; '
                     'attachment download links still require current room membership on the originating service.')
            if protected:
                scope = ('Ciphertext snapshot of browser-encrypted messages, replies, reactions and file manifests. '
                         'Room keys are not included. Room/account metadata remains readable. Deleted content and edit history are excluded. '
                         'File bytes are not embedded; downloads require current membership. Decrypt or create a readable export in the browser.')
            if format_name == 'json':
                document = {'schema': 'noise-room-export', 'version': 1, 'exported_at': exported_at,
                            'scope': scope, 'room': room_metadata, 'message_count': len(exported), 'messages': exported}
                payload = (json.dumps(document, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
                mimetype, extension = 'application/json', 'json'
            else:
                def markdown_label(value):
                    value = re.sub(r'[\r\n]+', ' ', value)
                    return re.sub(r'([\\`*_{}\[\]()#+.!|>\-])', r'\\\1', value)
                sections = ['# ' + markdown_label(room['name']), '', 'Exported: ' + exported_at,
                            f'Messages: {len(exported)}', '', scope, '']
                if room['description']:
                    sections.extend(['Room description: ' + markdown_label(room['description']), ''])
                for item in exported:
                    sections.extend(['---', '', '### ' + markdown_label(item['display_name']) + ' · ' + item['timestamp'],
                                     'Message ID: `' + item['id'].replace('`', '') + '`'])
                    if item['parent_id']:
                        sections.append('Reply to: `' + item['parent_id'].replace('`', '') + '`')
                    sections.extend(['', item['content'], ''])
                    if item.get('file_info'):
                        file = item['file_info']
                        sections.extend(['Attachment: [' + markdown_label(file['filename']) + '](' + file['download_url'] + ')',
                                         f'Size: {file["size"]} bytes · SHA-256: `{file["sha256"]}`', ''])
                    if item['reactions']:
                        sections.extend(['Reactions: ' + '; '.join(emoji + ' ' + ', '.join(markdown_label(person) for person in people)
                                                                    for emoji, people in item['reactions'].items()), ''])
                payload = ('\n'.join(sections) + '\n').encode('utf-8')
                mimetype, extension = 'text/markdown', 'md'
            if len(payload) > app.config['MAX_EXPORT_BYTES']:
                raise APIError('This room is too large for one export. No partial file was created. Contact the operator for a complete archive.', 413)
        finally:
            connection.rollback()
        safe_id = re.sub(r'[^A-Za-z0-9_-]', '-', room_id)[:70] or 'room'
        response = send_file(io.BytesIO(payload), mimetype=mimetype, as_attachment=True,
                             download_name=f'noise-room-{safe_id}.{extension}', conditional=False, max_age=0)
        response.headers['X-Export-Message-Count'] = str(len(exported))
        return response

    @app.post('/api/rooms/<room_id>/messages')
    @require_user
    def send_message(room_id):
        rate_limit('send', 120)
        room, _ = room_access(room_id)
        data = json_body()
        parent_id = data.get('parent_id')
        if parent_id is not None:
            if not isinstance(parent_id, str) or not parent_id:
                raise APIError('The reply reference is invalid.')
            parent = message_access(parent_id)
            if parent['room_id'] != room_id:
                raise APIError('Replies must stay in the same room.')
        protected = encrypted_room(room)
        client_id = request_id(data.get('client_id'), required=protected)
        if protected:
            encrypted_body(data, {'e2ee', 'client_id', 'parent_id'})
            content = ''
            envelope = envelope_json(data.get('e2ee'), room, 'message', client_id, parent_id)
        else:
            if 'e2ee' in data:
                raise APIError('This room does not support browser-encrypted messages. Create an encrypted private room.')
            content = text(data.get('content', ''), 'content', 1, app.config['MAX_MESSAGE_CHARS'])
            envelope = None
        if client_id is not None:
            previous = db().execute('SELECT * FROM messages WHERE author_id=? AND client_id=?', (g.user['id'], client_id)).fetchone()
            if previous:
                if previous['room_id'] != room_id or previous['content'] != content or previous['parent_id'] != parent_id or previous['e2ee_json'] != envelope or previous['type'] != 'text':
                    raise APIError('This request ID was already used for another message.', 409)
                return success(message=message_json(previous), duplicate=True)
        received_at = utcnow()
        metadata = browser_transport(envelope) if protected else encrypted_transport(content)
        metadata['server_received_at'] = received_at
        mid = str(uuid.uuid4())
        try:
            db().execute('INSERT INTO messages(id,room_id,author_id,content,parent_id,created_at,encryption_json,client_id,e2ee_json) VALUES(?,?,?,?,?,?,?,?,?)',
                         (mid, room_id, g.user['id'], content, parent_id, utcnow(), json.dumps(metadata), client_id, envelope))
            db().commit()
        except sqlite3.IntegrityError:
            db().rollback()
            previous = db().execute('SELECT * FROM messages WHERE author_id=? AND client_id=?', (g.user['id'], client_id)).fetchone()
            if previous and previous['room_id'] == room_id and previous['content'] == content and previous['parent_id'] == parent_id and previous['e2ee_json'] == envelope and previous['type'] == 'text':
                return success(message=message_json(previous), duplicate=True)
            raise APIError('This message could not be saved. Retry once.', 409)
        record_message_commit(mid, metadata)
        return success(201, message=message_json(db().execute('SELECT * FROM messages WHERE id=?', (mid,)).fetchone()))

    @app.get('/api/messages/<message_id>')
    @require_user
    def get_message(message_id):
        return success(message=message_json(message_access(message_id)))

    @app.route('/api/messages/<message_id>/saved', methods=['PUT', 'DELETE'])
    @require_user
    def save_message(message_id):
        rate_limit('save_message', 120)
        connection = db()
        connection.execute('BEGIN IMMEDIATE')
        try:
            message = message_access(message_id)
            saved = request.method == 'PUT'
            if saved:
                if message['deleted_at']:
                    raise APIError('Deleted messages cannot be saved.', 400)
                exists = connection.execute('SELECT 1 FROM saved_messages WHERE user_id=? AND message_id=?',
                                             (g.user['id'], message_id)).fetchone()
                if not exists:
                    count = connection.execute('SELECT COUNT(*) FROM saved_messages WHERE user_id=?', (g.user['id'],)).fetchone()[0]
                    if count >= app.config['MAX_SAVED_MESSAGES']:
                        raise APIError('Your saved-message collection is full. Remove a saved message before adding another.', 409)
                    connection.execute('INSERT INTO saved_messages(user_id,message_id,created_at) VALUES(?,?,?)',
                                       (g.user['id'], message_id, utcnow()))
            else:
                connection.execute('DELETE FROM saved_messages WHERE user_id=? AND message_id=?', (g.user['id'], message_id))
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        return success(saved=saved, message_id=message_id)

    @app.get('/api/messages/<message_id>/details')
    @require_user
    def encryption_details(message_id):
        message = message_access(message_id)
        room, _ = room_access(message['room_id'])
        if encrypted_room(room):
            return success(message_id=message_id, encryption=json.loads(message['encryption_json']),
                           encryption_mode=E2EE_MODE, key_id=room['key_id'],
                           scope='Browser AES-256-GCM protects content, file manifests and reactions. The server stores ciphertext; room, account, timing and size metadata remain visible. This is shared-room-key encryption, without forward secrecy or device identity verification.')
        return success(message_id=message_id, encryption=json.loads(message['encryption_json']),
                       scope='Noise protects the local Python transport. The server can read this message.')

    @app.patch('/api/messages/<message_id>')
    @require_user
    def edit_message(message_id):
        rate_limit('edit', 60)
        message = message_access(message_id)
        if message['author_id'] != g.user['id']:
            raise APIError('Only the author can edit this message.', 403)
        if message['deleted_at'] or message['type'] == 'file':
            raise APIError('This message cannot be edited.')
        room, _ = room_access(message['room_id'])
        data = json_body()
        if encrypted_room(room):
            encrypted_body(data, {'e2ee'})
            envelope = envelope_json(data.get('e2ee'), room, 'message', message['client_id'], message['parent_id'])
            if envelope != message['e2ee_json']:
                previous_envelopes = [json.loads(message['e2ee_json']), *[
                    json.loads(row['e2ee_json']) for row in db().execute('SELECT e2ee_json FROM message_versions WHERE message_id=? AND e2ee_json IS NOT NULL', (message_id,))]]
                current = json.loads(envelope)
                if any(old['iv'] == current['iv'] or old['context']['revision_id'] == current['context']['revision_id'] for old in previous_envelopes):
                    raise APIError('Encrypt each edit with a fresh nonce and revision ID.')
                metadata = browser_transport(envelope)
                now = datetime.now(timezone.utc).isoformat(timespec='microseconds')
                # Serialize the version snapshot and update; a concurrent edit
                # must not silently overwrite a revision it never read.
                db().execute('BEGIN IMMEDIATE')
                current_row = message_access(message_id)
                if current_row['e2ee_json'] != message['e2ee_json'] or current_row['deleted_at']:
                    db().rollback()
                    raise APIError('This message changed while the edit was sending. Refresh and retry.', 409)
                db().execute("INSERT INTO message_versions(message_id,content,edited_at,e2ee_json) VALUES(?,'',?,?)", (message_id, now, message['e2ee_json']))
                db().execute('UPDATE messages SET e2ee_json=?,edited_at=?,encryption_json=? WHERE id=?', (envelope, now, json.dumps(metadata), message_id))
                db().commit()
            return success(message=message_json(message_access(message_id)))
        if 'e2ee' in data:
            raise APIError('This room uses server-readable messages.')
        content = text(data.get('content', ''), 'content', 1, app.config['MAX_MESSAGE_CHARS'])
        if content != message['content']:
            metadata = encrypted_transport(content)
            now = utcnow()
            db().execute('INSERT INTO message_versions(message_id,content,edited_at) VALUES(?,?,?)', (message_id, message['content'], now))
            db().execute('UPDATE messages SET content=?,edited_at=?,encryption_json=? WHERE id=?', (content, now, json.dumps(metadata), message_id))
            db().commit()
        return success(message=message_json(message_access(message_id)))

    @app.delete('/api/messages/<message_id>')
    @require_user
    def delete_message(message_id):
        message = message_access(message_id)
        if message['author_id'] != g.user['id']:
            raise APIError('Only the author can delete this message.', 403)
        db().execute("UPDATE messages SET content='',encryption_json=CASE WHEN e2ee_json IS NOT NULL THEN '{}' ELSE encryption_json END,e2ee_json=NULL,deleted_at=COALESCE(deleted_at,?) WHERE id=?", (utcnow(), message_id))
        db().execute('DELETE FROM message_versions WHERE message_id=? AND e2ee_json IS NOT NULL', (message_id,))
        db().execute('DELETE FROM reactions WHERE message_id=?', (message_id,))
        db().execute('DELETE FROM encrypted_reactions WHERE message_id=?', (message_id,))
        db().execute('DELETE FROM legacy_reactions WHERE message_id=?', (message_id,))
        db().execute('DELETE FROM saved_messages WHERE message_id=?', (message_id,))
        db().commit()
        attachment = db().execute('SELECT stored_name FROM attachments WHERE message_id=?', (message_id,)).fetchone()
        if attachment:
            app.extensions['noise_files'].remove(attachment['stored_name'])
        return success(message=message_json(message_access(message_id)))

    @app.post('/api/messages/<message_id>/reactions')
    @require_user
    def react(message_id):
        rate_limit('react', 120)
        message = message_access(message_id)
        room, _ = room_access(message['room_id'])
        if encrypted_room(room):
            raise APIError('Use browser-encrypted reactions in this room.')
        if message['deleted_at']:
            raise APIError('Deleted messages cannot receive reactions.')
        data = json_body()
        emoji, action = data.get('emoji'), data.get('action', 'add')
        if not isinstance(emoji, str) or emoji not in REACTIONS or action not in ('add', 'remove'):
            raise APIError('Choose a supported reaction.')
        if action == 'add':
            db().execute('INSERT OR IGNORE INTO reactions(message_id,user_id,emoji,created_at) VALUES(?,?,?,?)', (message_id, g.user['id'], emoji, utcnow()))
        else:
            db().execute('DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?', (message_id, g.user['id'], emoji))
            db().execute('DELETE FROM legacy_reactions WHERE message_id=? AND emoji=? AND username=?', (message_id, emoji, g.user['username']))
        db().commit()
        return success(message=message_json(message_access(message_id)))

    @app.put('/api/messages/<message_id>/reactions/encrypted')
    @require_user
    def encrypted_react(message_id):
        rate_limit('react', 120)
        db().execute('BEGIN IMMEDIATE')
        try:
            message = message_access(message_id)
            room, _ = room_access(message['room_id'])
            if not encrypted_room(room):
                raise APIError('Encrypted reactions require a browser-encrypted room.')
            if message['deleted_at']:
                raise APIError('Deleted messages cannot receive reactions.')
            data = json_body()
            encrypted_body(data, {'e2ee'})
            envelope = envelope_json(data.get('e2ee'), room, 'reaction', message_id)
            db().execute('''INSERT INTO encrypted_reactions(message_id,user_id,e2ee_json,updated_at) VALUES(?,?,?,?)
                ON CONFLICT(message_id,user_id) DO UPDATE SET e2ee_json=excluded.e2ee_json,updated_at=excluded.updated_at''',
                         (message_id, g.user['id'], envelope, utcnow()))
            db().commit()
        except Exception:
            db().rollback()
            raise
        return success(message=message_json(message_access(message_id)))

    @app.post('/api/rooms/<room_id>/files')
    @require_user
    def upload_file(room_id):
        rate_limit('upload', 20, 300)
        room, _ = room_access(room_id)
        upload = request.files.get('file')
        if not upload or not upload.filename:
            raise APIError('Choose a file to share.')
        if encrypted_room(room):
            return upload_encrypted_file(room, upload)
        if 'e2ee' in request.form:
            raise APIError('Encrypted files require a browser-encrypted room.')
        # Human filenames are metadata only; the on-disk path is a generated UUID.
        # Preserve international filenames while rejecting paths/control bytes.
        filename = upload.filename.replace('\\', '/').rsplit('/', 1)[-1].strip()
        if not filename or len(filename) > 180 or '.' not in filename or any(ord(char) < 32 or ord(char) == 127 for char in filename):
            raise APIError('Use a filename with a supported extension, up to 180 characters.')
        extension = filename.rsplit('.', 1)[1].lower()
        if extension not in EXTENSIONS:
            raise APIError('This file type is not supported. Use an image, document, audio, video or archive file.')
        payload = upload.read(app.config['MAX_FILE_BYTES'] + 1)
        if len(payload) > app.config['MAX_FILE_BYTES']:
            raise APIError('This file is too large. Choose a file up to 20 MB.', 413)
        if not payload:
            raise APIError('This file is empty. Choose a file with content.')
        # Never render uploaded documents as active browser content. Images get
        # strict magic-byte validation before the optional inline preview path.
        mime = MIME_TYPES.get(extension, mimetypes.guess_type(filename)[0] or 'application/octet-stream')
        signatures = {'png': lambda data: data.startswith(b'\x89PNG\r\n\x1a\n'),
                      'jpg': lambda data: data.startswith(b'\xff\xd8\xff'), 'jpeg': lambda data: data.startswith(b'\xff\xd8\xff'),
                      'gif': lambda data: data.startswith((b'GIF87a', b'GIF89a')),
                      'webp': lambda data: data.startswith(b'RIFF') and data[8:12] == b'WEBP',
                      'pdf': lambda data: data.startswith(b'%PDF-')}
        if extension in signatures and not signatures[extension](payload):
            raise APIError('The file content does not match its extension. Choose the original file.')
        mid, attachment_id = str(uuid.uuid4()), str(uuid.uuid4())
        received_at = utcnow()
        metadata = encrypted_transport(json.dumps({'attachment': filename, 'size': len(payload), 'sha256': hashlib.sha256(payload).hexdigest()}))
        metadata['server_received_at'] = received_at
        metadata.update(payload_kind='attachment_manifest', attachment_payload_via_noise=False,
                        attachment_transport='Browser HTTP(S); HTTPS is required in production.',
                        attachment_storage='ChaCha20-Poly1305 authenticated encryption at rest.',
                        scope='Noise acknowledged the attachment filename, size and SHA-256 manifest. File bytes use browser HTTP(S) and are encrypted at rest; they do not traverse the Noise relay.')
        # Keep network work outside the write transaction, then serialize quota
        # reservation and insertion to prevent simultaneous budget overspending.
        db().execute('BEGIN IMMEDIATE')
        used = db().execute('SELECT COALESCE(SUM(a.size),0) FROM attachments a JOIN messages m ON m.id=a.message_id WHERE m.author_id=? AND m.deleted_at IS NULL', (g.user['id'],)).fetchone()[0]
        total = db().execute('SELECT COALESCE(SUM(a.size),0) FROM attachments a JOIN messages m ON m.id=a.message_id WHERE m.deleted_at IS NULL').fetchone()[0]
        if used + len(payload) > app.config['MAX_STORAGE_BYTES']:
            raise APIError('Your shared-file storage is full. Delete some of your shared files and retry.', 413)
        if total + len(payload) > app.config['MAX_TOTAL_STORAGE_BYTES']:
            raise APIError('This server has reached its file-storage limit. Contact the server administrator.', 503)
        stored_name = app.extensions['noise_files'].write(attachment_id, payload)
        try:
            db().execute('INSERT INTO messages(id,room_id,author_id,content,type,created_at,encryption_json) VALUES(?,?,?,?,?,?,?)',
                         (mid, room_id, g.user['id'], 'Shared ' + filename, 'file', utcnow(), json.dumps(metadata)))
            db().execute('INSERT INTO attachments(id,message_id,stored_name,original_name,mime_type,size,sha256) VALUES(?,?,?,?,?,?,?)',
                         (attachment_id, mid, stored_name, filename, mime, len(payload), hashlib.sha256(payload).hexdigest()))
            db().commit()
        except Exception:
            db().rollback()
            app.extensions['noise_files'].remove(stored_name)
            raise
        record_message_commit(mid, metadata)
        return success(201, message=message_json(db().execute('SELECT * FROM messages WHERE id=?', (mid,)).fetchone()))

    def upload_encrypted_file(room, upload, resume_form=None, resume_upload_id=None):
        # Original name, MIME, plaintext hash and file-key material belong only
        # inside the encrypted manifest. Treat binary data as an opaque blob.
        if resume_form is None and (set(request.files) != {'file'} or set(request.form) - {'e2ee', 'client_id'}):
            raise APIError('Encrypted uploads accept ciphertext and an encrypted manifest only.')
        if upload.filename != 'payload.bin' or upload.mimetype != 'application/octet-stream':
            raise APIError('Encrypt the file in the browser and upload it as payload.bin.')
        form = request.form if resume_form is None else resume_form
        client_id = request_id(form.get('client_id'), required=True)
        raw_envelope = form.get('e2ee', '')
        if len(raw_envelope) > app.config['MAX_E2EE_CIPHERTEXT_BYTES'] * 4 // 3 + 2048:
            raise APIError('The encrypted manifest is too large.', 413)
        try:
            supplied = json.loads(raw_envelope)
        except (ValueError, TypeError):
            raise APIError('Provide the browser-encrypted file manifest.') from None
        envelope = envelope_json(supplied, room, 'file', client_id)
        maximum = app.config['MAX_FILE_BYTES'] + 16
        payload = upload.read(maximum + 1)
        if len(payload) > maximum:
            raise APIError('This encrypted file is too large. Choose a file up to 20 MB before encryption.', 413)
        if len(payload) < 16:
            raise APIError('The encrypted file is missing its authentication tag.')
        digest = hashlib.sha256(payload).hexdigest()

        def duplicate():
            previous = db().execute('SELECT * FROM messages WHERE author_id=? AND client_id=?', (g.user['id'], client_id)).fetchone()
            if previous:
                receipt = db().execute('SELECT * FROM attachments WHERE message_id=?', (previous['id'],)).fetchone()
                if previous['room_id'] != room['id'] or previous['type'] != 'file' or previous['e2ee_json'] != envelope or not receipt or receipt['sha256'] != digest or receipt['size'] != len(payload):
                    raise APIError('This request ID was already used for another message or file.', 409)
                return success(message=message_json(previous), duplicate=True)
            return None

        retry = duplicate() if resume_upload_id is None else None
        if retry is not None:
            return retry
        received_at = utcnow()
        metadata = browser_transport(envelope)
        metadata['server_received_at'] = received_at
        metadata.update(browser_encrypted=True, payload_kind='browser_encrypted_file_manifest', attachment_payload_via_noise=False,
                        attachment_storage='Browser ciphertext wrapped in server ChaCha20-Poly1305 at rest.',
                        scope='The browser encrypted file bytes and their manifest. The server sees ciphertext length, routing metadata and ciphertext hash only.')
        mid, attachment_id = str(uuid.uuid4()), str(uuid.uuid4())
        stored_name = None
        db().execute('BEGIN IMMEDIATE')
        try:
            if resume_upload_id is not None:
                staging = db().execute('SELECT * FROM resumable_uploads WHERE id=? AND owner_id=?', (resume_upload_id, g.user['id'])).fetchone()
                if not staging or staging['status'] not in ('active', 'complete') or (staging['status'] == 'active' and staging['expires_at'] < utcnow()):
                    raise APIError('This upload expired or was cancelled.', 410)
            retry = duplicate()
            if retry is not None:
                if resume_upload_id is not None:
                    previous = db().execute('SELECT id FROM messages WHERE author_id=? AND client_id=?', (g.user['id'], client_id)).fetchone()
                    db().execute("UPDATE resumable_uploads SET status='complete',message_id=? WHERE id=?", (previous[0], resume_upload_id))
                    db().execute('DELETE FROM upload_chunks WHERE upload_id=?', (resume_upload_id,))
                    db().commit()
                else:
                    db().rollback()
                return retry
            used = db().execute('SELECT COALESCE(SUM(a.size),0) FROM attachments a JOIN messages m ON m.id=a.message_id WHERE m.author_id=? AND m.deleted_at IS NULL', (g.user['id'],)).fetchone()[0]
            total = db().execute('SELECT COALESCE(SUM(a.size),0) FROM attachments a JOIN messages m ON m.id=a.message_id WHERE m.deleted_at IS NULL').fetchone()[0]
            if used + len(payload) > app.config['MAX_STORAGE_BYTES']:
                raise APIError('Your shared-file storage is full. Delete some of your shared files and retry.', 413)
            if total + len(payload) > app.config['MAX_TOTAL_STORAGE_BYTES']:
                raise APIError('This server has reached its file-storage limit. Contact the server administrator.', 503)
            stored_name = app.extensions['noise_files'].write(attachment_id, payload)
            db().execute("INSERT INTO messages(id,room_id,author_id,content,type,created_at,encryption_json,client_id,e2ee_json) VALUES(?,?,?,'','file',?,?,?,?)",
                         (mid, room['id'], g.user['id'], utcnow(), json.dumps(metadata), client_id, envelope))
            db().execute("INSERT INTO attachments(id,message_id,stored_name,original_name,mime_type,size,sha256) VALUES(?,?,?,'payload.bin','application/octet-stream',?,?)",
                         (attachment_id, mid, stored_name, len(payload), digest))
            if resume_upload_id is not None:
                db().execute("UPDATE resumable_uploads SET status='complete',message_id=? WHERE id=?", (mid, resume_upload_id))
                db().execute('DELETE FROM upload_chunks WHERE upload_id=?', (resume_upload_id,))
            db().commit()
        except Exception:
            db().rollback()
            if stored_name:
                app.extensions['noise_files'].remove(stored_name)
            raise
        record_message_commit(mid, metadata)
        return success(201, message=message_json(message_access(mid)))

    @app.get('/api/files/<attachment_id>')
    @require_user
    def download_file(attachment_id):
        attachment = db().execute('SELECT * FROM attachments WHERE id=?', (attachment_id,)).fetchone()
        if not attachment:
            raise APIError('This file is unavailable.', 404)
        message = message_access(attachment['message_id'])
        if message['deleted_at']:
            raise APIError('This file was removed from the conversation.', 404)
        try:
            payload = app.extensions['noise_files'].read(attachment_id, attachment['stored_name'], expected_size=attachment['size'])
        except InvalidTag:
            raise APIError('This file failed its integrity check. Ask the sender to share it again.', 409)
        except (OSError, ValueError):
            raise APIError('This file could not be opened. Ask the sender to share it again.', 404)
        room, _ = room_access(message['room_id'])
        inline = not encrypted_room(room) and request.args.get('inline') == '1' and attachment['mime_type'] in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')
        response = send_file(io.BytesIO(payload), download_name=attachment['original_name'],
                             mimetype=attachment['mime_type'] if inline else 'application/octet-stream', as_attachment=not inline)
        response.headers['Content-Security-Policy'] = "default-src 'none'; sandbox"
        return response

    @app.get('/files/<filename>')
    @require_user
    def legacy_download_file(filename):
        # Keep bookmarked legacy attachment links without restoring the old
        # "any logged-in user can download any file" authorization bug.
        attachment = db().execute('SELECT id FROM attachments WHERE legacy_name=? LIMIT 1', (filename,)).fetchone()
        if not attachment:
            raise APIError('This file is unavailable.', 404)
        return download_file(attachment['id'])

    @app.get('/api/rooms/<room_id>/files')
    @require_user
    def list_files(room_id):
        room_access(room_id)
        try:
            limit = int(request.args.get('limit', '200'))
            before = int(request.args['before']) if 'before' in request.args else None
            if not 1 <= limit <= 200 or (before is not None and not 1 <= before <= 9223372036854775807):
                raise ValueError
        except (TypeError, ValueError):
            raise APIError('Use a valid file-page cursor and a page size from 1 to 200.')
        sql = "SELECT * FROM messages WHERE room_id=? AND type='file' AND deleted_at IS NULL"
        params = [room_id]
        if before is not None:
            sql += ' AND seq<?'
            params.append(before)
        found = db().execute(sql + ' ORDER BY seq DESC LIMIT ?', (*params, limit + 1)).fetchall()
        has_more = len(found) > limit
        page = found[:limit]
        return success(files=[message_json(message) for message in page], has_more=has_more,
                       next_cursor=page[-1]['seq'] if has_more else None)

    @app.get('/api/rooms/<room_id>/members')
    @require_user
    def room_members(room_id):
        room_access(room_id)
        found = db().execute('''SELECT u.id,u.username,u.display_name,u.avatar_color,u.last_seen_at,
                               EXISTS(SELECT 1 FROM auth_sessions s WHERE s.user_id=u.id AND s.expires_at>?) AS active_session
                               FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.room_id=? ORDER BY u.username COLLATE NOCASE''',
                             (utcnow(), room_id)).fetchall()
        cutoff = (datetime.now(timezone.utc) - timedelta(seconds=90)).isoformat()
        return success(members=[{'id': person['id'], 'username': person['username'], 'display_name': person['display_name'] or person['username'],
                                 'avatar_color': person['avatar_color'] or '#246b52', 'online': bool(person['active_session'] and person['last_seen_at'] and person['last_seen_at'] >= cutoff)} for person in found])

    @app.get('/api/profile')
    @require_user
    def profile():
        return success(user=user_public(g.user), profile=user_public(g.user))

    @app.patch('/api/profile')
    @require_user
    def update_profile():
        rate_limit('profile', 30)
        data = json_body()
        display_name = text(data.get('display_name', g.user['display_name'] or g.user['username']), 'display_name', 1, 40)
        email = text(data.get('email', g.user['email'] or ''), 'email', 0, 254)
        color = data.get('avatar_color', g.user['avatar_color'] or '#246b52')
        if email and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
            raise APIError('Enter a valid email address, or leave it blank.', errors={'email': 'Enter a valid email address.'})
        if not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
            raise APIError('Choose a valid avatar color.')
        db().execute('UPDATE users SET display_name=?,email=?,avatar_color=? WHERE id=?', (display_name, email, color, g.user['id']))
        db().commit()
        g.user = db().execute('SELECT * FROM users WHERE id=?', (g.user['id'],)).fetchone()
        return success(user=user_public(g.user), profile=user_public(g.user))

    @app.post('/api/profile/password')
    @require_user
    def change_password():
        rate_limit('password', 5, 300)
        data = json_body()
        old = text(data.get('current_password', ''), 'current_password', 1, 256, strip=False)
        new = text(data.get('new_password', ''), 'new_password', app.config['PASSWORD_MIN_LENGTH'], 256, strip=False)
        if not check_password_hash(g.user['password_hash'], old):
            raise APIError('Your current password is incorrect.', 400, {'current_password': 'Check your current password.'})
        if hmac.compare_digest(old.encode(), new.encode()):
            raise APIError('Choose a different new password.', errors={'new_password': 'Choose a different password.'})
        uid = g.user['id']
        db().execute('UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE id=?', (generate_password_hash(new), uid))
        db().execute('DELETE FROM auth_sessions WHERE user_id=?', (uid,))
        db().commit()
        user = db().execute('SELECT * FROM users WHERE id=?', (uid,)).fetchone()
        new_session(user)
        return success(message='Password changed. Other signed-in sessions were ended.', csrf_token=csrf_token(), user=user_public(user))

    @app.get('/api/search')
    @require_user
    def search_messages():
        rate_limit('search', 60)
        query = text(request.args.get('q', ''), 'q', 2, 100)
        # Escape LIKE wildcards; text is always a bound SQL value.
        escaped = query.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
        sql = '''SELECT m.* FROM messages m JOIN memberships rm ON rm.room_id=m.room_id JOIN rooms r ON r.id=m.room_id
                 WHERE rm.user_id=? AND r.encryption_mode='server-readable' AND m.deleted_at IS NULL AND m.content LIKE ? ESCAPE '\\' '''
        params = [g.user['id'], '%' + escaped + '%']
        room_id = request.args.get('room')
        if room_id:
            room_access(room_id)
            sql += ' AND m.room_id=?'
            params.append(room_id)
        sql += ' ORDER BY m.seq DESC LIMIT 100'
        return success(messages=[message_json(message) for message in db().execute(sql, params).fetchall()], query=query,
                       scope='Server-readable rooms only. Search encrypted content locally in the browser.', encrypted_content_searched=False)

    def get_job(kind):
        return jobs.get((g.user['id'], kind), {'status': 'idle', 'progress': 0, 'results': None})

    def start_job(kind, operation):
        uid = g.user['id']
        key = (uid, kind)
        with jobs_lock:
            existing = jobs.get(key)
            if existing and existing['status'] == 'running':
                return success(**dict(existing))
            job = {'status': 'running', 'progress': 0, 'results': None, 'started_at': utcnow(), 'id': str(uuid.uuid4())}
            jobs[key] = job
        def run():
            try:
                result = operation(lambda value: job.update(progress=value))
                if isinstance(result, dict) and 'results' in result:
                    job.update(result)
                else:
                    job['results'] = result
                job.update(status='completed', progress=100, completed_at=utcnow())
            except Exception as error:
                logger.warning('Diagnostic failed: %s', type(error).__name__)
                job.update(status='failed', progress=100, message='The diagnostic could not complete. Retry when the server is available.')
        threading.Thread(target=run, daemon=True).start()
        return success(202, **dict(job))

    @app.post('/api/diagnostics/security')
    @require_user
    def security_checks():
        rate_limit('security_checks', 5, 300)
        try:
            from .diagnostics import run_security_checks
        except ImportError:
            from diagnostics import run_security_checks
        return start_job('security', lambda progress: run_security_checks(progress))

    @app.get('/api/diagnostics/security')
    @require_user
    def security_check_status():
        return success(**dict(get_job('security')))

    @app.post('/api/diagnostics/benchmark')
    @require_user
    def benchmark():
        rate_limit('benchmark', 3, 300)
        data = json_body()
        protocols = data.get('protocols', ['noise', 'tls13'])
        count, size = data.get('count', 100), data.get('size', 1024)
        if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 2000:
            raise APIError('Use between 1 and 2,000 messages.')
        if isinstance(size, bool) or not isinstance(size, int) or not 1 <= size <= 8192:
            raise APIError('Use a message size between 1 and 8,192 bytes.')
        if not isinstance(protocols, list) or not protocols or len(protocols) > 4 or any(protocol not in ('noise', 'tls13', 'plain_tls', 'unencrypted') for protocol in protocols):
            raise APIError('Select one or more supported protocols.')
        protocols = list(dict.fromkeys(protocols))
        if benchmark_lock.locked():
            raise APIError('Another benchmark is running. Wait for it to finish and retry.', 409)
        def operation(progress):
            if not benchmark_lock.acquire(blocking=False):
                raise RuntimeError('Benchmark already running')
            try:
                try:
                    from .diagnostics import run_benchmarks
                except ImportError:
                    from diagnostics import run_benchmarks
                return run_benchmarks(protocols, count, size, progress)
            finally:
                benchmark_lock.release()
        return start_job('benchmark', operation)

    @app.get('/api/diagnostics/benchmark')
    @require_user
    def benchmark_status():
        return success(**dict(get_job('benchmark')))

    @app.get('/api/diagnostics/benchmark/export.<format>')
    @require_user
    def export_benchmark(format):
        job = get_job('benchmark')
        if job['status'] != 'completed':
            raise APIError('Run a benchmark before exporting its results.', 404)
        if format == 'json':
            payload, mime = json.dumps(job, indent=2).encode(), 'application/json'
        elif format == 'csv':
            output = io.StringIO()
            rows = job['results']
            fields = ['protocol'] + sorted({field for row in rows.values() for field in row})
            writer = csv.DictWriter(output, fieldnames=fields)
            writer.writeheader()
            for protocol, row in rows.items():
                writer.writerow({'protocol': protocol, **row})
            payload, mime = output.getvalue().encode(), 'text/csv'
        else:
            raise APIError('Choose CSV or JSON export.', 404)
        return send_file(io.BytesIO(payload), mimetype=mime, as_attachment=True, download_name='noise-benchmark.' + format)

    @app.post('/api/link-preview')
    @require_user
    def link_preview_disabled():
        return success(available=False, message='External previews are disabled to protect privacy. Open the link directly if you trust it.')

    @app.post('/api/gifs')
    @require_user
    def gif_search():
        rate_limit('gifs', 20)
        key = os.environ.get('GIPHY_API_KEY')
        if not key:
            raise APIError('GIF search is not configured. You can paste a trusted GIF link in your message.', 503)
        query = text(json_body().get('query', ''), 'query', 2, 80)
        import requests
        try:
            response = requests.get('https://api.giphy.com/v1/gifs/search', params={'api_key': key, 'q': query, 'rating': 'g', 'limit': 20}, timeout=(3, 5))
            response.raise_for_status()
            gifs = []
            for value in response.json().get('data', []):
                image = value.get('images', {}).get('fixed_height_small', {})
                original = value.get('images', {}).get('original', {})
                # Provider URLs are not fetched by this server. CSP prevents their
                # automatic display until the app explicitly enables a provider.
                gifs.append({'id': value['id'], 'title': value.get('title', 'GIF'), 'preview': image.get('url'), 'url': original.get('url')})
            return success(gifs=gifs)
        except (requests.RequestException, ValueError, KeyError):
            raise APIError('The GIF provider is unavailable. Try again later.', 503)

    try:
        from .collaboration_features import register_features
    except ImportError:
        from collaboration_features import register_features
    register_features(app, dict(locals(), APIError=APIError))
    try:
        from .pairing import register_pairing
    except ImportError:
        from pairing import register_pairing
    register_pairing(app, require_user=require_user, rate_limit=rate_limit,
                     json_body=json_body, success=success, error=APIError)
    return app


# WSGI entry point. Tests should use create_app with temporary paths and transport.
app = None if os.environ.get('NOISE_SKIP_GLOBAL_APP') == '1' else create_app()

if __name__ == '__main__':
    app.run(host='127.0.0.1', port=int(os.environ.get('NOISE_WEB_PORT', '5001')), debug=False, threaded=True)
