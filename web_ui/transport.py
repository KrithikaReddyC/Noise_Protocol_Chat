"""Bounded, pinned Noise XX transport for the server-readable chat application.

The browser and Flask exchange HTTP(S).  This module protects the separate
loopback TCP hop from the Python application to its relay.  The relay and Flask
are trusted endpoints; this is deliberately not described as browser E2EE.

Noise handshake, key derivation and AEAD nonces come from the bundled, vector-
tested ``noise`` library.  This module only supplies framing and acknowledgments.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import select
import socket
import struct
import threading
import time
from typing import Hashable
import uuid

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from noise.connection import Keypair, NoiseConnection


PROTOCOL = "Noise_XX_25519_ChaChaPoly_SHA256"
MAX_FRAME_BYTES = 65_535
MAX_CONTENT_BYTES = 32_000
HANDSHAKE_TIMEOUT = 4.0
REQUEST_TIMEOUT = 4.0


class TransportError(RuntimeError):
    """A safe application-facing transport error. No key or payload is included."""


def public_key(private_key: bytes) -> bytes:
    return X25519PrivateKey.from_private_bytes(private_key).public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )


def _load_private_key(path: Path) -> bytes:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_symlink():
        raise TransportError("The transport identity file must not be a symbolic link")
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        key = path.read_bytes()
    else:
        key = os.urandom(32)
        with os.fdopen(fd, "wb") as handle:
            handle.write(key)
    if len(key) != 32:
        raise TransportError("The transport identity file is invalid")
    # Existing keys may have been copied with permissive modes.
    path.chmod(0o600)
    return key


def recv_exact(sock: socket.socket, size: int, *, deadline: float | None = None) -> bytes:
    """Read all requested bytes, including when TCP splits a header or payload."""
    if size < 0 or size > MAX_FRAME_BYTES:
        raise TransportError("Invalid transport frame length")
    original_timeout = sock.gettimeout()
    data = bytearray()
    try:
        while len(data) < size:
            if deadline is not None:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError("Transport frame timed out")
                sock.settimeout(remaining)
            chunk = sock.recv(size - len(data))
            if not chunk:
                raise ConnectionError("Transport peer disconnected")
            data.extend(chunk)
        return bytes(data)
    finally:
        # shutdown/close can race with a read during application teardown.
        try:
            sock.settimeout(original_timeout)
        except OSError:
            pass


def receive_frame(sock: socket.socket, *, timeout: float | None = REQUEST_TIMEOUT) -> bytes:
    deadline = None if timeout is None else time.monotonic() + timeout
    length = struct.unpack("!I", recv_exact(sock, 4, deadline=deadline))[0]
    if not 0 < length <= MAX_FRAME_BYTES:
        raise TransportError("Invalid transport frame length")
    return recv_exact(sock, length, deadline=deadline)


def send_frame(sock: socket.socket, data: bytes | bytearray) -> None:
    if not 0 < len(data) <= MAX_FRAME_BYTES:
        raise TransportError("Invalid transport frame length")
    sock.sendall(struct.pack("!I", len(data)) + data)


class NoiseChannel:
    """A single ordered Noise channel, never reused after authentication fails."""

    def __init__(self, *, responder: bool = False, static_private: bytes | None = None,
                 expected_peer: bytes | None = None):
        self.responder = responder
        self.expected_peer = expected_peer
        self.connection = NoiseConnection.from_name(PROTOCOL.encode("ascii"))
        self.connection.set_keypair_from_private_bytes(Keypair.STATIC, static_private or os.urandom(32))
        if responder:
            self.connection.set_as_responder()
        else:
            self.connection.set_as_initiator()
        self.complete = False
        self.failed = False
        self.send_sequence = 0
        self.receive_sequence = 0

    def handshake(self, sock: socket.socket, *, timeout: float = HANDSHAKE_TIMEOUT) -> None:
        deadline = time.monotonic() + timeout

        def receive():
            return receive_frame(sock, timeout=max(0.001, deadline - time.monotonic()))

        try:
            self.connection.start_handshake()
            if self.responder:
                self.connection.read_message(receive())
                send_frame(sock, self.connection.write_message())
                self.connection.read_message(receive())
            else:
                send_frame(sock, self.connection.write_message())
                self.connection.read_message(receive())
                # In XX, the responder static key is known after message two,
                # before finalization deletes the temporary HandshakeState.
                peer = self.connection.noise_protocol.handshake_state.rs.public_bytes
                if self.expected_peer is None:
                    raise TransportError("A pinned relay identity is required")
                if not hmac.compare_digest(peer, self.expected_peer):
                    raise TransportError("Relay identity verification failed")
                send_frame(sock, self.connection.write_message())
            self.complete = bool(self.connection.handshake_finished)
            if not self.complete:
                raise TransportError("Noise handshake did not complete")
        except Exception:
            self.failed = True
            raise

    @property
    def transcript_id(self) -> str:
        if not self.complete:
            return ""
        return hashlib.sha256(self.connection.get_handshake_hash()).hexdigest()[:16]

    def encrypt(self, plaintext: bytes) -> bytes:
        if self.failed or not self.complete:
            raise TransportError("Noise channel is not available")
        if not isinstance(plaintext, bytes) or len(plaintext) > MAX_FRAME_BYTES - 16:
            raise TransportError("Transport payload is too large")
        try:
            ciphertext = self.connection.encrypt(plaintext)
            self.send_sequence += 1
            return ciphertext
        except Exception:
            self.failed = True
            raise

    def decrypt(self, ciphertext: bytes) -> bytes:
        if self.failed or not self.complete:
            raise TransportError("Noise channel is not available")
        try:
            plaintext = self.connection.decrypt(ciphertext)
            self.receive_sequence += 1
            return plaintext
        except Exception:
            # Authentication/replay failures invalidate the connection. A
            # subsequent valid packet cannot silently revive a failed channel.
            self.failed = True
            raise


class NoiseRelay:
    """Authenticated echo acknowledgments on loopback, with bounded workers."""

    def __init__(self, *, static_private: bytes, host: str = "127.0.0.1", port: int = 0,
                 max_connections: int = 64):
        if host not in ("127.0.0.1", "::1"):
            raise TransportError("The internal Noise relay must use loopback")
        self.host, self.port = host, port
        self.static_private = static_private
        self.public_key = public_key(static_private)
        self.stopped = threading.Event()
        self._slots = threading.BoundedSemaphore(max_connections)
        self._sockets: set[socket.socket] = set()
        self._lock = threading.Lock()
        self.listener: socket.socket | None = None

    def start(self) -> None:
        if self.listener is not None:
            return
        family = socket.AF_INET6 if self.host == "::1" else socket.AF_INET
        listener = socket.socket(family)
        try:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind((self.host, self.port))
            listener.listen(32)
            listener.settimeout(0.25)
        except Exception:
            listener.close()
            raise
        self.listener = listener
        self.port = listener.getsockname()[1]
        self.stopped.clear()
        self.thread = threading.Thread(target=self._accept, daemon=True, name="noise-relay-accept")
        self.thread.start()

    def _accept(self) -> None:
        listener = self.listener
        while not self.stopped.is_set():
            try:
                sock, _ = listener.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            if not self._slots.acquire(blocking=False):
                sock.close()
                continue
            with self._lock:
                self._sockets.add(sock)
            threading.Thread(target=self._handle, args=(sock,), daemon=True,
                             name="noise-relay-peer").start()

    def _handle(self, sock: socket.socket) -> None:
        try:
            sock.settimeout(REQUEST_TIMEOUT)
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            channel = NoiseChannel(responder=True, static_private=self.static_private)
            channel.handshake(sock)
            while not self.stopped.is_set():
                # An idle application connection uses a bounded timeout. If it
                # expires the manager reopens on its next explicit connect.
                request = json.loads(channel.decrypt(receive_frame(sock, timeout=300)))
                if not isinstance(request, dict) or request.get("type") != "deliver":
                    raise TransportError("Invalid transport request")
                content = request.get("content")
                request_id = request.get("request_id")
                if not isinstance(content, str) or len(content.encode("utf-8")) > MAX_CONTENT_BYTES:
                    raise TransportError("Invalid transport message")
                if not isinstance(request_id, str) or not re.fullmatch(r"[a-f0-9]{32}", request_id):
                    raise TransportError("Invalid transport acknowledgment identifier")
                raw = content.encode("utf-8")
                acknowledgment = json.dumps({
                    "ok": True, "request_id": request_id,
                    "sha256": hashlib.sha256(raw).hexdigest(), "received_bytes": len(raw),
                }, separators=(",", ":")).encode("utf-8")
                send_frame(sock, channel.encrypt(acknowledgment))
        except Exception:
            # Payload, derived keys, and private identities never go to logs.
            # Authentication failure and disconnect both close this channel.
            pass
        finally:
            with self._lock:
                self._sockets.discard(sock)
            try:
                sock.close()
            finally:
                self._slots.release()

    def stop(self) -> None:
        self.stopped.set()
        listener, self.listener = self.listener, None
        if listener:
            listener.close()
        with self._lock:
            sockets = list(self._sockets)
        for sock in sockets:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            sock.close()
        thread = getattr(self, "thread", None)
        if thread and thread is not threading.current_thread():
            thread.join(timeout=1)


class _Client:
    def __init__(self, host: str, port: int, expected_peer: bytes):
        self.lock = threading.Lock()
        self.socket = socket.create_connection((host, port), timeout=HANDSHAKE_TIMEOUT)
        try:
            self.socket.settimeout(REQUEST_TIMEOUT)
            self.socket.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.channel = NoiseChannel(expected_peer=expected_peer)
            self.channel.handshake(self.socket)
        except Exception:
            self.socket.close()
            raise
        self.connected = True

    def close(self):
        self.connected = False
        try:
            self.socket.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.socket.close()

    def healthy(self) -> bool:
        """Detect an idle peer close without consuming ciphertext or a nonce.

        A read already in progress owns the lock and will make any failure
        visible itself.  Otherwise a nonblocking TCP peek distinguishes an
        idle channel from EOF, including the relay's idle timeout.
        """
        if not self.connected:
            return False
        if not self.lock.acquire(blocking=False):
            return self.connected
        try:
            readable, _, exceptional = select.select([self.socket], [], [self.socket], 0)
            if exceptional:
                self.close()
            elif readable:
                flags = socket.MSG_PEEK | getattr(socket, "MSG_DONTWAIT", 0)
                if not self.socket.recv(1, flags):
                    self.close()
            return self.connected
        except BlockingIOError:
            return self.connected
        except (OSError, ValueError):
            self.close()
            return False
        finally:
            self.lock.release()

    def deliver(self, text: str) -> dict:
        if not isinstance(text, str) or len(text.encode("utf-8")) > MAX_CONTENT_BYTES:
            raise TransportError(f"Message exceeds the {MAX_CONTENT_BYTES:,}-byte transport limit")
        request_id = uuid.uuid4().hex
        payload = json.dumps({"type": "deliver", "request_id": request_id, "content": text},
                             ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(payload) > MAX_FRAME_BYTES - 16:
            raise TransportError("Encoded message exceeds the transport frame limit")
        with self.lock:
            if not self.connected:
                raise TransportError("The protected transport is disconnected; retry the message")
            try:
                started = time.perf_counter()
                ciphertext = self.channel.encrypt(payload)
                sequence = self.channel.send_sequence - 1
                send_frame(self.socket, ciphertext)
                acknowledgment = json.loads(self.channel.decrypt(receive_frame(self.socket)))
                valid = (isinstance(acknowledgment, dict) and acknowledgment.get("ok") is True
                         and acknowledgment.get("request_id") == request_id
                         and acknowledgment.get("received_bytes") == len(text.encode("utf-8"))
                         and hmac.compare_digest(str(acknowledgment.get("sha256", "")),
                                                 hashlib.sha256(text.encode("utf-8")).hexdigest()))
                if not valid:
                    raise TransportError("The relay did not verify this message")
                elapsed_ms = (time.perf_counter() - started) * 1000
            except Exception as error:
                self.close()
                raise TransportError("Message transport failed; the message was not acknowledged. Retry when connected.") from error
        return {
            "algorithm": "ChaCha20-Poly1305", "protocol": PROTOCOL,
            "key_id": self.channel.transcript_id,
            "encrypted_hex": ciphertext[:64].hex(), "full_encrypted_hex": ciphertext.hex(),
            "original_size": len(payload), "content_size": len(text.encode("utf-8")),
            "encrypted_size": len(ciphertext), "nonce": sequence,
            "round_trip_ms": round(elapsed_ms, 3), "verified": True,
            "scope": "Python application to trusted loopback relay; server-readable",
        }


class TransportManager:
    """One serialized Noise channel per account; the manager owns its relay."""

    def __init__(self, data_dir: str | Path | None = None, host: str = "127.0.0.1",
                 port: int = 0, autostart: bool = True):
        default = Path(__file__).resolve().parents[1] / ".local"
        self.data_dir = Path(data_dir or os.environ.get("NOISE_DATA_DIR", default))
        self.static_private = _load_private_key(self.data_dir / "transport-server.key")
        self.relay = NoiseRelay(static_private=self.static_private, host=host, port=port)
        self.clients: dict[Hashable, _Client] = {}
        self._lock = threading.RLock()
        self.closed = False
        if autostart:
            self.start()

    @property
    def port(self):
        return self.relay.port

    @property
    def server_fingerprint(self):
        return hashlib.sha256(self.relay.public_key).hexdigest()

    def start(self):
        with self._lock:
            if self.closed:
                raise TransportError("The protected transport has been stopped")
            try:
                self.relay.start()
            except OSError as error:
                raise TransportError("The internal protected transport could not start") from error

    def connect(self, account_id: Hashable, username: str = "") -> dict:
        del username  # An HTTP account identity is never inferred from a display name.
        with self._lock:
            if self.closed:
                raise TransportError("The protected transport is unavailable")
            # HTTP sessions can expire without an explicit logout. Retire the
            # relay's idle/closed sockets instead of retaining one cipher-state
            # object forever for every account that has ever connected.
            for key, candidate in list(self.clients.items()):
                if not candidate.healthy():
                    self.clients.pop(key, None)
                    candidate.close()
            existing = self.clients.get(account_id)
            if existing is None or not existing.healthy():
                if existing:
                    existing.close()
                try:
                    existing = _Client(self.relay.host, self.relay.port, self.relay.public_key)
                except Exception as error:
                    raise TransportError("Unable to establish the protected transport; try reconnecting") from error
                self.clients[account_id] = existing
            return self.status(account_id)

    def send(self, account_id: Hashable, text: str) -> dict:
        with self._lock:
            client = self.clients.get(account_id)
        if self.closed or client is None or not client.connected:
            raise TransportError("Connect before sending a message")
        return client.deliver(text)

    def disconnect(self, account_id: Hashable):
        with self._lock:
            client = self.clients.pop(account_id, None)
        if client:
            client.close()

    def status(self, account_id: Hashable | None = None) -> dict:
        with self._lock:
            client = self.clients.get(account_id) if account_id is not None else None
            available = not self.closed and self.relay.listener is not None
            connected = bool(available and client and client.healthy())
            return {
                "connected": connected,
                "available": available,
                "handshake_complete": bool(connected and client.channel.complete),
                "server_identity_pinned": True, "server_fingerprint": self.server_fingerprint,
                "protocol": PROTOCOL,
                "key_id": client.channel.transcript_id if connected else None,
                "scope": "server-readable transport",
            }

    def stop(self):
        with self._lock:
            self.closed = True
            clients, self.clients = list(self.clients.values()), {}
        for client in clients:
            client.close()
        self.relay.stop()

    close = stop
