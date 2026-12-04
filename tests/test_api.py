"""Regression coverage for authorization, canonical state, migration and UI contracts."""
import io
import json
import os
from pathlib import Path
import sqlite3
import time

import pytest
from werkzeug.security import generate_password_hash

os.environ['NOISE_SKIP_GLOBAL_APP'] = '1'
from web_ui.app import create_app
from web_ui.storage import connect


class TestTransport:
    __test__ = False

    def __init__(self):
        self.accounts = set()
        self.sent = []
        self.fail = False

    def connect(self, account_id, username):
        if self.fail:
            raise RuntimeError('offline')
        self.accounts.add(account_id)
        return self.status(account_id)

    def status(self, account_id=None):
        return {'connected': account_id in self.accounts, 'available': True, 'protocol': 'Noise_XX_25519_ChaChaPoly_SHA256'}

    def send(self, account_id, content):
        if self.fail:
            raise RuntimeError('offline')
        self.sent.append((account_id, content))
        return {'verified': True, 'algorithm': 'ChaCha20-Poly1305', 'key_id': 'test-transcript', 'encrypted_size': len(content.encode()) + 16}

    def disconnect(self, account_id):
        self.accounts.discard(account_id)

    def close(self):
        pass


@pytest.fixture
def application(tmp_path):
    transport = TestTransport()
    app = create_app({'TESTING': True, 'SECRET_KEY': 'test-secret-with-more-than-thirty-two-characters',
                      'DATABASE': str(tmp_path / 'users.db'), 'LEGACY_CHAT_PATH': str(tmp_path / 'chat_data.json'),
                      'UPLOAD_FOLDER': str(tmp_path / 'uploads'), 'DATA_DIR': str(tmp_path / 'runtime'),
                      'RATE_LIMIT_ENABLED': False, 'TRANSPORT_MANAGER': transport})
    return app


def token(client):
    return client.get('/api/session').json['csrf_token']


def mutate(client, path, data=None, method='post', **kwargs):
    headers = {'X-CSRF-Token': token(client)}
    headers.update(kwargs.pop('headers', {}))
    if data is not None:
        kwargs['json'] = data
    return getattr(client, method)(path, headers=headers, **kwargs)


def signup(app, name):
    client = app.test_client()
    result = mutate(client, '/api/auth/signup', {'username': name, 'password': 'strong-password-123'})
    assert result.status_code == 201, result.json
    return client


def room(client, visibility='public', name='Project Room'):
    result = mutate(client, '/api/rooms', {'name': name, 'description': 'A real room', 'visibility': visibility})
    assert result.status_code == 201, result.json
    return result.json['room']


def send(client, rid, content, **kwargs):
    result = mutate(client, f'/api/rooms/{rid}/messages', {'content': content, **kwargs})
    assert result.status_code in (200, 201), result.json
    return result.json['message']


def test_csrf_and_session_boundaries(application):
    client = application.test_client()
    assert client.post('/api/auth/signup', json={'username': 'Alice', 'password': 'strong-password-123'}).status_code == 403
    assert client.get('/api/rooms').status_code == 401
    assert mutate(client, '/api/auth/signup', {'username': 'Alice', 'password': 'strong-password-123'}, headers={'Origin': 'https://attacker.example'}).status_code == 403
    alice = signup(application, 'Alice')
    assert mutate(alice, '/api/rooms', {'name': '<script>Untrusted text</script>'}).status_code == 201
    assert alice.get('/api/session').json['user']['username'] == 'Alice'
    old_csrf = token(alice)
    assert mutate(alice, '/api/auth/logout').status_code == 200
    assert alice.get('/api/rooms').status_code == 401
    assert token(alice) != old_csrf
    assert mutate(alice, '/api/auth/login', {'username': 'alice', 'password': 'wrong'}).status_code == 401
    assert mutate(alice, '/api/auth/login', {'username': 'alice', 'password': 'strong-password-123'}).status_code == 200
    headers = alice.get('/api/session').headers
    assert "script-src 'self'" in headers['Content-Security-Policy']
    assert "script-src 'unsafe-inline'" not in headers['Content-Security-Policy']
    assert headers['X-Content-Type-Options'] == 'nosniff'
    assert headers['Cache-Control'] == 'no-store'


