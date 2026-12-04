import concurrent.futures
import os
import socket
import stat
import struct
import threading
import time

import pytest

from web_ui.diagnostics import handshake_pair
from web_ui.transport import (MAX_CONTENT_BYTES, MAX_FRAME_BYTES, NoiseChannel, TransportError,
                              TransportManager, receive_frame, send_frame)


@pytest.fixture
def manager(tmp_path):
    instance = TransportManager(tmp_path)
    yield instance
    instance.close()


def test_network_delivery_requires_verified_acknowledgment(manager):
    status = manager.connect(11, "a display name")
    assert status["connected"] and status["server_identity_pinned"]
    metadata = manager.send(11, "A real Unicode payload \u2713 \U0001f44d")
    assert metadata["verified"] is True
    assert metadata["encrypted_size"] == metadata["original_size"] + 16
    assert metadata["round_trip_ms"] > 0
    assert metadata["nonce"] == 0
    assert len(metadata["key_id"]) == 16
    assert metadata["encrypted_hex"] == metadata["full_encrypted_hex"][:128]
    assert "server-readable" in metadata["scope"]
    assert manager.send(11, "second")["nonce"] == 1


def test_wrong_responder_pin_is_rejected(manager):
    sock = socket.create_connection(("127.0.0.1", manager.port), timeout=1)
    try:
        channel = NoiseChannel(expected_peer=os.urandom(32))
        with pytest.raises(TransportError, match="identity verification failed"):
            channel.handshake(sock, timeout=1)
        assert channel.failed and not channel.complete
    finally:
        sock.close()


def test_no_unpinned_initiator_is_allowed(manager):
    sock = socket.create_connection(("127.0.0.1", manager.port), timeout=1)
    try:
        with pytest.raises(TransportError, match="pinned relay identity"):
            NoiseChannel().handshake(sock, timeout=1)
    finally:
        sock.close()


def test_ciphertext_replay_invalidates_channel():
    sender, receiver = handshake_pair()
    packet = sender.encrypt(b"exactly once")
    assert receiver.decrypt(packet) == b"exactly once"
    with pytest.raises(Exception):
        receiver.decrypt(packet)
    assert receiver.failed
    with pytest.raises(TransportError):
        receiver.decrypt(sender.encrypt(b"cannot revive"))


def test_network_replay_closes_relay_connection(manager):
    manager.connect(1, "Alice")
    original = manager.send(1, "accepted once")
    peer = manager.clients[1]
    send_frame(peer.socket, bytes.fromhex(original["full_encrypted_hex"]))
    with pytest.raises((ConnectionError, OSError)):
        receive_frame(peer.socket, timeout=1)
    with pytest.raises(TransportError, match="not acknowledged"):
        manager.send(1, "must not claim delivered")
    assert not manager.status(1)["connected"]


def test_modified_ciphertext_is_rejected():
    sender, receiver = handshake_pair()
    packet = bytearray(sender.encrypt(b"unchanged content"))
    packet[0] ^= 1
    with pytest.raises(Exception):
        receiver.decrypt(bytes(packet))
    assert receiver.failed


def test_fresh_sessions_cannot_decrypt_each_other():
    sender, intended = handshake_pair()
    _, unrelated = handshake_pair()
    packet = sender.encrypt(b"only the intended channel")
    assert intended.decrypt(packet) == b"only the intended channel"
    assert sender.transcript_id != unrelated.transcript_id
    with pytest.raises(Exception):
        unrelated.decrypt(packet)


def test_fragmented_tcp_header_and_payload_are_reassembled():
    left, right = socket.socketpair()
    parts = [b"\x00", b"\x00\x00", b"\x09", b"fra", b"g", b"mente", b"d"]
    # Header length is ten for the payload "fragmented".
    parts[2] = b"\x0a"
    def fragmented_writer():
        for part in parts:
            left.sendall(part)
            time.sleep(0.002)
    thread = threading.Thread(target=fragmented_writer)
    thread.start()
    try:
        assert receive_frame(right, timeout=1) == b"fragmented"
    finally:
        thread.join(timeout=1)
        left.close()
        right.close()


@pytest.mark.parametrize("length", [0, MAX_FRAME_BYTES + 1, 2 ** 32 - 1])
def test_frame_length_is_rejected_before_payload_allocation(length):
    left, right = socket.socketpair()
    try:
        left.sendall(struct.pack("!I", length))
        with pytest.raises(TransportError, match="frame length"):
            receive_frame(right, timeout=0.1)
    finally:
        left.close()
        right.close()


