"""Persisted board CAS, opaque staging integrity, ACL and measured receipts."""
import concurrent.futures
import copy
import hashlib
import threading
import uuid

from test_e2ee import application, account, change, create_room, envelope, send
from web_ui.storage import connect
from web_ui.app import create_app


def board_url(room):
    return f'/api/rooms/{room["id"]}/decisions'


def decision_body(client, room, revision=1, item_id=None, source=None):
    item_id = item_id or str(uuid.uuid4())
    value = envelope(client, room, item_id, kind='decision', parent_id=source)
    value['context']['board_revision'] = revision
    return {'id': item_id, 'e2ee': value, 'source_message_id': source}


def init_upload(client, room, payload=b'opaque ciphertext with authentication tag', **overrides):
    cid = str(uuid.uuid4())
    data = {'client_id': cid, 'e2ee': envelope(client, room, cid, kind='file'),
            'total_bytes': len(payload), 'sha256': hashlib.sha256(payload).hexdigest(), **overrides}
    response = change(client, f'/api/rooms/{room["id"]}/uploads', data)
    assert response.status_code == 201, response.json
    return response.json['upload'], data


def chunk(client, upload, data, part=0, digest=None):
    token = client.get('/api/session').json['csrf_token']
    return client.put(f'/api/uploads/{upload["id"]}/chunks/{part}', data=data,
                      headers={'X-CSRF-Token': token, 'X-Chunk-SHA256': digest or hashlib.sha256(data).hexdigest()}, content_type='application/octet-stream')