def test_private_room_invitation_and_all_message_acl(application):
    alice, bob, eve = (signup(application, name) for name in ('Alice', 'Bob', 'Eve'))
    private = room(alice, 'private')
    rid = private['id']
    assert private['invite_code']
    assert not any(item['id'] == rid for item in bob.get('/api/rooms').json['rooms'])
    assert mutate(bob, f'/api/rooms/{rid}/join', {}).status_code == 403
    assert mutate(bob, f'/api/rooms/{rid}/join', {'invite_code': private['invite_code']}).status_code == 200
    message = send(alice, rid, 'Private message')
    assert bob.get(f'/api/messages/{message["id"]}').status_code == 200
    for endpoint in (f'/api/rooms/{rid}/messages', f'/api/rooms/{rid}/members', f'/api/rooms/{rid}/files', f'/api/messages/{message["id"]}', f'/api/messages/{message["id"]}/details'):
        assert eve.get(endpoint).status_code == 404
    assert mutate(eve, f'/api/rooms/{rid}/messages', {'content': 'intrusion'}).status_code == 404
    assert mutate(bob, f'/api/messages/{message["id"]}', {'content': 'forged'}, method='patch').status_code == 403
    assert mutate(bob, f'/api/messages/{message["id"]}', method='delete').status_code == 403
    assert bob.get('/api/search?q=Private').json['messages'][0]['room_name'] == private['name']
    assert eve.get('/api/search?q=Private').json['messages'] == []


def test_idempotence_offline_updates_and_multiple_sessions(application):
    alice, bob = signup(application, 'Alice'), signup(application, 'Bob')
    rid = room(alice)['id']
    assert mutate(bob, f'/api/rooms/{rid}/join', {}).status_code == 200
    message = send(alice, rid, 'Original', client_id='message-request-1')
    again = send(alice, rid, 'Original', client_id='message-request-1')
    assert again['id'] == message['id']
    assert again['client_id'] == 'message-request-1'
    assert len(application.extensions['noise_transport'].sent) == 1
    assert mutate(alice, f'/api/rooms/{rid}/messages', {'content': 'Different', 'client_id': 'message-request-1'}).status_code == 409
    assert mutate(bob, '/api/auth/logout').status_code == 200
    updated = mutate(alice, f'/api/messages/{message["id"]}', {'content': 'Edited while Bob was away'}, method='patch')
    assert updated.json['message']['edit_history'][0]['content'] == 'Original'
    assert mutate(bob, '/api/auth/login', {'username': 'Bob', 'password': 'strong-password-123'}).status_code == 200
    history = bob.get(f'/api/rooms/{rid}/messages').json['messages']
    assert len(history) == 1 and history[0]['content'] == 'Edited while Bob was away'
    assert mutate(bob, f'/api/messages/{message["id"]}/reactions', {'emoji': '👍'}).status_code == 200
    assert mutate(bob, f'/api/messages/{message["id"]}/reactions', {'emoji': '👍'}).status_code == 200
    assert alice.get(f'/api/messages/{message["id"]}').json['message']['reactions'] == {'👍': ['Bob']}
    assert mutate(alice, f'/api/messages/{message["id"]}', method='delete').status_code == 200
    deleted = bob.get(f'/api/messages/{message["id"]}').json['message']
    assert deleted['deleted'] and deleted['content'] == '[Message deleted]' and deleted['edit_history'] == []
    assert mutate(bob, f'/api/messages/{message["id"]}/reactions', {'emoji': '👍'}).status_code == 400