def test_partial_frames_have_a_total_deadline():
    left, right = socket.socketpair()
    try:
        left.sendall(b"\x00\x00\x00\x05a")
        before = time.monotonic()
        with pytest.raises((TimeoutError, socket.timeout)):
            receive_frame(right, timeout=0.05)
        assert time.monotonic() - before < 0.3
    finally:
        left.close()
        right.close()


def test_midframe_disconnect_is_not_a_partial_success():
    left, right = socket.socketpair()
    left.sendall(b"\x00\x00\x00\x05ab")
    left.close()
    try:
        with pytest.raises(ConnectionError):
            receive_frame(right, timeout=0.2)
    finally:
        right.close()


def test_concurrent_sends_preserve_cipher_order(manager):
    manager.connect(7, "shared account")
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        results = list(executor.map(lambda number: manager.send(7, f"message {number}"), range(32)))
    assert all(result["verified"] for result in results)
    assert sorted(result["nonce"] for result in results) == list(range(32))
    assert len({result["full_encrypted_hex"] for result in results}) == 32


def test_multiple_clients_have_independent_channels(manager):
    for account in range(1, 5):
        manager.connect(account, "The same display name")
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        results = list(executor.map(lambda account: manager.send(account, f"account {account}"), range(1, 5)))
    assert len({item["key_id"] for item in results}) == 4
    assert all(item["nonce"] == 0 for item in results)


def test_identity_survives_restart_and_file_permissions_are_private(tmp_path):
    first = TransportManager(tmp_path)
    fingerprint = first.server_fingerprint
    first.close()
    second = TransportManager(tmp_path)
    try:
        assert second.server_fingerprint == fingerprint
        assert stat.S_IMODE((tmp_path / "transport-server.key").stat().st_mode) == 0o600
        assert len((tmp_path / "transport-server.key").read_bytes()) == 32
    finally:
        second.close()


def test_failed_transport_never_claims_sent(manager):
    manager.connect(1, "Alice")
    manager.relay.stop()
    with pytest.raises(TransportError, match="not acknowledged"):
        manager.send(1, "cannot be stored as sent")
    assert not manager.status(1)["connected"]
    manager.close()
    with pytest.raises(TransportError):
        manager.connect(1, "Alice")


def test_disconnect_is_idempotent_and_reconnect_is_fresh(manager):
    manager.connect(1, "Alice")
    old = manager.status(1)["key_id"]
    manager.disconnect(1)
    manager.disconnect(1)
    assert not manager.status(1)["connected"]
    with pytest.raises(TransportError, match="Connect before"):
        manager.send(1, "not sent")
    manager.connect(1, "Alice")
    assert manager.status(1)["key_id"] != old
    assert manager.send(1, "new session")["nonce"] == 0


def test_idle_peer_close_is_detected_and_reconnects_before_delivery(manager):
    manager.connect(1, "Alice")
    old_id = manager.status(1)["key_id"]
    with manager.relay._lock:
        peer = next(iter(manager.relay._sockets))
    peer.shutdown(socket.SHUT_RDWR)
    peer.close()
    deadline = time.monotonic() + 1
    while manager.status(1)["connected"] and time.monotonic() < deadline:
        time.sleep(0.005)
    assert not manager.status(1)["connected"]
    assert manager.connect(1, "Alice")["connected"]
    assert manager.status(1)["key_id"] != old_id
    assert manager.send(1, "first message after an idle disconnect")["verified"]


def test_new_connections_retire_expired_accounts_cipher_states(manager):
    manager.connect(1, "previous account")
    with manager.relay._lock:
        peer = next(iter(manager.relay._sockets))
    peer.shutdown(socket.SHUT_RDWR)
    peer.close()
    deadline = time.monotonic() + 1
    while manager.clients[1].healthy() and time.monotonic() < deadline:
        time.sleep(0.005)
    manager.connect(2, "new account")
    assert 1 not in manager.clients
    assert manager.send(2, "a fresh account can deliver")["verified"]


def test_oversized_or_encoded_payload_does_not_destroy_good_connection(manager):
    manager.connect(1, "Alice")
    with pytest.raises(TransportError):
        manager.send(1, "x" * (MAX_CONTENT_BYTES + 1))
    with pytest.raises(TransportError):
        manager.send(1, "\x00" * MAX_CONTENT_BYTES)
    assert manager.send(1, "still usable")["verified"]


def test_relay_cannot_be_exposed_on_public_interface(tmp_path):
    with pytest.raises(TransportError, match="loopback"):
        TransportManager(tmp_path, host="0.0.0.0")
