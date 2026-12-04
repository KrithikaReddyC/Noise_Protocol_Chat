import math

import pytest

import web_ui.diagnostics as diagnostics
from web_ui.diagnostics import benchmark_echo, run_benchmarks, run_security_checks


def test_executed_security_diagnostics_report_scope_and_timing():
    progress = []
    results = run_security_checks(progress.append)
    assert len(results) == 8
    assert all(item["status"] == "PASS" and item["duration_ms"] >= 0 for item in results.values()), results
    assert progress == sorted(progress) and progress[-1] == 100
    assert "not a formal KCI" in results["session_isolation"]["message"]


@pytest.mark.parametrize("protocol", ["noise", "tls13", "plain_tls", "unencrypted"])
def test_real_loopback_echo_matches_requested_workload(protocol):
    result = benchmark_echo(protocol, 5, 128)
    assert result["messages"] == 5 and result["message_size"] == 128
    assert result["payload_bytes_verified"] == 640
    assert result["warmup_messages"] == 5
    assert 0 < result["min_latency"] <= result["avg_latency"] <= result["max_latency"]
    assert result["throughput"] > 0
    assert all(math.isfinite(value) for value in result.values() if isinstance(value, float))


def test_benchmarks_return_measured_trials_and_methodology():
    progress = []
    report = run_benchmarks(["noise", "unencrypted"], 4, 32, progress.append)
    assert set(report["results"]) == {"noise", "unencrypted"}
    assert progress[0] == 0 and progress[-1] == 100
    assert progress == sorted(progress)
    for result in report["results"].values():
        assert result["trials"] == 3 and len(result["samples"]) == 3
        assert result["payload_bytes_verified"] == 4 * 32 * 3
        assert result["handshake_stddev"] >= 0
        assert result["avg_latency"] == pytest.approx(sum(sample["avg_latency"] for sample in result["samples"]) / 3)
    assert "shared Python process" in report["methodology"]
    assert "not a general ranking" in report["methodology"]
    assert report["environment"]["trials_per_protocol"] == 3


@pytest.mark.parametrize("protocols,count,size", [([], 1, 1), (["invented"], 1, 1), (["noise"], 0, 1),
                                                        (["noise"], 2001, 1), (["noise"], 1, 8193),
                                                        (["noise"], True, 32), ("noise", 1, 1)])
def test_benchmark_inputs_are_bounded(protocols, count, size):
    with pytest.raises(ValueError):
        run_benchmarks(protocols, count, size)


def test_report_p95_uses_all_round_trips_instead_of_averaging_trial_percentiles(monkeypatch):
    # Three equally sized trials with known latency ranges: pooled P95 is 57 ms,
    # while averaging the trial percentiles would incorrectly report 39 ms.
    calls = []
    def known_trial(protocol, count, size, **options):
        index = len(calls)
        calls.append(index)
        samples = [(index * 20 + number) / 1000 for number in range(1, 21)]
        return {'handshake_time': 0.001, 'avg_latency': sum(samples) / len(samples),
                'min_latency': min(samples), 'max_latency': max(samples), 'p95_latency': samples[18],
                'throughput': 100, 'cpu_usage': 10, 'memory_usage': 20,
                '_latencies': samples}
    monkeypatch.setattr(diagnostics, 'benchmark_echo', known_trial)
    report = run_benchmarks(['noise'], 20, 16)
    assert report['results']['noise']['p95_latency'] == pytest.approx(0.057)
    assert all('_latencies' not in sample for sample in report['results']['noise']['samples'])