def test_files_encrypted_and_authorized(application):
    alice, bob = signup(application, 'Alice'), signup(application, 'Bob')
    rid = room(alice)['id']
    data = b'Confidential capstone data'
    response = alice.post(
        f'/api/rooms/{rid}/files', headers={'X-CSRF-Token': token(alice)}, data={'file': (io.BytesIO(data), 'notes.txt')})
    assert response.status_code == 201, response.json
    url = response.json['message']['file_info']['url']
    assert alice.get(url).data == data
    assert bob.get(url).status_code == 403
    assert application.test_client().get(url).status_code == 401
    storage = Path(application.config['UPLOAD_FOLDER'])
    assert all(data not in path.read_bytes() for path in storage.iterdir())
    assert alice.post(f'/api/rooms/{rid}/files', headers={'X-CSRF-Token': token(alice)}, data={'file': (io.BytesIO(b'bad'), 'fake.png')}).status_code == 400
    assert bob.post(f'/api/rooms/{rid}/files', headers={'X-CSRF-Token': token(bob)}, data={'file': (io.BytesIO(data), 'notes.txt')}).status_code == 403
    assert mutate(bob, f'/api/rooms/{rid}/join', {}).status_code == 200
    assert bob.get(url).data == data
    mid = response.json['message']['id']
    mutate(alice, f'/api/messages/{mid}', method='delete')
    assert bob.get(url).status_code == 404


def test_password_revokes_other_sessions(application):
    first = signup(application, 'Alice')
    second = application.test_client()
    assert mutate(second, '/api/auth/login', {'username': 'Alice', 'password': 'strong-password-123'}).status_code == 200
    response = mutate(first, '/api/profile/password', {'current_password': 'strong-password-123', 'new_password': 'replacement-password-456'})
    assert response.status_code == 200
    assert first.get('/api/session').json['user']['username'] == 'Alice'
    assert second.get('/api/session').json['user'] is None
    assert mutate(second, '/api/auth/login', {'username': 'Alice', 'password': 'strong-password-123'}).status_code == 401
    assert mutate(second, '/api/auth/login', {'username': 'Alice', 'password': 'replacement-password-456'}).status_code == 200


def test_unread_pagination_drafts_and_error_recovery(application):
    alice, bob = signup(application, 'Alice'), signup(application, 'Bob')
    rid = room(alice)['id']
    mutate(bob, f'/api/rooms/{rid}/join', {})
    for index in range(5):
        send(alice, rid, 'Message ' + str(index))
    page = bob.get(f'/api/rooms/{rid}/messages?limit=2').json
    assert page['has_more'] and len(page['messages']) == 2
    older = bob.get(f'/api/rooms/{rid}/messages?limit=2&before={page["next_cursor"]}').json
    assert not set(item['id'] for item in older['messages']) & set(item['id'] for item in page['messages'])
    listed = next(item for item in bob.get('/api/rooms').json['rooms'] if item['id'] == rid)
    assert listed['unread_count'] == 5
    mutate(bob, f'/api/rooms/{rid}/read')
    listed = next(item for item in bob.get('/api/rooms').json['rooms'] if item['id'] == rid)
    assert listed['unread_count'] == 0
    application.extensions['noise_transport'].fail = True
    failed = mutate(alice, f'/api/rooms/{rid}/messages', {'content': 'unsent draft', 'client_id': 'retry-id'})
    assert failed.status_code == 503
    application.extensions['noise_transport'].fail = False
    recovered = send(alice, rid, 'unsent draft', client_id='retry-id')
    assert recovered['content'] == 'unsent draft'
    assert mutate(bob, f'/api/rooms/{rid}/leave').status_code == 200
    assert bob.get(f'/api/rooms/{rid}/messages').status_code == 403
    assert bob.get('/api/search?q=Message').json['messages'] == []


def test_no_legacy_attack_endpoints_and_gif_fallback(application):
    alice = signup(application, 'Alice')
    assert alice.post('/connect', json={'server': '169.254.169.254', 'port': 80}).status_code == 404
    assert alice.post('/link_preview', json={'url': 'http://127.0.0.1'}).status_code == 404
    assert mutate(alice, '/api/link-preview', {'url': 'http://127.0.0.1'}).json['available'] is False
    assert mutate(alice, '/api/gifs', {'query': 'party'}).status_code == 503


