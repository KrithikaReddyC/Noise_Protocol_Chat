"""Executed transport diagnostics and reproducible loopback echo measurements.

Results are measurements of this process and this transport adapter. They do
not certify the website, establish browser-to-browser E2EE, or prove general
protocol superiority. Every PASS below is produced by an executed check.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
import os
from pathlib import Path
import platform
import socket
import ssl
import statistics
import tempfile
import threading
import time
from typing import Callable

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
import psutil

from .transport import (NoiseChannel, PROTOCOL, TransportError,
                        TransportManager, public_key, receive_frame, send_frame)

BENCHMARK_LOCK = threading.Lock()
SUPPORTED_PROTOCOLS = ("noise", "tls13", "plain_tls", "unencrypted")


def handshake_pair(*, expected_peer: bytes | None = None) -> tuple[NoiseChannel, NoiseChannel]:
    """Finish both sides of a real socket exchange, then return cipher states."""
    static = os.urandom(32)
    client = NoiseChannel(expected_peer=public_key(static) if expected_peer is None else expected_peer)
    server = NoiseChannel(responder=True, static_private=static)
    left, right = socket.socketpair()
    errors = []

    def respond():
        try:
            server.handshake(right, timeout=2)
        except Exception as error:
            errors.append(error)

    worker = threading.Thread(target=respond, daemon=True)
    worker.start()
    try:
        client.handshake(left, timeout=2)
        worker.join(timeout=2.5)
        if errors:
            raise errors[0]
        if worker.is_alive() or not server.complete:
            raise TransportError("The responder did not complete the handshake")
        return client, server
    finally:
        left.close()
        right.close()
        worker.join(timeout=0.25)


def _ensure(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def _expect_rejection(operation, expected=(Exception,)) -> Exception:
    try:
        operation()
    except expected as error:
        return error
    raise RuntimeError("An invalid operation was accepted")


def run_security_checks(progress: Callable[[int], None] | None = None) -> dict:
    """Run bounded checks against the exact adapter used by the application."""
    def handshake():
        client, server = handshake_pair()
        _ensure(client.complete and server.complete, "Handshake incomplete")
        _ensure(client.transcript_id == server.transcript_id, "Transcript fingerprints differ")

    def encryption():
        client, server = handshake_pair()
        for payload in (b"", b"Hello Noise", "Unicode: \u2713 \U0001f44d".encode(), os.urandom(4096)):
            ciphertext = client.encrypt(payload)
            _ensure(ciphertext != payload and len(ciphertext) == len(payload) + 16,
                    "Expected authenticated-encryption overhead was absent")
            _ensure(server.decrypt(ciphertext) == payload, "Client-to-server round trip differs")
            _ensure(client.decrypt(server.encrypt(payload)) == payload, "Server-to-client round trip differs")

    def replay():
        client, server = handshake_pair()
        packet = client.encrypt(b"one delivery")
        _ensure(server.decrypt(packet) == b"one delivery", "Baseline ciphertext failed")
        _expect_rejection(lambda: server.decrypt(packet))
        _ensure(server.failed, "Replayed ciphertext did not invalidate the channel")

    def pinning():
        error = _expect_rejection(lambda: handshake_pair(expected_peer=os.urandom(32)), (TransportError,))
        _ensure("identity verification failed" in str(error), "Wrong rejection reason for the relay pin")

    def isolation():
        sender, _ = handshake_pair()
        _, other_receiver = handshake_pair()
        _ensure(sender.transcript_id != other_receiver.transcript_id, "Fresh sessions reused a transcript")
        _expect_rejection(lambda: other_receiver.decrypt(sender.encrypt(b"session one only")))

    def tampering():
        sender, receiver = handshake_pair()
        packet = bytearray(sender.encrypt(b"original content"))
        packet[-1] ^= 1
        _expect_rejection(lambda: receiver.decrypt(bytes(packet)))
        _ensure(receiver.failed, "Tampering did not invalidate the channel")

    def framing():
        left, right = socket.socketpair()
        try:
            for part in (b"\x00", b"\x00\x00", b"\x03", b"a", b"bc"):
                left.sendall(part)
            _ensure(receive_frame(right, timeout=0.5) == b"abc", "Fragmented frame was decoded incorrectly")
            left.sendall(b"\x00\x01\x00\x00")
            _expect_rejection(lambda: receive_frame(right, timeout=0.5), (TransportError,))
        finally:
            left.close()
            right.close()

    def acknowledged_delivery():
        with tempfile.TemporaryDirectory(prefix="noise-check-") as directory:
            manager = TransportManager(directory)
            try:
                manager.connect(1, "diagnostic")
                result = manager.send(1, "Verified TCP delivery")
                _ensure(result["verified"] is True and result["encrypted_size"] > result["original_size"],
                        "Relay did not acknowledge and authenticate the payload")
                manager.disconnect(1)
                _expect_rejection(lambda: manager.send(1, "must not claim sent"), (TransportError,))
            finally:
                manager.close()

    checks = [
        ("handshake", handshake, "Noise XX completed with matching public transcript fingerprints."),
        ("encryption", encryption, "Binary and Unicode round trips matched in both directions; each ciphertext included an AEAD tag."),
        ("replay", replay, "A previously accepted ciphertext was rejected and the channel was invalidated."),
        ("identity_pinning", pinning, "An incorrect relay static identity was rejected before session completion."),
        ("session_isolation", isolation, "Ciphertext from a different fresh session was rejected. This is not a formal KCI proof."),
        ("tampering", tampering, "Modified authenticated ciphertext was rejected. This is not a complete MITM analysis."),
        ("framing", framing, "Fragmented TCP data was reassembled and an oversized frame was rejected before allocation."),
        ("acknowledged_delivery", acknowledged_delivery, "The loopback relay decrypted and acknowledged a TCP payload; a disconnected send was rejected."),
    ]
    results = {}
    for index, (name, operation, description) in enumerate(checks):
        started = time.perf_counter()
        try:
            operation()
            status, message = "PASS", description
        except Exception as error:
            status, message = "FAIL", f"The executed check failed ({type(error).__name__}). Inspect local tests and logs."
        results[name] = {"status": status, "message": message,
                         "duration_ms": round((time.perf_counter() - started) * 1000, 3)}
        if progress:
            progress(round((index + 1) / len(checks) * 100))
    return results


def _tls_contexts(version: ssl.TLSVersion, directory: Path):
    """Trust only the generated localhost certificate; never disable validation."""
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    now = datetime.now(timezone.utc)
    certificate = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject)
                   .public_key(key.public_key()).serial_number(x509.random_serial_number())
                   .not_valid_before(now - timedelta(minutes=1)).not_valid_after(now + timedelta(days=1))
                   .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]), critical=False)
                   .sign(key, hashes.SHA256()))
    cert_path, key_path = directory / "certificate.pem", directory / "private-key.pem"
    cert_path.write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
    fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                       serialization.NoEncryption()))
    responder = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    responder.minimum_version = responder.maximum_version = version
    responder.load_cert_chain(str(cert_path), str(key_path))
    initiator = ssl.create_default_context(cafile=str(cert_path))
    initiator.minimum_version = initiator.maximum_version = version
    return responder, initiator


def benchmark_echo(protocol: str, count: int, size: int, *, deadline: float | None = None,
                   collect_latencies: bool = False) -> dict:
    """One trial of real framed loopback TCP echo traffic, with exact payload checks."""
    if protocol not in SUPPORTED_PROTOCOLS:
        raise ValueError("Unsupported benchmark protocol")
    if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 2000 or isinstance(size, bool) or not isinstance(size, int) or not 1 <= size <= 8192:
        raise ValueError("Use 1–2,000 messages and 1–8,192 bytes per message")
    warmups = min(10, count)
    total_deadline = deadline or time.monotonic() + 20
    with tempfile.TemporaryDirectory(prefix="noise-benchmark-") as directory:
        contexts = None
        if protocol in ("tls13", "plain_tls"):
            version = ssl.TLSVersion.TLSv1_3 if protocol == "tls13" else ssl.TLSVersion.TLSv1_2
            contexts = _tls_contexts(version, Path(directory))
        static = os.urandom(32)
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        listener.settimeout(5)
        errors = []
        accepted = []

        def echo():
            sock = None
            try:
                sock, _ = listener.accept()
                accepted.append(sock)
                sock.settimeout(4)
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                responder = None
                if contexts:
                    sock = contexts[0].wrap_socket(sock, server_side=True)
                    accepted[0] = sock
                elif protocol == "noise":
                    responder = NoiseChannel(responder=True, static_private=static)
                    responder.handshake(sock)
                for _ in range(warmups + count):
                    if time.monotonic() >= total_deadline:
                        raise TimeoutError("Benchmark time budget exceeded")
                    payload = receive_frame(sock, timeout=min(4, max(0.001, total_deadline - time.monotonic())))
                    if responder:
                        payload = responder.encrypt(responder.decrypt(payload))
                    send_frame(sock, payload)
            except Exception as error:
                errors.append(error)
            finally:
                if sock:
                    sock.close()

        worker = threading.Thread(target=echo, daemon=True, name="noise-benchmark-echo")
        worker.start()
        sock = None
        try:
            started = time.perf_counter()
            sock = socket.create_connection(listener.getsockname(), timeout=4)
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            initiator = None
            if contexts:
                sock = contexts[1].wrap_socket(sock, server_hostname="localhost")
            elif protocol == "noise":
                initiator = NoiseChannel(expected_peer=public_key(static))
                initiator.handshake(sock)
            handshake_time = time.perf_counter() - started
            payload = os.urandom(size)

            def exchange():
                if time.monotonic() >= total_deadline:
                    raise TimeoutError("Benchmark time budget exceeded")
                send_frame(sock, initiator.encrypt(payload) if initiator else payload)
                response = receive_frame(sock, timeout=min(4, max(0.001, total_deadline - time.monotonic())))
                if initiator:
                    response = initiator.decrypt(response)
                if response != payload:
                    raise TransportError("The echoed benchmark payload did not match")

            for _ in range(warmups):
                exchange()
            cpu_start, wall_start = time.process_time(), time.perf_counter()
            latencies = []
            for _ in range(count):
                before = time.perf_counter()
                exchange()
                latencies.append(time.perf_counter() - before)
            elapsed = time.perf_counter() - wall_start
            cpu = time.process_time() - cpu_start
            worker.join(timeout=1)
            if worker.is_alive():
                raise TimeoutError("The benchmark echo worker did not finish")
            if errors:
                raise errors[0]
            ordered = sorted(latencies)
            result = {
                "handshake_time": handshake_time, "avg_latency": statistics.mean(latencies),
                "min_latency": min(latencies), "max_latency": max(latencies),
                "p95_latency": ordered[math.ceil(len(ordered) * 0.95) - 1],
                "throughput": count / elapsed, "cpu_usage": cpu / elapsed * 100,
                "memory_usage": psutil.Process().memory_info().rss / (1024 * 1024),
                "messages": count, "message_size": size, "warmup_messages": warmups,
                "elapsed_seconds": elapsed, "payload_bytes_verified": count * size,
                "cpu_seconds": cpu,
            }
            if collect_latencies:
                result['_latencies'] = latencies
            return result
        finally:
            if sock:
                sock.close()
            listener.close()
            for peer in accepted:
                try:
                    peer.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
                peer.close()
            worker.join(timeout=0.5)


def run_benchmarks(protocols: list[str], count: int, size: int,
                   progress: Callable[[int], None] | None = None) -> dict:
    """Three measured trials per protocol, serialized to limit resource overlap."""
    if not isinstance(protocols, (list, tuple)) or not protocols or len(protocols) > 4:
        raise ValueError("Choose between one and four benchmark protocols")
    protocols = list(dict.fromkeys(protocols))
    if any(protocol not in SUPPORTED_PROTOCOLS for protocol in protocols):
        raise ValueError("Unsupported benchmark protocol")
    if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 2000:
        raise ValueError("Use between 1 and 2,000 measured messages per trial")
    if isinstance(size, bool) or not isinstance(size, int) or not 1 <= size <= 8192:
        raise ValueError("Use between 1 and 8,192 bytes per message")
    if not BENCHMARK_LOCK.acquire(blocking=False):
        raise ValueError("Another benchmark is running. Wait for it to finish and retry.")
    try:
        repeats = 3
        deadline = time.monotonic() + 40
        started = datetime.now(timezone.utc).isoformat()
        results = {}
        total = len(protocols) * repeats
        completed = 0
        if progress:
            progress(0)
        for protocol in protocols:
            trials = []
            latencies = []
            for _ in range(repeats):
                trial = benchmark_echo(protocol, count, size, deadline=deadline, collect_latencies=True)
                latencies.extend(trial.pop('_latencies'))
                trials.append(trial)
                completed += 1
                if progress:
                    progress(round(completed / total * 100))
            means = {key: statistics.mean(trial[key] for trial in trials) for key in
                     ("handshake_time", "avg_latency", "throughput", "cpu_usage", "memory_usage")}
            ordered = sorted(latencies)
            results[protocol] = {
                **means,
                "p95_latency": ordered[math.ceil(len(ordered) * 0.95) - 1],
                "min_latency": min(trial["min_latency"] for trial in trials),
                "max_latency": max(trial["max_latency"] for trial in trials),
                "messages": count, "message_size": size, "trials": repeats,
                "warmup_messages_per_trial": min(10, count),
                "payload_bytes_verified": count * size * repeats,
                "handshake_stddev": statistics.stdev(trial["handshake_time"] for trial in trials),
                "latency_stddev": statistics.stdev(trial["avg_latency"] for trial in trials),
                "samples": trials,
            }
        return {
            "results": results,
            "methodology": (
                "Three sequential trials per selected protocol on loopback TCP with TCP_NODELAY. "
                "Identical random payload sizes are echoed and byte-verified; up to ten warm-up messages per trial are excluded. "
                "Handshake time includes TCP connection establishment and the client handshake, excluding certificate/context generation. "
                "Latency is a complete round trip including framing and encryption/decryption. Throughput is echoed messages per second. "
                "Reported handshake, mean RTT, throughput, CPU and RSS are means of the three trial measurements; min/max RTT span all trials. "
                "P95 RTT is the nearest-rank 95th percentile across all measured round trips from the three trials. "
                "CPU and RSS describe the shared Python process, including both echo endpoints and any concurrent application activity; "
                "they are not isolated per-protocol resource costs. TLS validates a generated localhost certificate. "
                "These local measurements are not a general ranking of protocol security or performance."
            ),
            "environment": {"python": platform.python_version(), "platform": platform.platform(),
                            "openssl": ssl.OPENSSL_VERSION, "noise_protocol": PROTOCOL,
                            "started_at": started, "completed_at": datetime.now(timezone.utc).isoformat(),
                            "endpoint": "127.0.0.1", "trials_per_protocol": repeats},
        }
    finally:
        BENCHMARK_LOCK.release()
