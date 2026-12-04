"""Integration checks for private bookmarks, complete exports and public PWA assets."""
import io
import hashlib
import json
import os
from pathlib import Path

import pytest

os.environ['NOISE_SKIP_GLOBAL_APP'] = '1'
from web_ui.app import create_app
from web_ui.storage import connect, initialize, utcnow


class LocalTransport:
    def connect(self, account_id, username):
        return self.status(account_id)

    def status(self, account_id=None):
        return {'connected': True, 'available': True}

    def send(self, account_id, content):
        return {'verified': True, 'algorithm': 'test-fixture', 'key_id': 'not-an-export-field'}

    def disconnect(self, account_id):
        pass


@pytest.fixture
def application(tmp_path):
    return create_app({'TESTING': True, 'SECRET_KEY': 'test-portability-secret-with-at-least-thirty-two-characters',
                       'DATABASE': str(tmp_path / 'users.db'), 'LEGACY_CHAT_PATH': str(tmp_path / 'absent.json'),
                       'UPLOAD_FOLDER': str(tmp_path / 'uploads'), 'DATA_DIR': str(tmp_path / 'runtime'),
                       'RATE_LIMIT_ENABLED': False, 'TRANSPORT_MANAGER': LocalTransport()})


def change(client, path, data=None, method='POST'):
    csrf = client.get('/api/session').json['csrf_token']
    return client.open(path, method=method, json=data, headers={'X-CSRF-Token': csrf})


def account(application, name):
    client = application.test_client()
    response = change(client, '/api/auth/signup', {'username': name, 'email': name + '@private.example',
                                                   'password': 'Synthetic-portability-password-123'})
    assert response.status_code == 201, response.json
    return client


def create_room(client, visibility='private'):
    response = change(client, '/api/rooms', {'name': 'Review notes / Δ', 'visibility': visibility,
                                            'description': 'A project transcript.'})
    assert response.status_code == 201, response.json
    return response.json['room']


def join(client, room):
    return change(client, f'/api/rooms/{room["id"]}/join', {'invite_code': room['invite_code']})


def send(client, room, content, **extra):
    response = change(client, f'/api/rooms/{room["id"]}/messages', {'content': content, **extra})
    assert response.status_code == 201, response.json
    return response.json['message']


def saved_url(message):
    return f'/api/messages/{message["id"]}/saved'