def test_legacy_migration_preserves_hashes_and_deduplicates(tmp_path):
    database, legacy, uploads = tmp_path / 'users.db', tmp_path / 'chat_data.json', tmp_path / 'uploads'
    uploads.mkdir()
    (uploads / 'old_notes.txt').write_bytes(b'legacy attachment')
    original_hash = generate_password_hash('old-password')
    connection = sqlite3.connect(database)
    connection.execute('CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT UNIQUE COLLATE NOCASE,email TEXT,password_hash TEXT,created_at TEXT)')
    connection.execute('INSERT INTO users(id,username,email,password_hash,created_at) VALUES(1,?,?,?,?)', ('Alice', 'alice@example.test', original_hash, '2025-04-01T12:00:00'))
    connection.execute('INSERT INTO users(id,username,email,password_hash,created_at) VALUES(2,?,?,?,?)', ('Bob', '', generate_password_hash('old-password'), '2025-04-01T12:00:00'))
    connection.commit()
    connection.close()
    original = {'message_id': 'old-message', 'type': 'outgoing', 'content': 'Original', 'sender': 'NotAlice', 'room_id': 'main', 'timestamp': '2025-04-01T12:01:00', 'reactions': {'👍': ['Bob']}}
    edited = {**original, 'type': 'incoming', 'content': 'Edited', 'edited': True, 'last_edited': '2025-04-01T12:02:00', 'edit_history': [{'content': 'Original', 'edited_at': '2025-04-01T12:02:00'}]}
    attachment = {'message_id': 'old-file', 'type': 'outgoing_file', 'sender': 'Alice', 'room_id': 'main', 'content': 'Sent a file', 'timestamp': '2025-04-01T12:03:00',
                  'file_info': {'stored_filename': 'old_notes.txt', 'filename': 'notes.txt', 'mime_type': 'text/plain'}}
    legacy.write_text(json.dumps({'accounts': {'Alice': {'rooms': ['main'], 'messages': [original, attachment]}, 'Bob': {'rooms': ['main'], 'messages': [edited, edited]}}, 'rooms': {}}))
    config = {'TESTING': True, 'SECRET_KEY': 'migration-secret-of-at-least-thirty-two-characters', 'DATABASE': str(database), 'LEGACY_CHAT_PATH': str(legacy),
              'UPLOAD_FOLDER': str(uploads), 'DATA_DIR': str(tmp_path / 'runtime'), 'RATE_LIMIT_ENABLED': False, 'TRANSPORT_MANAGER': TestTransport()}
    first = create_app(config)
    second = create_app(config)
    conn = connect(database)
    assert conn.execute('SELECT password_hash FROM users WHERE id=1').fetchone()[0] == original_hash
    assert conn.execute('SELECT COUNT(*) FROM messages').fetchone()[0] == 2
    migrated = conn.execute('SELECT * FROM messages WHERE id=?', ('old-message',)).fetchone()
    assert migrated['content'] == 'Edited' and migrated['author_id'] == 1
    assert conn.execute('SELECT COUNT(*) FROM message_versions').fetchone()[0] == 1
    assert conn.execute('SELECT COUNT(*) FROM attachments').fetchone()[0] == 1
    conn.close()
    assert len(list((tmp_path / 'runtime' / 'backups').iterdir())) == 1
    assert legacy.exists() and (uploads / 'old_notes.txt').read_bytes() == b'legacy attachment'
    client = first.test_client()
    assert mutate(client, '/api/auth/login', {'username': 'alice', 'password': 'old-password'}).status_code == 200
    assert client.get('/api/rooms/main/messages').json['messages'][0]['content'] == 'Edited'
    assert client.get('/files/old_notes.txt').data == b'legacy attachment'


def test_rate_limit_and_bounded_inputs(application):
    application.config['RATE_LIMIT_ENABLED'] = True
    client = application.test_client()
    for _ in range(10):
        assert mutate(client, '/api/auth/signup', {'username': 'short', 'password': 'x'}).status_code == 400
    limited = mutate(client, '/api/auth/signup', {'username': 'short', 'password': 'x'})
    assert limited.status_code == 429 and 299 <= int(limited.headers['Retry-After']) <= 300
    application.config['RATE_LIMIT_ENABLED'] = False
    alice = signup(application, 'Alice')
    rid = room(alice)['id']
    assert mutate(alice, f'/api/rooms/{rid}/messages', {'content': 'x' * 8001}).status_code == 400
    assert mutate(alice, '/api/diagnostics/benchmark', {'count': 2001}).status_code == 400
    assert mutate(alice, '/api/diagnostics/benchmark', {'count': True}).status_code == 400
    assert mutate(alice, '/api/diagnostics/benchmark', {'size': 8193}).status_code == 400
    assert mutate(alice, '/api/diagnostics/benchmark', {'protocols': ['unknown']}).status_code == 400


