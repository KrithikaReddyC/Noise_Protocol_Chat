"""Broker authorization, bilateral approval, expiry and cancellation invariants."""
import pytest
from flask import Flask, g, request, session
from functools import wraps
from web_ui.pairing import register_pairing


class Failure(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


@pytest.fixture
def broker():
    app = Flask(__name__)
    app.secret_key = 'pairing-test-secret'
    now = [100.0]
    calls = []

    @app.before_request
    def auth():
        g.user = {'id': session['account']} if 'account' in session else None
        if request.method != 'GET' and request.headers.get('X-CSRF-Token') != session.get('csrf', 'missing'):
            raise Failure('CSRF', 403)

    @app.errorhandler(Failure)
    def failed(error):
        return {'success': False, 'message': error.message}, error.status

    def require_user(fn):
        @wraps(fn)
        def wrapped(*args, **kwargs):
            if not g.user:
                raise Failure('Login required', 401)
            return fn(*args, **kwargs)
        return wrapped

    register_pairing(app, require_user=require_user, rate_limit=lambda *args: calls.append(args),
                     json_body=lambda: request.get_json(),
                     success=lambda status=200, **kw: ({'success': True, **kw}, status),
                     error=Failure, clock=lambda: now[0])

    def client(account=1, sid='source'):
        result = app.test_client()
        with result.session_transaction() as value:
            value.update(account=account, sid=sid, csrf='test-csrf')
        return result
    return client, now, calls


def mutate(client, url, body=None, method='POST'):
    return client.open(url, method=method, json=body or {}, headers={'X-CSRF-Token': 'test-csrf'})


def start(client):
    response = mutate(client, '/api/pairing', {'public_key': 'B' * 87})
    assert response.status_code == 201
    return '/api/pairing/' + response.json['pairing_id']


def test_same_account_distinct_sessions_and_single_target(broker):
    client, _, _ = broker
    source, target, stranger = client(), client(sid='target'), client(account=2, sid='stranger')
    path = start(source)
    assert mutate(stranger, path + '/join', {'public_key': 'C' * 87}).status_code == 404
    assert mutate(source, path + '/join', {'public_key': 'C' * 87}).status_code == 409
    assert mutate(target, path + '/join', {'public_key': 'C' * 87}).status_code == 200
    assert mutate(client(sid='third'), path + '/join', {'public_key': 'D' * 87}).status_code == 409
    assert client(sid='third').get(path).status_code == 403


def test_payload_never_released_until_both_approve_then_only_target(broker):
    client, _, calls = broker
    source, target = client(), client(sid='target')
    path = start(source)
    mutate(target, path + '/join', {'public_key': 'C' * 87})
    opaque = {'iv': 'A' * 16, 'ct': 'opaque_encrypted_bytes'}
    assert mutate(source, path + '/payload', opaque).status_code == 409
    mutate(source, path + '/approve')
    assert mutate(source, path + '/payload', opaque).status_code == 409
    mutate(target, path + '/approve')
    assert mutate(target, path + '/payload', opaque).status_code == 409
    assert mutate(source, path + '/payload', opaque).status_code == 200
    assert mutate(source, path + '/payload', opaque).status_code == 409
    assert 'payload' not in source.get(path).json
    assert target.get(path).json['payload'] == opaque
    assert mutate(source, path + '/complete').status_code == 409
    assert mutate(target, path + '/complete').status_code == 200
    assert 'payload' not in target.get(path).json
    assert source.get(path).json['completed'] is True
    assert mutate(source, path + '/payload', opaque).status_code == 409
    assert mutate(target, path + '/complete').status_code == 409
    assert mutate(target, path, method='DELETE').status_code == 200
    assert source.get(path).status_code == 404
    assert any(call[0] == 'pairing_payload' for call in calls)


def test_expiry_cancel_csrf_and_strict_bounded_input(broker):
    client, now, _ = broker
    source = client()
    assert source.post('/api/pairing', json={'public_key': 'B' * 87}).status_code == 403
    for body in ({}, {'public_key': 'short'}, {'public_key': 'B' * 87, 'secret': 'not-accepted'}):
        assert mutate(source, '/api/pairing', body).status_code == 400
    path = start(source)
    now[0] += 301
    assert source.get(path).status_code == 404
    assert mutate(source, path + '/approve').status_code == 404
    path = start(source)
    assert mutate(source, path, method='DELETE').status_code == 200
    assert source.get(path).status_code == 404