def test_bookmarks_are_private_idempotent_and_follow_canonical_edits(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    assert join(bob, room).status_code == 200
    message = send(alice, room, 'Original note')
    assert message['is_saved'] is False
    for _ in range(2):
        result = change(bob, saved_url(message), method='PUT')
        assert result.status_code == 200 and result.json['saved'] is True
    assert alice.get('/api/saved').json['total'] == 0
    saved = bob.get('/api/saved').json
    assert saved['total'] == 1 and not saved['has_more']
    assert saved['messages'][0]['id'] == message['id']
    assert saved['messages'][0]['saved_at'] and saved['messages'][0]['is_saved']
    assert saved['messages'][0]['room_name'] == room['name']
    assert bob.get(f'/api/rooms/{room["id"]}/messages').json['messages'][0]['is_saved']
    assert not alice.get(f'/api/messages/{message["id"]}').json['message']['is_saved']
    assert change(alice, f'/api/messages/{message["id"]}', {'content': 'Current edited note'}, 'PATCH').status_code == 200
    assert bob.get('/api/saved').json['messages'][0]['content'] == 'Current edited note'
    reaction = change(bob, f'/api/messages/{message["id"]}/reactions', {'emoji': '👍'})
    assert reaction.json['message']['is_saved']
    for _ in range(2):
        assert change(bob, saved_url(message), method='DELETE').json['saved'] is False
    assert bob.get('/api/saved').json['total'] == 0
    with connect(application.config['DATABASE']) as db:
        columns = {row['name'] for row in db.execute('PRAGMA table_info(saved_messages)')}
        assert columns == {'id', 'user_id', 'message_id', 'created_at'}


def test_bookmarks_require_access_and_hide_departed_rooms_until_rejoining(application):
    alice, bob, eve = (account(application, name) for name in ('Alice', 'Bob', 'Eve'))
    room = create_room(alice)
    message = send(alice, room, 'Private project note')
    assert change(eve, saved_url(message), method='PUT').status_code == 404
    assert change(eve, saved_url(message), method='DELETE').status_code == 404
    assert eve.get('/api/saved').json['messages'] == []
    assert join(bob, room).status_code == 200
    assert change(bob, saved_url(message), method='PUT').status_code == 200
    assert change(bob, f'/api/rooms/{room["id"]}/leave').status_code == 200
    assert bob.get('/api/saved').json['total'] == 0
    assert change(bob, saved_url(message), method='PUT').status_code == 404
    assert join(bob, room).status_code == 200
    assert bob.get('/api/saved').json['messages'][0]['id'] == message['id']


def test_saved_messages_persist_across_server_initialization_and_another_session(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    message = send(alice, room, 'A note available on another device')
    assert change(alice, saved_url(message), method='PUT').status_code == 200
    keys = ('TESTING', 'SECRET_KEY', 'DATABASE', 'LEGACY_CHAT_PATH', 'UPLOAD_FOLDER',
            'DATA_DIR', 'RATE_LIMIT_ENABLED', 'TRANSPORT_MANAGER')
    restarted = create_app({key: application.config[key] for key in keys})
    another_session = restarted.test_client()
    result = change(another_session, '/api/auth/login', {'username': 'Alice',
                                                        'password': 'Synthetic-portability-password-123'})
    assert result.status_code == 200
    assert another_session.get('/api/saved').json['messages'][0]['id'] == message['id']
    assert another_session.get(f'/api/messages/{message["id"]}').json['message']['is_saved']


def test_deleting_a_message_removes_every_bookmark_without_a_plaintext_copy(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    join(bob, room)
    message = send(alice, room, 'Content to remove')
    for client in (alice, bob):
        assert change(client, saved_url(message), method='PUT').status_code == 200
    deleted = change(alice, f'/api/messages/{message["id"]}', method='DELETE')
    assert deleted.json['message']['deleted'] and not deleted.json['message']['is_saved']
    assert alice.get('/api/saved').json['messages'] == bob.get('/api/saved').json['messages'] == []
    assert change(bob, saved_url(message), method='PUT').status_code == 400
    assert change(bob, saved_url(message), method='DELETE').status_code == 200
    with connect(application.config['DATABASE']) as db:
        assert db.execute('SELECT COUNT(*) FROM saved_messages').fetchone()[0] == 0


def test_saved_pagination_is_stable_and_capacity_allows_idempotent_saves(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    messages = [send(alice, room, f'Note {index}') for index in range(5)]
    for message in messages:
        assert change(alice, saved_url(message), method='PUT').status_code == 200
    page = alice.get('/api/saved?limit=2').json
    assert page['total'] == 5 and page['has_more']
    ids = [item['id'] for item in page['messages']]
    while page['has_more']:
        page = alice.get('/api/saved?limit=2&cursor=' + str(page['next_cursor'])).json
        ids.extend(item['id'] for item in page['messages'])
    assert ids == [item['id'] for item in reversed(messages)]
    for query in ('limit=0', 'limit=101', 'limit=x', 'cursor=0', 'cursor=-1', 'cursor=x', 'cursor=9223372036854775808'):
        assert alice.get('/api/saved?' + query).status_code == 400
    application.config['MAX_SAVED_MESSAGES'] = 5
    assert change(alice, saved_url(messages[0]), method='PUT').status_code == 200
    assert change(alice, saved_url(send(alice, room, 'Over capacity')), method='PUT').status_code == 409


def test_export_is_complete_beyond_one_page_and_excludes_internal_and_deleted_data(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    join(bob, room)
    original = send(alice, room, 'Previous sensitive version')
    change(alice, f'/api/messages/{original["id"]}', {'content': 'Current review note'}, 'PATCH')
    change(bob, f'/api/messages/{original["id"]}/reactions', {'emoji': '🎉'})
    reply = send(bob, room, 'Reply with Unicode: café / 中文', parent_id=original['id'])
    erased = send(alice, room, 'Erased sensitive content')
    change(alice, f'/api/messages/{erased["id"]}', method='DELETE')
    token = alice.get('/api/session').json['csrf_token']
    file = alice.post(f'/api/rooms/{room["id"]}/files', headers={'X-CSRF-Token': token},
                       data={'file': (io.BytesIO(b'Synthetic export receipt\n'), 'review-notes.txt')})
    assert file.status_code == 201, file.json
    attachment = file.json['message']['file_info']
    change(bob, saved_url(original), method='PUT')
    with connect(application.config['DATABASE']) as db:
        author = db.execute('SELECT id FROM users WHERE username=?', ('Alice',)).fetchone()[0]
        db.executemany('INSERT INTO messages(id,room_id,author_id,content,created_at,encryption_json) VALUES(?,?,?,?,?,?)',
                       [(f'bulk-{index}', room['id'], author, f'Bulk note {index}', utcnow(),
                         json.dumps({'private_internal_metadata': 'never-export-this'})) for index in range(125)])
        before_read = db.execute('SELECT last_read_seq FROM memberships WHERE room_id=? AND user_id=(SELECT id FROM users WHERE username=?)',
                                 (room['id'], 'Bob')).fetchone()[0]
    response = bob.get(f'/api/rooms/{room["id"]}/export?format=json')
    assert response.status_code == 200 and response.mimetype == 'application/json'
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.headers['Content-Disposition'].startswith('attachment;')
    assert response.headers['X-Export-Message-Count'] == '129'
    exported = response.json
    assert exported['schema'] == 'noise-room-export' and exported['version'] == 1
    assert exported['message_count'] == len(exported['messages']) == 129
    assert exported['messages'][0]['content'] == 'Current review note'
    assert exported['messages'][0]['reactions'] == {'🎉': ['Bob']}
    assert exported['messages'][1]['id'] == reply['id'] and exported['messages'][1]['parent_id'] == original['id']
    assert exported['messages'][2]['deleted'] and exported['messages'][2]['content'] == '[Message deleted]'
    assert exported['messages'][3]['file_info']['sha256'] == attachment['sha256']
    assert exported['messages'][3]['file_info']['download_url'] == attachment['download_url']
    assert exported['messages'][-1]['content'] == 'Bulk note 124'
    serialized = response.get_data(as_text=True)
    for forbidden in ('Previous sensitive version', 'Erased sensitive content', 'never-export-this',
                      'not-an-export-field', 'private.example', 'password_hash', 'invite_code', room['invite_code'],
                      'client_id', 'edit_history', 'auth_version', 'is_saved', 'stored_name', 'session-secret'):
        assert forbidden not in serialized
    markdown = bob.get(f'/api/rooms/{room["id"]}/export?format=markdown')
    assert markdown.status_code == 200 and markdown.mimetype == 'text/markdown'
    assert markdown.headers['Content-Disposition'].endswith('.md')
    body = markdown.get_data(as_text=True)
    assert 'Messages: 129' in body and 'Bulk note 124' in body and 'café / 中文' in body
    assert attachment['sha256'] in body and attachment['download_url'] in body
    assert 'Previous sensitive version' not in body and 'Erased sensitive content' not in body
    assert 'Plaintext snapshot' in body and 'not embedded' in body
    with connect(application.config['DATABASE']) as db:
        after_read = db.execute('SELECT last_read_seq FROM memberships WHERE room_id=? AND user_id=(SELECT id FROM users WHERE username=?)',
                                (room['id'], 'Bob')).fetchone()[0]
    assert after_read == before_read


@pytest.mark.parametrize('visibility,denied', [('private', 404), ('public', 403)])
def test_export_requires_current_membership_and_safe_format(application, visibility, denied):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice, visibility)
    send(alice, room, 'Authorized history')
    url = f'/api/rooms/{room["id"]}/export'
    assert application.test_client().get(url).status_code == 401
    assert bob.get(url).status_code == denied
    assert bob.get(url + '?format=markdown').status_code == denied
    assert join(bob, room).status_code == 200
    assert bob.get(url).status_code == 200
    assert bob.get(url + '?format=html').status_code == 400
    assert change(bob, f'/api/rooms/{room["id"]}/leave').status_code == 200
    assert bob.get(url).status_code == denied


def test_export_limits_return_explicit_errors_instead_of_partial_downloads(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    send(alice, room, 'First')
    send(alice, room, 'Second')
    url = f'/api/rooms/{room["id"]}/export'
    application.config['MAX_EXPORT_MESSAGES'] = 1
    response = alice.get(url)
    assert response.status_code == 413 and 'No partial file' in response.json['message']
    assert 'Content-Disposition' not in response.headers
    application.config['MAX_EXPORT_MESSAGES'] = 10
    application.config['MAX_EXPORT_BYTES'] = 5
    assert alice.get(url).status_code == 413
    application.config['MAX_EXPORT_BYTES'] = 500
    assert alice.get(url).status_code == 413  # Includes serialized metadata overhead.
    application.config['MAX_EXPORT_BYTES'] = 10000
    assert alice.get(url).json['message_count'] == 2


def test_deleted_attachment_exports_only_a_tombstone(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    csrf = alice.get('/api/session').json['csrf_token']
    response = alice.post(f'/api/rooms/{room["id"]}/files', headers={'X-CSRF-Token': csrf},
                           data={'file': (io.BytesIO(b'File body to remove'), 'private-filename.txt')})
    assert response.status_code == 201
    message = response.json['message']
    assert change(alice, f'/api/messages/{message["id"]}', method='DELETE').status_code == 200
    exported = alice.get(f'/api/rooms/{room["id"]}/export').json
    assert len(exported['messages']) == 1 and exported['messages'][0]['deleted']
    assert 'file_info' not in exported['messages'][0]
    assert 'private-filename' not in json.dumps(exported)


def test_bookmark_mutations_keep_csrf_and_auth_boundaries(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    message = send(alice, room, 'CSRF checked')
    assert alice.put(saved_url(message)).status_code == 403
    assert alice.delete(saved_url(message)).status_code == 403
    anonymous = application.test_client()
    assert anonymous.get('/api/saved').status_code == 401
    assert change(anonymous, saved_url(message), method='PUT').status_code == 401
    assert change(anonymous, saved_url(message), method='DELETE').status_code == 401


def test_additive_saved_migration_preserves_existing_accounts_and_history(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    message = send(alice, room, 'Preserved migration history')
    with connect(application.config['DATABASE']) as db:
        db.execute('DROP TABLE saved_messages')
        db.execute('PRAGMA user_version=2')
    for _ in range(2):
        initialize(application.config['DATABASE'], application.config['LEGACY_CHAT_PATH'],
                   application.config['UPLOAD_FOLDER'], application.config['DATA_DIR'])
    assert alice.get(f'/api/messages/{message["id"]}').json['message']['content'] == 'Preserved migration history'
    assert change(alice, saved_url(message), method='PUT').status_code == 200
    with connect(application.config['DATABASE']) as db:
        assert db.execute('PRAGMA user_version').fetchone()[0] == 4
        assert db.execute('SELECT COUNT(*) FROM users').fetchone()[0] == 1


def test_new_read_endpoints_have_bounded_rate_limits(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    application.config['RATE_LIMIT_ENABLED'] = True
    for _ in range(6):
        assert alice.get(f'/api/rooms/{room["id"]}/export').status_code == 200
    limited = alice.get(f'/api/rooms/{room["id"]}/export')
    assert limited.status_code == 429 and int(limited.headers['Retry-After']) > 0


def test_public_pwa_routes_and_exact_icon_allowlist(application, tmp_path):
    static = tmp_path / 'public-static'
    (static / 'icons').mkdir(parents=True)
    (static / 'service-worker.js').write_text('/* public offline assets only */', encoding='utf-8')
    (static / 'offline.html').write_text('<h1>Reconnect to Noise</h1>', encoding='utf-8')
    (static / 'manifest.webmanifest').write_text('{"name":"Noise"}', encoding='utf-8')
    for icon in ('icon-192.png', 'icon-512.png', 'icon.svg'):
        (static / 'icons' / icon).write_bytes(b'public icon')
    (static / 'icons' / 'not-public.txt').write_text('not-allowed', encoding='utf-8')
    application.static_folder = str(static)
    client = application.test_client()
    worker = client.get('/service-worker.js')
    assert worker.status_code == 200 and worker.mimetype == 'application/javascript'
    assert worker.headers['Service-Worker-Allowed'] == '/'
    assert worker.headers['Cache-Control'] == 'no-cache'
    assert client.get('/manifest.webmanifest').mimetype == 'application/manifest+json'
    assert client.get('/offline').get_data(as_text=True) == '<h1>Reconnect to Noise</h1>'
    for icon in ('icon-192.png', 'icon-512.png', 'icon.svg'):
        assert client.get('/static/icons/' + icon).status_code == 200
    assert client.get('/static/icons/not-public.txt').status_code == 404
    assert client.get('/static/offline.html').status_code == 404


def test_file_library_pages_past_200_without_duplicates_or_deleted_files(application):
    alice, bob, eve = (account(application, name) for name in ('Alice', 'Bob', 'Eve'))
    room = create_room(alice)
    assert join(bob, room).status_code == 200
    payload = b'Synthetic paginated file receipt\n'
    expected = []
    # Seed real encrypted blobs and their canonical manifests, rather than
    # making hundreds of unrelated multipart upload requests.
    with connect(application.config['DATABASE']) as db:
        author = db.execute('SELECT id FROM users WHERE username=?', ('Alice',)).fetchone()[0]
        for index in range(205):
            mid, fid = f'library-message-{index}', f'library-file-{index}'
            deleted = utcnow() if index in (7, 84) else None
            stored = application.extensions['noise_files'].write(fid, payload)
            cursor = db.execute('''INSERT INTO messages(id,room_id,author_id,content,type,created_at,deleted_at)
                VALUES(?,?,?,?,?,?,?)''', (mid, room['id'], author, '' if deleted else f'File {index}', 'file', utcnow(), deleted))
            db.execute('INSERT INTO attachments(id,message_id,stored_name,original_name,mime_type,size,sha256) VALUES(?,?,?,?,?,?,?)',
                       (fid, mid, stored, f'note-{index}.txt', 'text/plain', len(payload), hashlib.sha256(payload).hexdigest()))
            if not deleted:
                expected.append((cursor.lastrowid, mid))
    send(alice, room, 'Ordinary messages are not file-library entries')
    url = f'/api/rooms/{room["id"]}/files'
    default = bob.get(url).json
    assert len(default['files']) == 200 and default['has_more']
    assert default['next_cursor'] == default['files'][-1]['seq']
    page = bob.get(url + '?limit=100').json
    found = [item['id'] for item in page['files']]
    csrf = alice.get('/api/session').json['csrf_token']
    late = alice.post(f'/api/rooms/{room["id"]}/files', headers={'X-CSRF-Token': csrf},
                       data={'file': (io.BytesIO(b'A newly uploaded note'), 'late-note.txt')})
    assert late.status_code == 201
    # A later upload does not duplicate/shift entries in already-started pages.
    while page['has_more']:
        response = bob.get(url + '?limit=100&before=' + str(page['next_cursor']))
        assert response.status_code == 200
        page = response.json
        found.extend(item['id'] for item in page['files'])
    assert found == [mid for _, mid in sorted(expected, reverse=True)]
    assert len(found) == len(set(found)) == 203
    assert page['next_cursor'] is None
    assert bob.get(url).json['files'][0]['id'] == late.json['message']['id']
    manifest = bob.get(url + '?limit=1&before=' + str(default['files'][0]['seq'] + 1)).json['files'][0]['file_info']
    assert bob.get(manifest['download_url']).data == payload
    assert eve.get(url).status_code == 404
    assert eve.get(url + '?limit=100&before=' + str(default['next_cursor'])).status_code == 404
    assert change(bob, f'/api/rooms/{room["id"]}/leave').status_code == 200
    assert bob.get(url + '?limit=100&before=' + str(default['next_cursor'])).status_code == 404


def test_file_library_page_validation_and_membership(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    url = f'/api/rooms/{room["id"]}/files'
    assert application.test_client().get(url).status_code == 401
    assert alice.get(url).json == {'success': True, 'files': [], 'has_more': False, 'next_cursor': None}
    for query in ('limit=0', 'limit=201', 'limit=x', 'before=0', 'before=-1', 'before=x', 'before=9223372036854775808'):
        assert alice.get(url + '?' + query).status_code == 400
    assert alice.get(url + '?limit=200&before=9223372036854775807').status_code == 200