def test_corrupt_attachment_is_rejected(application):
    alice = signup(application, 'Alice')
    rid = room(alice)['id']
    uploaded = alice.post(f'/api/rooms/{rid}/files', headers={'X-CSRF-Token': token(alice)}, data={'file': (io.BytesIO(b'Attachment'), 'notes.txt')})
    assert uploaded.status_code == 201
    stored = next(Path(application.config['UPLOAD_FOLDER']).iterdir())
    data = bytearray(stored.read_bytes())
    data[-1] ^= 1
    stored.write_bytes(data)
    assert alice.get(uploaded.json['message']['file_info']['url']).status_code == 409


def test_diagnostics_are_measured_and_exports_private(application):
    alice, bob = signup(application, 'Alice'), signup(application, 'Bob')
    assert mutate(alice, '/api/diagnostics/security', {}).status_code == 202
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        report = alice.get('/api/diagnostics/security').json
        if report['status'] != 'running':
            break
        time.sleep(0.02)
    assert report['status'] == 'completed', report
    assert len(report['results']) >= 6
    assert all(result['status'] == 'PASS' and result['duration_ms'] >= 0 for result in report['results'].values())
    assert bob.get('/api/diagnostics/security').json['status'] == 'idle'
    assert mutate(alice, '/api/diagnostics/benchmark', {'protocols': ['noise', 'tls13'], 'count': 3, 'size': 32}).status_code == 202
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        report = alice.get('/api/diagnostics/benchmark').json
        if report['status'] != 'running':
            break
        time.sleep(0.02)
    assert report['status'] == 'completed', report
    assert set(report['results']) == {'noise', 'tls13'}
    assert report['methodology'] and report['environment']
    assert alice.get('/api/diagnostics/benchmark/export.json').json['results'] == report['results']
    assert b'protocol,' in alice.get('/api/diagnostics/benchmark/export.csv').data
    assert bob.get('/api/diagnostics/benchmark/export.json').status_code == 404


def test_search_window_and_monotonic_read_position(application):
    alice, bob = signup(application, 'Alice'), signup(application, 'Bob')
    rid = room(alice)['id']
    mutate(bob, f'/api/rooms/{rid}/join', {})
    posted = [send(alice, rid, f'Window message {index}') for index in range(8)]
    target = posted[2]
    window = bob.get(f'/api/rooms/{rid}/messages?around={target["id"]}&limit=4').json
    assert len(window['messages']) == 4
    assert target['id'] in [message['id'] for message in window['messages']]
    assert [message['seq'] for message in window['messages']] == sorted(message['seq'] for message in window['messages'])
    assert bob.get(f'/api/rooms/{rid}/messages?around=missing').status_code == 404
    mutate(bob, f'/api/rooms/{rid}/read', {'last_read_seq': posted[5]['seq']})
    mutate(bob, f'/api/rooms/{rid}/read', {'last_read_seq': posted[1]['seq']})
    listing = next(item for item in bob.get('/api/rooms').json['rooms'] if item['id'] == rid)
    assert listing['unread_count'] == 2


def test_file_quotas_free_capacity_on_deletion(application):
    alice = signup(application, 'Alice')
    rid = room(alice)['id']
    application.config['MAX_STORAGE_BYTES'] = 20
    def upload(name, content):
        return alice.post(f'/api/rooms/{rid}/files', headers={'X-CSRF-Token': token(alice)}, data={'file': (io.BytesIO(content), name)})
    first = upload('你好.txt', b'1234567890')
    assert first.status_code == 201
    assert first.json['message']['file_info']['filename'] == '你好.txt'
    assert upload('second.txt', b'x' * 15).status_code == 413
    mid = first.json['message']['id']
    assert mutate(alice, f'/api/messages/{mid}', method='delete').status_code == 200
    assert not any(Path(application.config['UPLOAD_FOLDER']).iterdir())
    assert upload('second.txt', b'x' * 15).status_code == 201


