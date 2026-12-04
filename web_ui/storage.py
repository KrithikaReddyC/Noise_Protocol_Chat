"""SQLite source of truth, lossless legacy import, and authenticated file storage."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
import stat
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
import uuid

from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305


def utcnow():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds')


def normalized_time(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=ZoneInfo(os.environ.get('NOISE_LEGACY_TIMEZONE', 'America/New_York')))
        return parsed.astimezone(timezone.utc).isoformat(timespec='milliseconds')
    except (TypeError, ValueError):
        return utcnow()


def connect(path):
    connection = sqlite3.connect(path, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute('PRAGMA foreign_keys=ON')
    connection.execute('PRAGMA busy_timeout=10000')
    return connection


def private_key_file(path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.parent.chmod(0o700)
    if path.is_symlink():
        raise RuntimeError('The local storage key must not be a symbolic link.')
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        value = path.read_bytes()
    else:
        value = secrets.token_bytes(32)
        with os.fdopen(fd, 'wb') as handle:
            handle.write(value)
            handle.flush()
            os.fsync(handle.fileno())
    if len(value) != 32:
        raise RuntimeError('The local storage key has an invalid length; restore it from your backup.')
    path.chmod(0o600)
    return value


class FileStorage:
    """Files are encrypted at rest; Flask is an authorized decryption endpoint."""
    def __init__(self, directory, key_path):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.directory.chmod(0o700)
        self.cipher = ChaCha20Poly1305(private_key_file(key_path))

    def write(self, attachment_id, payload):
        nonce = secrets.token_bytes(12)
        stored_name = attachment_id + '.enc'
        path = self.directory / stored_name
        encrypted = b'NCF1' + nonce + self.cipher.encrypt(nonce, payload, attachment_id.encode())
        temporary = path.with_name(path.name + '.' + secrets.token_hex(6) + '.tmp')
        try:
            fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'wb') as handle:
                handle.write(encrypted)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)
        return stored_name

    def read(self, attachment_id, stored_name, expected_size=None):
        if Path(stored_name).name != stored_name:
            raise ValueError('Invalid stored file reference')
        path = self.directory / stored_name
        if path.is_symlink():
            raise ValueError('Invalid stored file reference')
        # New uploads are <=20 MB. The higher read ceiling preserves legitimate
        # attachments from the legacy application's former 50 MB limit.
        maximum_plaintext = 50 * 1024 * 1024
        if expected_size is not None and (not isinstance(expected_size, int) or not 0 <= expected_size <= maximum_plaintext):
            raise ValueError('Stored file exceeds the supported size')
        maximum_ciphertext = (expected_size if expected_size is not None else maximum_plaintext) + 32
        flags = os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0)
        with os.fdopen(os.open(path, flags), 'rb') as handle:
            metadata = os.fstat(handle.fileno())
            if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > maximum_ciphertext:
                raise ValueError('Stored file failed validation')
            data = handle.read(maximum_ciphertext + 1)
        if len(data) > maximum_ciphertext or (expected_size is not None and len(data) != maximum_ciphertext):
            raise ValueError('Stored file failed validation')
        if data[:4] != b'NCF1' or len(data) < 32:
            raise ValueError('Stored file failed validation')
        return self.cipher.decrypt(data[4:16], data[16:], attachment_id.encode())

    def remove(self, stored_name):
        if Path(stored_name).name == stored_name:
            (self.directory / stored_name).unlink(missing_ok=True)


SCHEMA = '''
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT UNIQUE NOT NULL COLLATE NOCASE,
 email TEXT,
 password_hash TEXT NOT NULL,
 created_at TEXT NOT NULL,
 display_name TEXT,
 avatar_color TEXT,
 auth_version INTEGER NOT NULL DEFAULT 0,
 last_seen_at TEXT
);
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_sessions (
 token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 auth_version INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id);
CREATE TABLE IF NOT EXISTS rooms (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private')),
 creator_id INTEGER REFERENCES users(id), invite_code TEXT UNIQUE,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 encryption_mode TEXT NOT NULL DEFAULT 'server-readable', key_id TEXT
);
CREATE TABLE IF NOT EXISTS memberships (
 room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 joined_at TEXT NOT NULL, last_read_seq INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS messages (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
 room_id TEXT NOT NULL REFERENCES rooms(id), author_id INTEGER REFERENCES users(id),
 legacy_sender TEXT, content TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'text',
 parent_id TEXT, created_at TEXT NOT NULL, edited_at TEXT, deleted_at TEXT,
 encryption_json TEXT NOT NULL DEFAULT '{}', client_id TEXT, e2ee_json TEXT,
 UNIQUE(author_id,client_id)
);
CREATE INDEX IF NOT EXISTS messages_room_seq ON messages(room_id,seq);
CREATE TABLE IF NOT EXISTS saved_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL,
 UNIQUE(user_id,message_id)
);
CREATE INDEX IF NOT EXISTS saved_messages_user_id ON saved_messages(user_id,id);
CREATE TABLE IF NOT EXISTS message_versions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 content TEXT NOT NULL, edited_at TEXT NOT NULL, e2ee_json TEXT,
 UNIQUE(message_id,content,edited_at)
);
CREATE TABLE IF NOT EXISTS reactions (
 message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, emoji TEXT NOT NULL,
 created_at TEXT NOT NULL, PRIMARY KEY(message_id,user_id,emoji)
);
CREATE TABLE IF NOT EXISTS encrypted_reactions (
 message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 e2ee_json TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(message_id,user_id)
);
CREATE TABLE IF NOT EXISTS legacy_reactions (
 message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 emoji TEXT NOT NULL, username TEXT NOT NULL,
 PRIMARY KEY(message_id,emoji,username)
);
CREATE TABLE IF NOT EXISTS attachments (
 id TEXT PRIMARY KEY, message_id TEXT NOT NULL UNIQUE REFERENCES messages(id),
 stored_name TEXT NOT NULL UNIQUE, original_name TEXT NOT NULL, mime_type TEXT NOT NULL,
 size INTEGER NOT NULL, sha256 TEXT NOT NULL, legacy_name TEXT
);
'''


def _legacy_backup(database, legacy_path, upload_folder, backup_root):
    destination = Path(backup_root) / ('pre-hardening-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S') + '-' + secrets.token_hex(3))
    destination.mkdir(parents=True, mode=0o700)
    if Path(database).exists():
        source = sqlite3.connect(database)
        target = sqlite3.connect(destination / 'users.db')
        try:
            source.backup(target)
        finally:
            source.close()
            target.close()
    if Path(legacy_path).is_file():
        shutil.copy2(legacy_path, destination / 'chat_data.json')
    if Path(upload_folder).is_dir() and any(Path(upload_folder).iterdir()):
        shutil.copytree(upload_folder, destination / 'uploads', symlinks=True)
    return str(destination)


def initialize(database, legacy_path, upload_folder, data_dir):
    Path(database).parent.mkdir(parents=True, exist_ok=True)
    existing = connect(database)
    Path(database).chmod(0o600)
    try:
        marker = existing.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_meta'").fetchone()
        migrated = bool(marker and existing.execute("SELECT 1 FROM app_meta WHERE key='legacy_import_v1'").fetchone())
    finally:
        existing.close()
    backup = None
    if not migrated:
        backup = _legacy_backup(database, legacy_path, upload_folder, Path(data_dir) / 'backups')
    store = FileStorage(upload_folder, Path(data_dir) / 'storage.key')
    connection = connect(database)
    try:
        connection.execute('PRAGMA journal_mode=WAL')
        connection.executescript(SCHEMA)
        fields = {row[1] for row in connection.execute('PRAGMA table_info(users)')}
        for column, kind in [('display_name', 'TEXT'), ('avatar_color', 'TEXT'),
                             ('auth_version', 'INTEGER NOT NULL DEFAULT 0'), ('last_seen_at', 'TEXT')]:
            if column not in fields:
                connection.execute(f'ALTER TABLE users ADD COLUMN {column} {kind}')
        # Existing rooms remain server-readable. Ciphertext lives in separate
        # columns, so adding browser encryption never relabels old plaintext.
        for table, additions in (
            ('rooms', [('encryption_mode', "TEXT NOT NULL DEFAULT 'server-readable'"), ('key_id', 'TEXT')]),
            ('messages', [('e2ee_json', 'TEXT')]),
            ('message_versions', [('e2ee_json', 'TEXT')]),
        ):
            fields = {row[1] for row in connection.execute(f'PRAGMA table_info({table})')}
            for column, kind in additions:
                if column not in fields:
                    connection.execute(f'ALTER TABLE {table} ADD COLUMN {column} {kind}')
        now = utcnow()
        connection.execute("INSERT OR IGNORE INTO rooms(id,name,description,visibility,created_at,updated_at) VALUES('main','Main Room','A shared starting point for the community.','public',?,?)", (now, now))
        if not migrated:
            _import_legacy(connection, legacy_path, upload_folder, store)
            connection.execute("INSERT INTO app_meta(key,value) VALUES('legacy_import_v1',?)", (json.dumps({'imported_at': now, 'backup': backup}),))
        connection.execute("INSERT OR IGNORE INTO memberships(room_id,user_id,joined_at) SELECT 'main',id,? FROM users", (now,))
        connection.execute('PRAGMA user_version=4')
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
    try:
        os.chmod(database, 0o600)
    except OSError:
        pass
    return store


def _import_legacy(connection, legacy_path, upload_folder, store):
    try:
        legacy = json.loads(Path(legacy_path).read_text())
    except FileNotFoundError:
        legacy = {}
    except (ValueError, OSError) as error:
        # Never silently discard an existing data file that could not be read.
        raise RuntimeError('The existing chat history could not be imported. Its backup is preserved.') from error
    accounts = legacy.get('accounts', {})
    users = {row['username'].casefold(): row['id'] for row in connection.execute('SELECT id,username FROM users')}
    owners = {}
    versions = {}
    for account, data in accounts.items():
        uid = users.get(account.casefold())
        for message in data.get('messages', []):
            mid = message.get('message_id')
            if not mid:
                # Deterministic legacy ID keeps repeated imports idempotent.
                mid = str(uuid.uuid5(uuid.NAMESPACE_URL, json.dumps(message, sort_keys=True)))
            versions.setdefault(mid, []).append(message)
            if uid and message.get('type') in ('outgoing', 'outgoing_file'):
                owners.setdefault(mid, set()).add(uid)
    room_ids = {'main'} | set(legacy.get('rooms', {}))
    for data in accounts.values():
        room_ids.update(data.get('rooms', []))
        room_ids.update(message.get('room_id', 'main') for message in data.get('messages', []))
    for room_id in sorted(room_ids):
        definition = legacy.get('rooms', {}).get(room_id, {})
        joined_users = [users.get(account.casefold()) for account, data in accounts.items() if room_id in data.get('rooms', [])]
        creator = next((value for value in joined_users if value), None)
        created_at = normalized_time(definition.get('created_at', utcnow()))
        connection.execute('INSERT OR IGNORE INTO rooms(id,name,description,creator_id,created_at,updated_at) VALUES(?,?,?,?,?,?)',
                           (room_id, definition.get('name', room_id), definition.get('description', ''), creator, created_at, created_at))
    for account, data in accounts.items():
        uid = users.get(account.casefold())
        if not uid:
            continue
        for room_id in set(data.get('rooms', [])) | {'main'}:
            connection.execute('INSERT OR IGNORE INTO memberships(room_id,user_id,joined_at) VALUES(?,?,?)', (room_id, uid, utcnow()))
    for mid, copies in versions.items():
        def ranking(message):
            return (bool(message.get('deleted')), str(message.get('last_edited') or message.get('timestamp') or ''), len(message.get('edit_history', [])))
        selected = max(copies, key=ranking)
        outgoing = owners.get(mid, set())
        author = next(iter(outgoing)) if len(outgoing) == 1 else None
        deleted = bool(selected.get('deleted'))
        room_id = selected.get('room_id', 'main')
        timestamp = normalized_time(selected.get('timestamp', utcnow()))
        connection.execute('''INSERT OR IGNORE INTO messages(id,room_id,author_id,legacy_sender,content,type,parent_id,created_at,edited_at,deleted_at,encryption_json)
                              VALUES(?,?,?,?,?,?,?,?,?,?,?)''',
                           (mid, room_id, author, selected.get('sender', 'Legacy message'), '' if deleted else str(selected.get('content', '')),
                            'file' if selected.get('file_info') else 'text', selected.get('parent_id'), timestamp,
                            normalized_time(selected.get('last_edited', timestamp)) if selected.get('edited') else None,
                            normalized_time(selected.get('deleted_at', timestamp)) if deleted else None,
                            json.dumps({'legacy': True, 'verified': False, 'note': 'Imported metadata is not cryptographic evidence.'})))
        for message in copies:
            for edit in message.get('edit_history', []):
                connection.execute('INSERT OR IGNORE INTO message_versions(message_id,content,edited_at) VALUES(?,?,?)',
                                   (mid, str(edit.get('content', '')), normalized_time(edit.get('edited_at', timestamp))))
            for emoji, reactors in message.get('reactions', {}).items():
                for reactor in reactors:
                    uid = users.get(str(reactor).casefold())
                    if uid:
                        connection.execute('INSERT OR IGNORE INTO reactions(message_id,user_id,emoji,created_at) VALUES(?,?,?,?)', (mid, uid, emoji, timestamp))
                    else:
                        connection.execute('INSERT OR IGNORE INTO legacy_reactions(message_id,emoji,username) VALUES(?,?,?)', (mid, emoji, str(reactor)))
        info = next((m.get('file_info') for m in copies if m.get('file_info')), None)
        if info:
            legacy_name = info.get('stored_filename', '')
            if legacy_name and Path(legacy_name).name == legacy_name:
                old_path = Path(upload_folder) / legacy_name
                if old_path.is_file() and not old_path.is_symlink():
                    attachment_id = str(uuid.uuid5(uuid.NAMESPACE_URL, 'attachment:' + mid))
                    payload = old_path.read_bytes()
                    stored_name = store.write(attachment_id, payload)
                    connection.execute('INSERT OR IGNORE INTO attachments(id,message_id,stored_name,original_name,mime_type,size,sha256,legacy_name) VALUES(?,?,?,?,?,?,?,?)',
                                       (attachment_id, mid, stored_name, info.get('filename') or legacy_name,
                                        info.get('mime_type') or 'application/octet-stream', len(payload), hashlib.sha256(payload).hexdigest(), legacy_name))
    # Originals remain untouched in the timestamped backup and at their old paths.
    # The application serves only encrypted attachment records through room ACLs.
