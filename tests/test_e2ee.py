"""API boundary tests using opaque synthetic envelopes, not server-side crypto.

Actual AES-GCM authentication/decryption belongs to the browser integration
tests. These tests prove routing, authorization and persistence invariants.
"""
import base64
import copy
import hashlib
import io
import json
import os
import uuid

import pytest

os.environ['NOISE_SKIP_GLOBAL_APP'] = '1'
from web_ui.app import create_app
from web_ui.storage import connect, initialize


KEY_ID = hashlib.sha256(b'synthetic-key-commitment-only').hexdigest()


class OpaqueTransport:
    def __init__(self):
        self.sent = []

    def status(self, account_id=None):
        return {'connected': True, 'available': True}

    def connect(self, account_id, username):
        return self.status(account_id)

    def send(self, account_id, payload):
        if len(payload.encode()) > 32000:
            raise ValueError('Synthetic transport enforces the real relay content limit')
        self.sent.append(payload)
        return {'verified': True, 'algorithm': 'synthetic-transport'}

    def disconnect(self, account_id):
        pass


@pytest.fixture
def application(tmp_path):
    return create_app({'TESTING': True, 'SECRET_KEY': 'synthetic-e2ee-session-secret-at-least-32-characters',
                       'DATABASE': str(tmp_path / 'chat.db'), 'LEGACY_CHAT_PATH': str(tmp_path / 'missing.json'),
                       'UPLOAD_FOLDER': str(tmp_path / 'uploads'), 'DATA_DIR': str(tmp_path / 'runtime'),
                       'RATE_LIMIT_ENABLED': False, 'TRANSPORT_MANAGER': OpaqueTransport()})


def change(client, path, data=None, method='POST'):
    csrf = client.get('/api/session').json['csrf_token']
    return client.open(path, method=method, json=data, headers={'X-CSRF-Token': csrf})


def account(application, name):
    client = application.test_client()
    response = change(client, '/api/auth/signup', {'username': name, 'email': name + '@e2ee.example',
                                                  'password': 'Synthetic-E2EE-password-123'})
    assert response.status_code == 201, response.json
    return client


def create_room(client, **extra):
    response = change(client, '/api/rooms', {'name': 'Encrypted review', 'visibility': 'private',
                                            'encryption_mode': 'browser-aesgcm-v1', 'key_id': KEY_ID, **extra})
    assert response.status_code == 201, response.json
    return response.json['room']


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def envelope(client, room, client_id, kind='message', parent_id=None):
    return {'v': 1, 'alg': 'A256GCM', 'kid': room['key_id'], 'iv': encode(os.urandom(12)),
            'ct': encode(os.urandom(40)), 'context': {'room_id': room['id'], 'kind': kind,
            'client_id': client_id, 'sender_id': str(client.get('/api/session').json['user']['id']),
            'parent_id': parent_id, 'revision_id': str(uuid.uuid4())}}


def send(client, room, **extra):
    client_id = extra.pop('client_id', str(uuid.uuid4()))
    value = extra.pop('e2ee', None) or envelope(client, room, client_id, parent_id=extra.get('parent_id'))
    response = change(client, f'/api/rooms/{room["id"]}/messages', {'client_id': client_id, 'e2ee': value, **extra})
    assert response.status_code == 201, response.json
    return response.json['message']


def upload(client, room, value, payload, client_id, filename='payload.bin', **extra):
    csrf = client.get('/api/session').json['csrf_token']
    return client.post(f'/api/rooms/{room["id"]}/files',
                       data={'e2ee': json.dumps(value), 'client_id': client_id,
                             'file': (io.BytesIO(payload), filename, 'application/octet-stream'), **extra},
                       headers={'X-CSRF-Token': csrf})


def test_mode_is_additive_private_only_and_capabilities_are_honest(application):
    alice = account(application, 'Alice')
    session = alice.get('/api/session')
    assert session.json['security']['browser_e2ee'] is True
    assert session.json['security']['mode'] == 'per-room'
    assert 'camera=(self)' in session.headers['Permissions-Policy']
    assert "worker-src 'self' blob:" in session.headers['Content-Security-Policy']
    assert alice.get('/api/rooms/main').json['room']['encryption_mode'] == 'server-readable'
    assert create_room(alice)['encryption_mode'] == 'browser-aesgcm-v1'
    for data in [
        {'visibility': 'public', 'encryption_mode': 'browser-aesgcm-v1', 'key_id': KEY_ID},
        {'visibility': 'private', 'encryption_mode': 'browser-aesgcm-v1'},
        {'visibility': 'private', 'encryption_mode': 'browser-aesgcm-v1', 'key_id': 'x' * 64},
        {'visibility': 'private', 'encryption_mode': 'unsupported'},
        {'visibility': 'private', 'key_id': KEY_ID},
    ]:
        assert change(alice, '/api/rooms', {'name': 'Invalid', **data}).status_code == 400