def test_login_rotates_and_revokes_previous_browser_token(application):
    alice = signup(application, 'Alice')
    previous = alice.get_cookie('noise_session').value
    copied = application.test_client()
    copied.set_cookie('noise_session', previous)
    assert copied.get('/api/session').json['user']['username'] == 'Alice'
    assert mutate(alice, '/api/auth/login', {'username': 'Alice', 'password': 'strong-password-123'}).status_code == 200
    assert copied.get('/api/session').json['user'] is None
    assert alice.get('/api/session').json['user']['username'] == 'Alice'


def test_unicode_credentials_and_malformed_reactions_fail_cleanly(application):
    alice = signup(application, 'Alice')
    rid = room(alice)['id']
    private = room(alice, 'private', 'Private Unicode Test')
    bob = signup(application, 'Bob')
    assert mutate(bob, f'/api/rooms/{private["id"]}/join', {'invite_code': '你好'}).status_code == 403
    message = send(alice, rid, 'Valid Unicode ✓')
    assert mutate(alice, f'/api/messages/{message["id"]}/reactions', {'emoji': ['invalid']}).status_code == 400
    changed = mutate(alice, '/api/profile/password', {'current_password': 'strong-password-123', 'new_password': '新密码十二字符以上的安全口令123'})
    assert changed.status_code == 200
    mutate(alice, '/api/auth/logout')
    assert mutate(alice, '/api/auth/login', {'username': 'Alice', 'password': '新密码十二字符以上的安全口令123'}).status_code == 200


def test_explicit_data_directory_is_a_complete_isolation_boundary(tmp_path, monkeypatch):
    isolated = tmp_path / 'isolated-runtime'
    monkeypatch.setenv('NOISE_DATA_DIR', str(isolated))
    app = create_app({'TESTING': True, 'SECRET_KEY': 'isolated-test-secret-with-thirty-two-characters',
                      'RATE_LIMIT_ENABLED': False, 'TRANSPORT_MANAGER': TestTransport()})
    assert Path(app.config['DATABASE']) == isolated / 'users.db'
    assert Path(app.config['LEGACY_CHAT_PATH']) == isolated / 'chat_data.json'
    assert Path(app.config['UPLOAD_FOLDER']) == isolated / 'uploads'
    assert Path(app.config['DATA_DIR']) == isolated
    client = signup(app, 'IsolatedAlice')
    assert len(client.get('/api/rooms').json['rooms']) == 1
    connection = connect(app.config['DATABASE'])
    assert [row['username'] for row in connection.execute('SELECT username FROM users')] == ['IsolatedAlice']
    connection.close()
    configured = tmp_path / 'configured-runtime'
    app2 = create_app({'TESTING': True, 'DATA_DIR': str(configured), 'SECRET_KEY': 'configured-test-secret-with-thirty-two-characters',
                       'TRANSPORT_MANAGER': TestTransport()})
    assert Path(app2.config['DATABASE']) == configured / 'users.db'
    assert Path(app2.config['UPLOAD_FOLDER']) == configured / 'uploads'


def test_only_current_static_build_is_served(application, tmp_path):
    client = application.test_client()
    assert client.get('/static/brand.svg').status_code == 200
    assert client.get('/static/js/app.js').status_code == 404
    assert client.get('/static/css/style.css').status_code == 404
    assert client.get('/static/build/../js/app.js').status_code == 404
    assert client.get('/static/build/%2e%2e/js/app.js').status_code == 404
    assert client.get('/static/build/.env').status_code == 404
    # Test a built file without changing parent-owned application assets.
    custom_static = tmp_path / 'static'
    (custom_static / 'build').mkdir(parents=True)
    (custom_static / 'build' / 'app.js').write_text('console.log("bundle")')
    application.static_folder = str(custom_static)
    assert client.get('/static/build/app.js').status_code == 200
    manifest = custom_static / 'build' / 'offline-assets.json'
    manifest.write_text('["/static/build/app.js", "/static/build/app.css"]')
    assert client.get('/static/build/offline-assets.json').status_code == 200
    (custom_static / 'build' / 'private.json').write_text('{"private": true}')
    assert client.get('/static/build/private.json').status_code == 404
    outside = tmp_path / 'secret.js'
    outside.write_text('private data')
    (custom_static / 'build' / 'outside.js').symlink_to(outside)
    assert client.get('/static/build/outside.js').status_code == 404
    manifest.unlink()
    manifest.symlink_to(outside)
    assert client.get('/static/build/offline-assets.json').status_code == 404