def test_decision_ciphertext_context_cas_acl_and_source(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    source = send(alice, room)
    data = decision_body(alice, room, source=source['id'])
    url = board_url(room)
    assert alice.post(url, json=data).status_code == 403
    assert change(bob, url, data).status_code == 404
    invalid = copy.deepcopy(data)
    invalid['content'] = 'leaked title'
    assert change(alice, url, invalid).status_code == 400
    invalid = copy.deepcopy(data)
    invalid['e2ee']['context']['board_revision'] = True
    assert change(alice, url, invalid).status_code == 400
    response = change(alice, url, data)
    assert response.status_code == 201, response.json
    item = response.json['decision']
    assert item['content'] == '' and item['revision'] == 1
    assert change(alice, url, data).json['duplicate']
    edit = decision_body(alice, room, 2, item['id'], source['id'])
    edit['revision'] = 1
    assert change(alice, url + '/' + item['id'], edit, 'PUT').json['decision']['revision'] == 2
    assert change(alice, url + '/' + item['id'], edit, 'PUT').status_code == 409
    assert change(alice, url + '/' + item['id'], {'revision': 1}, 'DELETE').status_code == 409
    assert change(alice, url + '/' + item['id'], {'revision': 2}, 'DELETE').status_code == 200


def test_public_board_member_edit_author_delete_and_concurrent_cas(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = change(alice, '/api/rooms', {'name': 'Board', 'visibility': 'public'}).json['room']
    assert change(bob, f'/api/rooms/{room["id"]}/join', {}).status_code == 200
    url = board_url(room)
    item_id = str(uuid.uuid4())
    assert change(alice, url, {'id': item_id, 'content': '{"title":"Plan"}'}).status_code == 201
    assert change(bob, url + '/' + item_id, {'revision': 1}, 'DELETE').status_code == 403
    # Independent authenticated connections contend for the same revision.
    def edit(client):
        return change(client, url + '/' + item_id, {'revision': 1, 'content': 'Updated'}, 'PATCH').status_code
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(edit, [alice, bob]))
    assert sorted(statuses) == [200, 409]
    connection = connect(application.config['DATABASE'])
    assert connection.execute('SELECT revision FROM decisions WHERE id=?', (item_id,)).fetchone()[0] == 2
    connection.close()


def test_resumable_ciphertext_checksums_resume_owner_and_canonical_complete(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    payload = b'c' * (262144 + 37)
    upload, data = init_upload(alice, room, payload)
    url = f'/api/uploads/{upload["id"]}'
    assert alice.put(url + '/chunks/0', data=payload[:262144]).status_code == 403
    assert alice.post(url + '/complete', json={}).status_code == 403
    assert bob.get(url).status_code == 404
    assert change(bob, url, {}, 'DELETE').status_code == 404
    assert change(alice, url + '/complete', {}).status_code == 409
    assert chunk(alice, upload, payload[:262144], digest='0' * 64).status_code == 400
    assert chunk(alice, upload, payload[:262144]).status_code == 200
    assert chunk(alice, upload, payload[:262144]).status_code == 200
    assert chunk(alice, upload, b'x' * 262144).status_code == 409
    assert chunk(alice, upload, b'x', part=2).status_code == 409
    assert alice.get(url).json['upload']['received'] == [0]
    assert change(alice, f'/api/rooms/{room["id"]}/uploads', data).json['duplicate']
    assert chunk(alice, upload, payload[262144:], part=1).status_code == 200
    result = change(alice, url + '/complete', {})
    assert result.status_code == 201, result.json
    message = result.json['message']
    again = change(alice, url + '/complete', {})
    assert again.status_code == 200 and again.json['message']['id'] == message['id']
    assert alice.get('/api/files/' + message['file_info']['id']).data == payload
    connection = connect(application.config['DATABASE'])
    assert connection.execute('SELECT COUNT(*) FROM messages WHERE client_id=?', (data['client_id'],)).fetchone()[0] == 1
    assert connection.execute('SELECT COUNT(*) FROM upload_chunks').fetchone()[0] == 0
    connection.close()


def test_resumable_expiry_cancel_bounds_quota_and_final_hash(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    payload = b'x' * 100
    upload, _ = init_upload(alice, room, payload, sha256='0' * 64)
    assert chunk(alice, upload, payload).status_code == 200
    url = f'/api/uploads/{upload["id"]}'
    assert change(alice, url + '/complete', {}).status_code == 409
    assert change(alice, url, {}, 'DELETE').status_code == 200
    assert alice.get(url).status_code == 410
    upload, _ = init_upload(alice, room, payload)
    connection = connect(application.config['DATABASE'])
    connection.execute("UPDATE resumable_uploads SET expires_at='2000-01-01T00:00:00.000+00:00' WHERE id=?", (upload['id'],))
    connection.commit()
    connection.close()
    assert alice.get(f'/api/uploads/{upload["id"]}').status_code == 410
    cid = str(uuid.uuid4())
    too_big = {'client_id': cid, 'e2ee': envelope(alice, room, cid, kind='file'), 'total_bytes': 20 * 1024 * 1024 + 17, 'sha256': '0' * 64}
    assert change(alice, f'/api/rooms/{room["id"]}/uploads', too_big).status_code == 413
    application.config['MAX_STORAGE_BYTES'] = 99
    cid = str(uuid.uuid4())
    too_big.update(client_id=cid, e2ee=envelope(alice, room, cid, kind='file'), total_bytes=100)
    assert change(alice, f'/api/rooms/{room["id"]}/uploads', too_big).status_code == 413


def test_journey_measured_events_and_opaque_receipts(application):
    alice, bob = account(application, 'Alice'), account(application, 'Bob')
    room = create_room(alice)
    message = send(alice, room)
    url = '/api/messages/' + message['id'] + '/journey'
    response = alice.get(url)
    assert [event['stage'] for event in response.json['events']] == ['server_received', 'noise_acknowledged', 'database_committed']
    original_events = response.json['events']
    edited = envelope(alice, room, message['client_id'])
    assert change(alice, '/api/messages/' + message['id'], {'e2ee': edited}, 'PATCH').status_code == 200
    assert alice.get(url).json['events'] == original_events
    assert bob.get(url).status_code == 404
    assert change(alice, url + '/decrypted', {'device_id': 'opaque-device-1'}).status_code == 200
    assert change(alice, url + '/decrypted', {'device_id': 'opaque-device-1'}).status_code == 200
    assert change(alice, url + '/decrypted', {'device_id': 'opaque', 'plaintext': 'secret'}).status_code == 400
    events = alice.get(url).json['events']
    assert len(events) == 4 and events[-1]['self_reported'] is True
    assert 'secret' not in str(events)
    assert change(alice, '/api/messages/' + message['id'], {}, 'DELETE').status_code == 200
    assert alice.get(url).status_code == 404


def shared_client(application, original):
    other_app = create_app(dict(application.config))
    other = other_app.test_client()
    other.set_cookie(application.config['SESSION_COOKIE_NAME'], original.get_cookie(application.config['SESSION_COOKIE_NAME']).value)
    return other


def test_two_app_instances_finalize_one_canonical_message(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    payload = b'opaque' * 20
    upload, data = init_upload(alice, room, payload)
    assert chunk(alice, upload, payload).status_code == 200
    other = shared_client(application, alice)
    manager = application.extensions['noise_transport']
    original = manager.send
    barrier = threading.Barrier(2)
    def synchronized_send(user_id, content):
        barrier.wait(timeout=5)
        return original(user_id, content)
    manager.send = synchronized_send
    url = f'/api/uploads/{upload["id"]}/complete'
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda client: change(client, url, {}), [alice, other]))
    assert sorted(result.status_code for result in results) == [200, 201]
    assert len({result.json['message']['id'] for result in results}) == 1
    connection = connect(application.config['DATABASE'])
    assert connection.execute('SELECT COUNT(*) FROM messages WHERE client_id=?', (data['client_id'],)).fetchone()[0] == 1
    assert connection.execute('SELECT COUNT(*) FROM upload_chunks').fetchone()[0] == 0
    assert connection.execute('SELECT status FROM resumable_uploads WHERE id=?', (upload['id'],)).fetchone()[0] == 'complete'
    connection.close()


def test_cancel_other_instance_during_noise_ack_prevents_file_commit(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    payload = b'opaque' * 20
    upload, data = init_upload(alice, room, payload)
    assert chunk(alice, upload, payload).status_code == 200
    other = shared_client(application, alice)
    manager = application.extensions['noise_transport']
    original = manager.send
    url = f'/api/uploads/{upload["id"]}'
    def cancel_during_ack(user_id, content):
        assert change(other, url, {}, 'DELETE').status_code == 200
        return original(user_id, content)
    manager.send = cancel_during_ack
    assert change(alice, url + '/complete', {}).status_code == 410
    connection = connect(application.config['DATABASE'])
    assert connection.execute('SELECT COUNT(*) FROM messages WHERE client_id=?', (data['client_id'],)).fetchone()[0] == 0
    assert connection.execute('SELECT COUNT(*) FROM upload_chunks').fetchone()[0] == 0
    connection.close()


def test_revoked_member_cannot_inspect_mutate_or_finalize_owned_upload(application):
    alice = account(application, 'Alice')
    room = create_room(alice)
    payload = b'opaque' * 20
    upload, _ = init_upload(alice, room, payload)
    assert chunk(alice, upload, payload).status_code == 200
    connection = connect(application.config['DATABASE'])
    user_id = alice.get('/api/session').json['user']['id']
    connection.execute('DELETE FROM memberships WHERE room_id=? AND user_id=?', (room['id'], user_id))
    connection.commit()
    connection.close()
    url = f'/api/uploads/{upload["id"]}'
    assert alice.get(url).status_code == 404
    assert chunk(alice, upload, payload).status_code == 404
    assert change(alice, url + '/complete', {}).status_code == 404
    assert change(alice, url, {}, 'DELETE').status_code == 404