def test_encrypted_rooms_reject_plaintext_on_all_write_paths(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    message = send(alice, room)
    endpoint = f'/api/rooms/{room["id"]}/messages'
    assert change(alice, endpoint, {'content': 'Do not store this plaintext'}).status_code == 400
    value = envelope(alice, room, 'mixed')
    assert change(alice, endpoint, {'client_id': 'mixed', 'e2ee': value, 'content': ''}).status_code == 400
    assert change(alice, f'/api/messages/{message["id"]}', {'content': 'Plain edit'}, 'PATCH').status_code == 400
    assert change(alice, f'/api/messages/{message["id"]}/reactions', {'emoji': '🔥'}).status_code == 400
    assert upload(alice, room, envelope(alice, room, 'file1', 'file'), b'x' * 32, 'file1', filename='secret.txt').status_code == 400
    assert upload(alice, room, envelope(alice, room, 'file2', 'file'), b'x' * 32, 'file2', original_name='secret.txt').status_code == 400


@pytest.mark.parametrize('mutation', [
    lambda e: e.update(v=True), lambda e: e.update(v=2), lambda e: e.update(alg='AES-CBC'),
    lambda e: e.update(kid='0' * 64), lambda e: e.update(kid='a' * 63),
    lambda e: e.update(iv=encode(b'x' * 11)), lambda e: e.update(iv=encode(b'x' * 13)),
    lambda e: e.update(iv=e['iv'] + '='), lambda e: e.update(ct=encode(b'x' * 15)),
    lambda e: e.update(ct='!!!'), lambda e: e.update(ct='A' * 100000),
    lambda e: e.update(content='secret'), lambda e: e['context'].update(content='secret'),
    lambda e: e['context'].update(room_id='main'), lambda e: e['context'].update(sender_id='999'),
    lambda e: e['context'].update(sender_id=1), lambda e: e['context'].update(client_id='different'),
    lambda e: e['context'].update(kind='file'), lambda e: e['context'].update(parent_id='different'),
    lambda e: e['context'].update(revision_id='invalid'), lambda e: e['context'].pop('parent_id'),
])
def test_envelope_validation_does_not_decrypt_or_accept_unbound_context(application, mutation):
    alice = account(application, 'Alice')
    room = create_room(alice)
    value = envelope(alice, room, 'request1')
    mutation(value)
    response = change(alice, f'/api/rooms/{room["id"]}/messages', {'client_id': 'request1', 'e2ee': value})
    assert response.status_code == 400, response.json
    with connect(application.config['DATABASE']) as db:
        assert db.execute('SELECT COUNT(*) FROM messages WHERE room_id=?', (room['id'],)).fetchone()[0] == 0


def test_exact_retry_is_idempotent_and_changed_ciphertext_conflicts(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    value = envelope(alice, room, 'request1')
    message = send(alice, room, client_id='request1', e2ee=value)
    reordered = dict(reversed(list(value.items())))
    retry = change(alice, f'/api/rooms/{room["id"]}/messages', {'client_id': 'request1', 'e2ee': reordered})
    assert retry.status_code == 200 and retry.json['duplicate']
    assert retry.json['message']['id'] == message['id']
    different = copy.deepcopy(value)
    different['ct'] = encode(os.urandom(40))
    assert change(alice, f'/api/rooms/{room["id"]}/messages', {'client_id': 'request1', 'e2ee': different}).status_code == 409
    assert len(application.extensions['noise_transport'].sent) == 1


def test_large_envelopes_cross_the_bounded_relay_without_truncation(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    value = envelope(alice, room, 'largest')
    value['ct'] = encode(os.urandom(65536))
    message = send(alice, room, client_id='largest', e2ee=value)
    assert message['e2ee'] == value
    parts = [json.loads(part) for part in application.extensions['noise_transport'].sent]
    assert len(parts) == message['encryption']['transport_chunks'] == 4
    rebuilt = ''.join(part['data'] for part in parts)
    assert json.loads(rebuilt) == value
    assert all(part['sha256'] == hashlib.sha256(rebuilt.encode()).hexdigest() for part in parts)
    assert [part['part'] for part in parts] == [1, 2, 3, 4]
    assert all(part['parts'] == 4 for part in parts)


def test_failed_fragment_delivery_does_not_save_a_partial_message(application, monkeypatch):
    alice = account(application, 'Alice')
    room = create_room(alice)
    value = envelope(alice, room, 'partial')
    value['ct'] = encode(os.urandom(50000))
    transport = application.extensions['noise_transport']
    deliver = transport.send

    def fail_after_first(account_id, payload):
        if transport.sent:
            raise ConnectionError('synthetic relay interruption')
        return deliver(account_id, payload)

    monkeypatch.setattr(transport, 'send', fail_after_first)
    response = change(alice, f'/api/rooms/{room["id"]}/messages', {'client_id': 'partial', 'e2ee': value})
    assert response.status_code == 503
    with connect(application.config['DATABASE']) as db:
        assert db.execute('SELECT COUNT(*) FROM messages WHERE room_id=?', (room['id'],)).fetchone()[0] == 0
    monkeypatch.setattr(transport, 'send', deliver)
    assert send(alice, room, client_id='partial', e2ee=value)['e2ee'] == value


def test_edits_history_reply_saved_and_preview_remain_opaque_with_context(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    original = send(alice, room)
    first_envelope = original['e2ee']
    revised = envelope(alice, room, original['client_id'])
    response = change(alice, f'/api/messages/{original["id"]}', {'e2ee': revised}, 'PATCH')
    assert response.status_code == 200, response.json
    edited = response.json['message']
    assert edited['content'] == '' and edited['e2ee'] == revised
    history = edited['edit_history'][0]
    assert history['content'] == '' and history['e2ee'] == first_envelope
    for key in ('room_id', 'client_id', 'sender_id', 'parent_id', 'encryption_mode', 'key_id'):
        assert history[key] == original[key]
    retry = change(alice, f'/api/messages/{original["id"]}', {'e2ee': revised}, 'PATCH')
    assert len(retry.json['message']['edit_history']) == 1
    reused_nonce = envelope(alice, room, original['client_id'])
    reused_nonce['iv'] = first_envelope['iv']
    assert change(alice, f'/api/messages/{original["id"]}', {'e2ee': reused_nonce}, 'PATCH').status_code == 400
    reply = send(alice, room, parent_id=original['id'])
    assert reply['parent']['e2ee'] == revised and reply['parent']['content'] == ''
    for key in ('room_id', 'client_id', 'sender_id', 'parent_id', 'encryption_mode', 'key_id'):
        assert reply['parent'][key] == original[key]
    assert change(alice, f'/api/messages/{original["id"]}/saved', method='PUT').status_code == 200
    assert alice.get('/api/saved').json['messages'][0]['e2ee'] == revised
    assert alice.get(f'/api/rooms/{room["id"]}').json['room']['last_message']['e2ee'] == reply['e2ee']
    with connect(application.config['DATABASE']) as db:
        stored = db.execute('SELECT content,e2ee_json FROM messages WHERE id=?', (original['id'],)).fetchone()
        version = db.execute('SELECT content,e2ee_json FROM message_versions WHERE message_id=?', (original['id'],)).fetchone()
        assert stored['content'] == version['content'] == ''
        assert json.loads(stored['e2ee_json']) == revised
        assert json.loads(version['e2ee_json']) == first_envelope


def test_two_account_acl_and_encrypted_per_user_reactions(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    message = send(alice, room)
    url = f'/api/messages/{message["id"]}'
    react_url = url + '/reactions/encrypted'
    bob_reaction = envelope(bob, room, message['id'], 'reaction')
    assert bob.get(url).status_code == 404
    assert bob.get(f'/api/rooms/{room["id"]}/export').status_code == 404
    assert change(bob, react_url, {'e2ee': bob_reaction}, 'PUT').status_code == 404
    assert change(bob, f'/api/rooms/{room["id"]}/join', {'invite_code': room['invite_code']}).status_code == 200
    assert change(bob, url, {'e2ee': envelope(bob, room, message['client_id'])}, 'PATCH').status_code == 403
    alice_reaction = envelope(alice, room, message['id'], 'reaction')
    assert change(alice, react_url, {'e2ee': alice_reaction}, 'PUT').status_code == 200
    response = change(bob, react_url, {'e2ee': bob_reaction}, 'PUT')
    assert response.status_code == 200, response.json
    assert response.json['message']['reactions'] == {}
    assert {entry['sender'] for entry in response.json['message']['encrypted_reactions']} == {'Alice', 'Bob'}
    replacement = envelope(bob, room, message['id'], 'reaction')
    response = change(bob, react_url, {'e2ee': replacement}, 'PUT')
    assert len(response.json['message']['encrypted_reactions']) == 2
    with connect(application.config['DATABASE']) as db:
        assert db.execute('SELECT COUNT(*) FROM reactions').fetchone()[0] == 0
        assert db.execute('SELECT COUNT(*) FROM encrypted_reactions').fetchone()[0] == 2
    assert change(bob, f'/api/rooms/{room["id"]}/leave').status_code == 200
    assert bob.get(url).status_code == 404
    assert change(bob, react_url, {'e2ee': replacement}, 'PUT').status_code == 404


def test_encrypted_files_are_generic_opaque_idempotent_and_authorized(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    value = envelope(alice, room, 'file1', 'file')
    binary = os.urandom(128)
    response = upload(alice, room, value, binary, 'file1')
    assert response.status_code == 201, response.json
    message = response.json['message']
    receipt = message['file_info']
    assert message['e2ee'] == value and message['content'] == ''
    assert receipt['filename'] == 'payload.bin' and receipt['mime_type'] == 'application/octet-stream'
    assert receipt['browser_encrypted'] is True
    assert receipt['ciphertext_sha256'] == hashlib.sha256(binary).hexdigest()
    retry = upload(alice, room, value, binary, 'file1')
    assert retry.status_code == 200 and retry.json['duplicate']
    assert retry.json['message']['id'] == message['id']
    assert upload(alice, room, value, os.urandom(128), 'file1').status_code == 409
    assert bob.get(receipt['url']).status_code == 404
    assert change(bob, f'/api/rooms/{room["id"]}/join', {'invite_code': room['invite_code']}).status_code == 200
    downloaded = bob.get(receipt['url'] + '?inline=1')
    assert downloaded.data == binary
    assert downloaded.headers['Content-Disposition'].startswith('attachment;')
    assert downloaded.mimetype == 'application/octet-stream'
    assert alice.get(f'/api/rooms/{room["id"]}/files').json['files'][0]['e2ee'] == value
    with connect(application.config['DATABASE']) as db:
        stored = db.execute('SELECT * FROM attachments WHERE id=?', (receipt['id'],)).fetchone()
        assert stored['original_name'] == 'payload.bin'
        disk = (application.extensions['noise_files'].directory / stored['stored_name']).read_bytes()
        assert disk != binary  # Existing server-at-rest layer wraps ciphertext.
    assert change(alice, f'/api/messages/{message["id"]}', method='DELETE').status_code == 200
    assert bob.get(receipt['url']).status_code == 404


def test_encrypted_file_limits_validation_and_quota(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    value = envelope(alice, room, 'file1', 'file')
    application.config['MAX_FILE_BYTES'] = 32
    assert upload(alice, room, value, b'x' * 49, 'file1').status_code == 413
    assert upload(alice, room, value, b'x' * 15, 'file1').status_code == 400
    application.config['MAX_STORAGE_BYTES'] = 20
    assert upload(alice, room, value, b'x' * 32, 'file1').status_code == 413
    with connect(application.config['DATABASE']) as db:
        assert db.execute('SELECT COUNT(*) FROM attachments').fetchone()[0] == 0


def test_encrypted_export_contains_only_ciphertext_and_search_is_explicit(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    first = send(alice, room)
    second = send(alice, room, parent_id=first['id'])
    reaction = envelope(alice, room, second['id'], 'reaction')
    assert change(alice, f'/api/messages/{second["id"]}/reactions/encrypted', {'e2ee': reaction}, 'PUT').status_code == 200
    exported_response = alice.get(f'/api/rooms/{room["id"]}/export')
    assert exported_response.status_code == 200, exported_response.json
    exported = exported_response.json
    assert exported['message_count'] == 2
    assert exported['room']['key_id'] == KEY_ID
    assert exported['messages'][0]['e2ee'] == first['e2ee']
    assert exported['messages'][1]['parent']['e2ee'] == first['e2ee']
    assert exported['messages'][1]['encrypted_reactions'][0]['e2ee'] == reaction
    assert 'ciphertext' in exported['scope'].lower()
    assert all(item['content'] == '' and not item['reactions'] for item in exported['messages'])
    assert all('edit_history' not in item and 'encryption' not in item for item in exported['messages'])
    assert alice.get(f'/api/rooms/{room["id"]}/export?format=markdown').status_code == 400
    search = alice.get(f'/api/search?q=secret&room={room["id"]}')
    assert search.json['messages'] == [] and search.json['encrypted_content_searched'] is False
    assert 'browser' in search.json['scope']


def test_deletion_removes_encrypted_revisions_and_reactions(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    message = send(alice, room)
    assert change(alice, f'/api/messages/{message["id"]}', {'e2ee': envelope(alice, room, message['client_id'])}, 'PATCH').status_code == 200
    assert change(alice, f'/api/messages/{message["id"]}/reactions/encrypted', {'e2ee': envelope(alice, room, message['id'], 'reaction')}, 'PUT').status_code == 200
    deleted = change(alice, f'/api/messages/{message["id"]}', method='DELETE').json['message']
    assert deleted['deleted'] and deleted['e2ee'] is None and deleted['edit_history'] == [] and deleted['encrypted_reactions'] == []
    with connect(application.config['DATABASE']) as db:
        assert db.execute('SELECT e2ee_json FROM messages WHERE id=?', (message['id'],)).fetchone()[0] is None
        assert db.execute('SELECT encryption_json FROM messages WHERE id=?', (message['id'],)).fetchone()[0] == '{}'
        assert db.execute('SELECT COUNT(*) FROM message_versions WHERE message_id=?', (message['id'],)).fetchone()[0] == 0
        assert db.execute('SELECT COUNT(*) FROM encrypted_reactions WHERE message_id=?', (message['id'],)).fetchone()[0] == 0


def test_legacy_rooms_do_not_silently_accept_encrypted_envelopes(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    value = envelope(alice, room, 'request1')
    assert change(alice, '/api/rooms/main/messages', {'client_id': 'request1', 'e2ee': value}).status_code == 400
    legacy = change(alice, '/api/rooms/main/messages', {'content': 'Legacy content stays server readable.'}).json['message']
    assert legacy['encryption_mode'] == 'server-readable' and legacy['e2ee'] is None
    assert change(alice, f'/api/messages/{legacy["id"]}', {'e2ee': value}, 'PATCH').status_code == 400
    assert change(alice, f'/api/messages/{legacy["id"]}/reactions/encrypted', {'e2ee': value}, 'PUT').status_code == 400


def test_encrypted_writes_keep_authentication_and_csrf(application):
    anonymous = application.test_client()
    alice = account(application, 'Alice')
    room = create_room(alice)
    assert change(anonymous, f'/api/rooms/{room["id"]}/messages', {}).status_code == 401
    assert alice.post(f'/api/rooms/{room["id"]}/messages', json={}).status_code == 403


def test_additive_e2ee_migration_preserves_preexisting_plaintext_rows(application):
    alice = account(application, 'Alice')
    legacy = change(alice, '/api/rooms/main/messages', {'content': 'Existing history stays readable.'}).json['message']
    with connect(application.config['DATABASE']) as db:
        db.execute('DROP TABLE encrypted_reactions')
        db.execute('ALTER TABLE rooms DROP COLUMN encryption_mode')
        db.execute('ALTER TABLE rooms DROP COLUMN key_id')
        db.execute('ALTER TABLE messages DROP COLUMN e2ee_json')
        db.execute('ALTER TABLE message_versions DROP COLUMN e2ee_json')
        db.execute('PRAGMA user_version=3')
    for _ in range(2):
        initialize(application.config['DATABASE'], application.config['LEGACY_CHAT_PATH'],
                   application.config['UPLOAD_FOLDER'], application.config['DATA_DIR'])
    preserved = alice.get(f'/api/messages/{legacy["id"]}').json['message']
    assert preserved['content'] == legacy['content']
    assert preserved['encryption_mode'] == 'server-readable' and preserved['e2ee'] is None
    assert alice.get('/api/rooms/main').json['room']['key_id'] is None
    assert create_room(alice)['encryption_mode'] == 'browser-aesgcm-v1'
    with connect(application.config['DATABASE']) as db:
        assert db.execute('PRAGMA user_version').fetchone()[0] == 4


def test_concurrent_encrypted_edit_is_explicit_instead_of_overwriting(application, monkeypatch):
    alice = account(application, 'Alice')
    room = create_room(alice)
    original = send(alice, room)
    concurrent = envelope(alice, room, original['client_id'])
    attempted = envelope(alice, room, original['client_id'])
    transport = application.extensions['noise_transport']
    deliver = transport.send

    def edit_while_network_sends(account_id, payload):
        with connect(application.config['DATABASE']) as db:
            db.execute('UPDATE messages SET e2ee_json=? WHERE id=?',
                       (json.dumps(concurrent, sort_keys=True, separators=(',', ':')), original['id']))
        return deliver(account_id, payload)

    monkeypatch.setattr(transport, 'send', edit_while_network_sends)
    response = change(alice, f'/api/messages/{original["id"]}', {'e2ee': attempted}, 'PATCH')
    assert response.status_code == 409
    assert alice.get(f'/api/messages/{original["id"]}').json['message']['e2ee'] == concurrent