def test_style_nonce_changes_per_document_and_matches_csp(application):
    import re
    client = application.test_client()
    first, second = client.get('/'), client.get('/')
    first_nonce = re.search(rb'<meta name="csp-nonce" content="([^"]+)"', first.data).group(1).decode()
    second_nonce = re.search(rb'<meta name="csp-nonce" content="([^"]+)"', second.data).group(1).decode()
    assert first_nonce != second_nonce
    assert f"'nonce-{first_nonce}'" in first.headers['Content-Security-Policy']
    assert "script-src 'self'" in first.headers['Content-Security-Policy']
    assert "style-src 'self' 'unsafe-inline'" not in first.headers['Content-Security-Policy']


def test_concurrent_uploads_cannot_overspend_quota(application):
    from concurrent.futures import ThreadPoolExecutor
    import threading
    alice = signup(application, 'Alice')
    rid = room(alice)['id']
    application.config['MAX_STORAGE_BYTES'] = 30
    cookie = alice.get_cookie('noise_session').value
    barrier = threading.Barrier(2)
    transport = application.extensions['noise_transport']
    original_send = transport.send
    def synchronized_send(account_id, content):
        barrier.wait(timeout=5)
        return original_send(account_id, content)
    transport.send = synchronized_send
    def upload(index):
        client = application.test_client()
        client.set_cookie('noise_session', cookie)
        return client.post(f'/api/rooms/{rid}/files', headers={'X-CSRF-Token': token(client)},
                           data={'file': (io.BytesIO(b'x' * 20), f'file-{index}.txt')})
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(upload, (1, 2)))
    assert sorted(response.status_code for response in responses) == [201, 413]
    connection = connect(application.config['DATABASE'])
    assert connection.execute('SELECT SUM(size) FROM attachments').fetchone()[0] == 20
    connection.close()
    assert len(list(Path(application.config['UPLOAD_FOLDER']).glob('*.enc'))) == 1


def test_download_boundaries_permissions_and_honest_file_metadata(application, tmp_path):
    import stat
    alice = signup(application, 'Alice')
    rid = room(alice)['id']
    response = alice.post(f'/api/rooms/{rid}/files', headers={'X-CSRF-Token': token(alice)},
                          data={'file': (io.BytesIO(b'private file'), 'private.txt')})
    message = response.json['message']
    assert message['encryption']['payload_kind'] == 'attachment_manifest'
    assert message['encryption']['attachment_payload_via_noise'] is False
    assert message['encryption']['verified'] is True
    download = alice.get(message['file_info']['url'])
    assert download.headers['Content-Security-Policy'] == "default-src 'none'; sandbox"
    assert download.data == b'private file'
    assert stat.S_IMODE(Path(application.config['DATABASE']).stat().st_mode) == 0o600
    assert stat.S_IMODE(Path(application.config['DATA_DIR']).stat().st_mode) == 0o700
    assert stat.S_IMODE(Path(application.config['UPLOAD_FOLDER']).stat().st_mode) == 0o700
    blob = next(Path(application.config['UPLOAD_FOLDER']).glob('*.enc'))
    original = blob.read_bytes()
    blob.write_bytes(original + b'extra bytes')
    assert alice.get(message['file_info']['url']).status_code == 404
    blob.unlink()
    external = tmp_path / 'external-file'
    external.write_bytes(original)
    blob.symlink_to(external)
    assert alice.get(message['file_info']['url']).status_code == 404
    blob.unlink()
    if hasattr(os, 'mkfifo'):
        os.mkfifo(blob)
        # The bounded read opens nonblocking and rejects non-regular files.
        assert alice.get(message['file_info']['url']).status_code == 404
