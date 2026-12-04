"""Ephemeral same-account ciphertext broker; no room keys or identity claims."""
import hashlib
import re
import secrets
import threading
import time

from flask import g, session


def register_pairing(app, *, require_user, rate_limit, json_body, success, error, clock=time.monotonic):
    records = {}
    lock = threading.Lock()
    ttl = 300

    def device():
        return hashlib.sha256(session['sid'].encode()).hexdigest()

    def bounded(value, maximum, pattern=r'[A-Za-z0-9_-]+'):
        return isinstance(value, str) and 1 <= len(value) <= maximum and re.fullmatch(pattern, value)

    def public_key(value):
        return bounded(value, 87) and len(value) == 87

    def find(token):
        record = records.get(token)
        if not record or record['expires'] <= clock() or record['account'] != g.user['id']:
            raise error('This device transfer is unavailable or expired.', 404)
        return record

    def role(record):
        current = device()
        if current == record['source']:
            return 'source'
        if current == record.get('target'):
            return 'target'
        raise error('This device has not joined this transfer.', 403)

    @app.post('/api/pairing')
    @require_user
    def pairing_create():
        rate_limit('pairing_create', 5, 300)
        body = json_body()
        if set(body) != {'public_key'} or not public_key(body['public_key']):
            raise error('Supply an ephemeral P-256 public key.')
        with lock:
            for token in list(records):
                if records[token]['expires'] <= clock():
                    del records[token]
            if len(records) >= 1000:
                raise error('Device transfer is busy. Try again later.', 503)
            token = secrets.token_urlsafe(32)
            records[token] = dict(account=g.user['id'], source=device(), source_key=body['public_key'],
                                  expires=clock() + ttl, approved=set())
        return success(201, pairing_id=token, expires_in=ttl)

    @app.post('/api/pairing/<token>/join')
    @require_user
    def pairing_join(token):
        rate_limit('pairing_join', 10, 300)
        body = json_body()
        if set(body) != {'public_key'} or not public_key(body['public_key']):
            raise error('Supply an ephemeral P-256 public key.')
        with lock:
            record = find(token)
            if record['source'] == device() or record.get('target'):
                raise error('Use a different signed-in device and a fresh transfer.', 409)
            record.update(target=device(), target_key=body['public_key'])
        return success()

    @app.get('/api/pairing/<token>')
    @require_user
    def pairing_read(token):
        rate_limit('pairing_poll', 180)
        with lock:
            record = find(token)
            side = role(record)
            result = dict(role=side, source_key=record['source_key'], target_key=record.get('target_key'),
                          source_approved='source' in record['approved'],
                          target_approved='target' in record['approved'], completed=record.get('completed', False), expires_in=max(0, int(record['expires'] - clock())))
            if side == 'target' and len(record['approved']) == 2 and record.get('payload'):
                result['payload'] = record['payload']
        return success(**result)

    @app.post('/api/pairing/<token>/approve')
    @require_user
    def pairing_approve(token):
        rate_limit('pairing_approve', 15, 300)
        with lock:
            record = find(token)
            side = role(record)
            if not record.get('target'):
                raise error('Wait for the receiving device.', 409)
            record['approved'].add(side)
        return success()

    @app.post('/api/pairing/<token>/payload')
    @require_user
    def pairing_payload(token):
        rate_limit('pairing_payload', 5, 300)
        body = json_body()
        if (set(body) != {'iv', 'ct'} or not bounded(body.get('iv'), 16) or len(body['iv']) != 16
                or not bounded(body.get('ct'), 180000)):
            raise error('The encrypted transfer package is invalid.')
        with lock:
            record = find(token)
            if role(record) != 'source' or len(record['approved']) != 2 or record.get('payload') or record.get('completed'):
                raise error('Both devices must approve this single-use transfer.', 409)
            record['payload'] = body
        return success()

    @app.post('/api/pairing/<token>/complete')
    @require_user
    def pairing_complete(token):
        rate_limit('pairing_complete', 10, 300)
        with lock:
            record = find(token)
            if role(record) != 'target' or not record.get('payload'):
                raise error('This transfer cannot be completed.', 409)
            record.pop('payload')
            record['completed'] = True
        return success()

    @app.delete('/api/pairing/<token>')
    @require_user
    def pairing_cancel(token):
        rate_limit('pairing_cancel', 30)
        with lock:
            record = find(token)
            role(record)
            del records[token]
        return success()
