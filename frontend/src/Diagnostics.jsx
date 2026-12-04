'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowDownToLine,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  FlaskConical,
  Info,
  LoaderCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from './api';
import { motionTokens, useMotionPreferences } from './motion';
import { Button, EmptyState, ErrorNotice, Field } from './ui';

const IDLE_JOB = { status: 'idle', progress: 0, results: null };
const PROTOCOLS = [
  { id: 'noise', label: 'Noise XX', description: 'X25519 · ChaCha20-Poly1305' },
  { id: 'tls13', label: 'TLS 1.3', description: 'Validated localhost certificate' },
  { id: 'plain_tls', label: 'TLS 1.2', description: 'Validated localhost certificate' },
  { id: 'unencrypted', label: 'Unencrypted TCP', description: 'Plaintext comparison baseline' },
];
const CHECK_NAMES = {
  handshake: 'Noise XX handshake',
  encryption: 'Bidirectional encryption',
  replay: 'Replay rejection',
  identity_pinning: 'Relay identity pinning',
  session_isolation: 'Session isolation',
  tampering: 'Tamper rejection',
  framing: 'Bounded TCP framing',
  acknowledged_delivery: 'Acknowledged delivery',
};

function number(value, decimals = 2) {
  return Number.isFinite(Number(value)) && value !== null && value !== undefined
    ? Number(value).toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : 'Unavailable';
}
function measuredTime(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : '';
}
function normaliseJob(value) {
  const status = ['idle', 'running', 'completed', 'failed'].includes(value?.status)
    ? value.status
    : 'idle';
  const progress = Number.isFinite(Number(value?.progress))
    ? Math.max(0, Math.min(100, Number(value.progress)))
    : 0;
  return { ...IDLE_JOB, ...value, status, progress };
}
function initialForm() {
  const fallback = { count: '100', size: '1024', protocols: ['noise', 'tls13'] };
  try {
    const previous = JSON.parse(sessionStorage.getItem('noise:benchmark-form'));
    if (!previous || !Array.isArray(previous.protocols)) return fallback;
    const protocols = previous.protocols.filter((id) =>
      PROTOCOLS.some((protocol) => protocol.id === id),
    );
    return {
      count: String(previous.count ?? '100'),
      size: String(previous.size ?? '1024'),
      protocols,
    };
  } catch {
    return fallback;
  }
}

function ActualProgress({ job, label }) {
  const { reduced } = useMotionPreferences();
  return (
    <div className="diagnostic-progress" aria-live="polite">
      <div className="progress-label">
        <span>
          <LoaderCircle size={16} className="spin" /> {label}
        </span>
        <strong>{Math.round(job.progress)}%</strong>
      </div>
      <div
        className="progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={job.progress}
        aria-valuetext={`${Math.round(job.progress)} percent; progress reflects completed checks or trials`}
      >
        <motion.span
          className="progress-fill"
          initial={false}
          animate={{ scaleX: job.progress / 100 }}
          transition={{ duration: reduced ? 0 : motionTokens.duration.normal }}
          style={{ transformOrigin: 'left' }}
        />
      </div>
      <p className="field-hint">
        You can keep using Noise. This job continues on the server when you leave this page.
      </p>
    </div>
  );
}

function SecurityResults({ job }) {
  const entries = Object.entries(job.results || {});
  if (!entries.length)
    return (
      <ErrorNotice>
        The job finished without returning check results. Run it again to collect evidence.
      </ErrorNotice>
    );
  const passed = entries.filter(([, result]) => result.status === 'PASS').length;
  const allPassed = passed === entries.length;
  return (
    <div className="diagnostic-card security-results">
      <header className="diagnostic-card-heading">
        <div>
          <span className="eyebrow">Latest completed run</span>
          <h2>
            {passed} of {entries.length} checks passed
          </h2>
          <p>
            {allPassed
              ? 'The executed transport checks completed successfully.'
              : 'One or more checks need attention. Review the individual results below.'}
          </p>
        </div>
        <span className={`status-pill ${allPassed ? 'success' : 'warning'}`}>
          {allPassed ? <CheckCircle2 size={15} /> : <Info size={15} />}{' '}
          {allPassed ? 'Checks passed' : 'Review results'}
        </span>
      </header>
      <ul className="check-list" aria-label="Executed security check results">
        {entries.map(([name, result]) => {
          const pass = result.status === 'PASS';
          const Icon = pass ? CheckCircle2 : XCircle;
          return (
            <li className={`check-row ${pass ? 'passed' : 'failed'}`} key={name}>
              <span className="check-icon">
                <Icon size={20} />
              </span>
              <div className="check-copy">
                <div>
                  <h3>{CHECK_NAMES[name] || name.replaceAll('_', ' ')}</h3>
                  <span className={`status-pill ${pass ? 'success' : 'danger'}`}>
                    {pass ? 'Passed' : result.status === 'FAIL' ? 'Failed' : 'Error'}
                  </span>
                </div>
                <p>{result.message || 'No result description was returned.'}</p>
              </div>
              <span
                className="check-duration"
                aria-label={`Duration ${number(result.duration_ms)} milliseconds`}
              >
                {number(result.duration_ms)} <span>ms</span>
              </span>
            </li>
          );
        })}
      </ul>
      <footer className="diagnostic-run-footer">
        <Clock3 size={15} />
        <span>
          {job.completed_at ? `Completed ${measuredTime(job.completed_at)}` : 'Completed run'} ·
          Results describe these checks only, not a security certification.
        </span>
      </footer>
    </div>
  );
}

function BenchmarkResults({ job }) {
  const [chart, setChart] = useState(false);
  const entries = Object.entries(job.results || {}).filter(
    ([, result]) => result && typeof result === 'object',
  );
  if (!entries.length)
    return (
      <ErrorNotice>
        The job finished without returning measurements. Run a new benchmark to collect results.
      </ErrorNotice>
    );
  const latencyMaximum = Math.max(
    ...entries.map(([, result]) => Number(result.avg_latency) || 0),
    0.000001,
  );
  const first = entries[0][1];
  return (
    <section
      className="diagnostic-card benchmark-results"
      aria-labelledby="benchmark-results-title"
    >
      <header className="diagnostic-card-heading">
        <div>
          <span className="eyebrow">Measured on this server</span>
          <h2 id="benchmark-results-title">Your benchmark results</h2>
          <p>
            {number(first.messages, 0)} messages × {number(first.message_size, 0)} bytes per trial ·{' '}
            {number(first.trials || job.environment?.trials_per_protocol, 0)} trials per protocol
          </p>
        </div>
        <span className="status-pill success">
          <CheckCircle2 size={15} /> Measured
        </span>
      </header>
      <div
        className="table-scroll"
        tabIndex={0}
        role="region"
        aria-label="Scrollable benchmark results table"
      >
        <table className="data-table">
          <caption>
            Loopback TCP measurements. Latency is round-trip; resource metrics cover the shared
            Python process.
          </caption>
          <thead>
            <tr>
              <th scope="col">Protocol</th>
              <th scope="col">
                Handshake <span>ms</span>
              </th>
              <th scope="col">
                Mean RTT <span>ms</span>
              </th>
              <th scope="col">
                P95 RTT <span>ms</span>
              </th>
              <th scope="col">
                Throughput <span>msg/s</span>
              </th>
              <th scope="col">
                Process CPU <span>%</span>
              </th>
              <th scope="col">
                Process RSS <span>MB</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([name, result]) => (
              <tr key={name} className={name === 'noise' ? 'protocol-noise' : ''}>
                <th scope="row">
                  {PROTOCOLS.find((protocol) => protocol.id === name)?.label || name}
                </th>
                <td>
                  {number(
                    result.handshake_time === undefined ? undefined : result.handshake_time * 1000,
                    3,
                  )}
                </td>
                <td>
                  {number(
                    result.avg_latency === undefined ? undefined : result.avg_latency * 1000,
                    3,
                  )}
                </td>
                <td>
                  {number(
                    result.p95_latency === undefined ? undefined : result.p95_latency * 1000,
                    3,
                  )}
                </td>
                <td>{number(result.throughput, 1)}</td>
                <td>{number(result.cpu_usage, 1)}</td>
                <td>{number(result.memory_usage, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="benchmark-result-actions">
        <Button
          variant="ghost"
          icon={chart ? ChevronUp : ChevronDown}
          onClick={() => setChart((value) => !value)}
          aria-expanded={chart}
          aria-controls="latency-chart"
        >
          {chart ? 'Hide latency chart' : 'Show latency chart'}
        </Button>
        <div className="export-actions">
          <a className="button secondary" href="/api/diagnostics/benchmark/export.csv" download>
            <ArrowDownToLine size={16} /> Export CSV
          </a>
          <a className="button secondary" href="/api/diagnostics/benchmark/export.json" download>
            <ArrowDownToLine size={16} /> Export JSON
          </a>
        </div>
      </div>
      {chart && (
        <div
          className="metric-bars"
          id="latency-chart"
          aria-label="Mean round-trip latency comparison"
        >
          <h3>Mean round-trip latency</h3>
          <p className="field-hint">
            Observed milliseconds on this server. The table above contains the same values.
          </p>
          {entries.map(([name, result]) => (
            <div className="metric-bar-row" key={name}>
              <div className="metric-bar-label">
                <span>{PROTOCOLS.find((protocol) => protocol.id === name)?.label || name}</span>
                <strong>{number(result.avg_latency * 1000, 3)} ms</strong>
              </div>
              <div className="metric-bar-track" aria-hidden="true">
                <span
                  style={{
                    transform: `scaleX(${Math.max(0, Math.min(1, (Number(result.avg_latency) || 0) / latencyMaximum))})`,
                    transformOrigin: 'left',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
      <details className="methodology">
        <summary>Methodology &amp; environment</summary>
        <p>
          {job.methodology ||
            'Methodology was not returned for this run. Export the raw results and repeat the run before using it as research evidence.'}
        </p>
        {job.environment && (
          <dl className="environment-list">
            <div>
              <dt>Python</dt>
              <dd>{job.environment.python || 'Not provided'}</dd>
            </div>
            <div>
              <dt>TLS library</dt>
              <dd>{job.environment.openssl || 'Not provided'}</dd>
            </div>
            <div>
              <dt>Platform</dt>
              <dd>{job.environment.platform || 'Not provided'}</dd>
            </div>
            <div>
              <dt>Endpoint</dt>
              <dd>{job.environment.endpoint || 'Loopback'}</dd>
            </div>
            <div>
              <dt>Completed</dt>
              <dd>
                {measuredTime(job.completed_at || job.environment.completed_at) || 'Not provided'}
              </dd>
            </div>
          </dl>
        )}
      </details>
    </section>
  );
}

export default function DiagnosticsView({ toast, userId }) {
  const preferenceKey = 'noise_view:' + userId + ':lab';
  const [tab, setTab] = useState(() => {
    try {
      return sessionStorage.getItem(preferenceKey) === 'benchmark' ? 'benchmark' : 'security';
    } catch {
      return 'security';
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(preferenceKey, tab);
    } catch {}
  }, [preferenceKey, tab]);
  const [jobs, setJobs] = useState({ security: IDLE_JOB, benchmark: IDLE_JOB });
  const [loading, setLoading] = useState({ security: true, benchmark: true });
  const [errors, setErrors] = useState({ security: '', benchmark: '' });
  const [starting, setStarting] = useState({ security: false, benchmark: false });
  const [form, setForm] = useState(initialForm);
  const [formErrors, setFormErrors] = useState({});
  const mounted = useRef(false);
  const requests = useRef(new Set());
  const startLocks = useRef({ security: false, benchmark: false });
  const securityTab = useRef(null);
  const performanceTab = useRef(null);

  useEffect(() => {
    try {
      sessionStorage.setItem('noise:benchmark-form', JSON.stringify(form));
    } catch {}
  }, [form]);

  const fetchJob = useCallback(async (kind, signal) => {
    const result = await api(`/api/diagnostics/${kind}`, { signal });
    if (!mounted.current || signal?.aborted) return;
    setJobs((previous) => ({ ...previous, [kind]: normaliseJob(result) }));
    setErrors((previous) => ({ ...previous, [kind]: '' }));
    setLoading((previous) => ({ ...previous, [kind]: false }));
  }, []);

  const refresh = useCallback(
    async (kind) => {
      const controller = new AbortController();
      requests.current.add(controller);
      if (mounted.current) setLoading((previous) => ({ ...previous, [kind]: true }));
      try {
        await fetchJob(kind, controller.signal);
      } catch (error) {
        if (mounted.current && !controller.signal.aborted)
          setErrors((previous) => ({ ...previous, [kind]: error.message }));
      } finally {
        requests.current.delete(controller);
        if (mounted.current && !controller.signal.aborted)
          setLoading((previous) => ({ ...previous, [kind]: false }));
      }
    },
    [fetchJob],
  );

  useEffect(() => {
    mounted.current = true;
    refresh('security');
    refresh('benchmark');
    return () => {
      mounted.current = false;
      for (const request of requests.current) request.abort();
      requests.current.clear();
    };
  }, [refresh]);

  useEffect(() => {
    const active = ['security', 'benchmark'].filter((kind) => jobs[kind].status === 'running');
    if (!active.length) return;
    const controller = new AbortController();
    requests.current.add(controller);
    let timer;
    let disposed = false;
    async function poll() {
      await Promise.all(
        active.map(async (kind) => {
          try {
            await fetchJob(kind, controller.signal);
          } catch (error) {
            if (mounted.current && !controller.signal.aborted)
              setErrors((previous) => ({ ...previous, [kind]: error.message }));
          }
        }),
      );
      if (!disposed) timer = setTimeout(poll, 1200);
    }
    timer = setTimeout(poll, 500);
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
      requests.current.delete(controller);
    };
  }, [jobs.security.status, jobs.benchmark.status, fetchJob]);

  function chooseTab(next) {
    setTab(next);
  }
  function tabKeys(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 'security'
        : event.key === 'End'
          ? 'benchmark'
          : tab === 'security'
            ? 'benchmark'
            : 'security';
    chooseTab(next);
    (next === 'security' ? securityTab : performanceTab).current?.focus();
  }
  function validateForm() {
    const nextErrors = {};
    const count = Number(form.count),
      size = Number(form.size);
    if (!String(form.count).trim() || !Number.isInteger(count) || count < 1 || count > 2000)
      nextErrors.count = 'Enter a whole number between 1 and 2,000.';
    if (!String(form.size).trim() || !Number.isInteger(size) || size < 1 || size > 8192)
      nextErrors.size = 'Enter a whole number between 1 and 8,192 bytes.';
    if (!form.protocols.length) nextErrors.protocols = 'Select at least one protocol to measure.';
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      requestAnimationFrame(() =>
        document
          .getElementById(
            nextErrors.count
              ? 'benchmark-count'
              : nextErrors.size
                ? 'benchmark-size'
                : 'benchmark-protocol-noise',
          )
          ?.focus(),
      );
      return null;
    }
    return { count, size, protocols: form.protocols };
  }
  async function start(kind, data = {}) {
    if (startLocks.current[kind] || jobs[kind].status === 'running' || loading[kind]) return;
    startLocks.current[kind] = true;
    const controller = new AbortController();
    requests.current.add(controller);
    setStarting((previous) => ({ ...previous, [kind]: true }));
    setErrors((previous) => ({ ...previous, [kind]: '' }));
    try {
      const result = await api(`/api/diagnostics/${kind}`, {
        method: 'POST',
        data,
        signal: controller.signal,
      });
      if (mounted.current && !controller.signal.aborted) {
        setJobs((previous) => ({ ...previous, [kind]: normaliseJob(result) }));
        toast?.(
          kind === 'security'
            ? 'Security checks started. You can keep using Noise.'
            : 'Benchmark started. You can return here for the results.',
        );
      }
    } catch (error) {
      if (mounted.current && !controller.signal.aborted) {
        // A timed-out start may still have reached the server. Recover its
        // actual status without starting a duplicate, then retain the useful
        // request error instead of clearing it with that successful GET.
        await refresh(kind);
        if (mounted.current && !controller.signal.aborted)
          setErrors((previous) => ({ ...previous, [kind]: error.message }));
      }
    } finally {
      requests.current.delete(controller);
      startLocks.current[kind] = false;
      if (mounted.current) setStarting((previous) => ({ ...previous, [kind]: false }));
    }
  }
  function startBenchmark(event) {
    event.preventDefault();
    const payload = validateForm();
    if (payload) start('benchmark', payload);
  }
  function toggleProtocol(id) {
    setForm((previous) => ({
      ...previous,
      protocols: previous.protocols.includes(id)
        ? previous.protocols.filter((item) => item !== id)
        : [...previous.protocols, id],
    }));
    setFormErrors((previous) => ({ ...previous, protocols: '' }));
  }
  const security = jobs.security,
    benchmark = jobs.benchmark;
  const securityBusy = loading.security || starting.security || security.status === 'running';
  const benchmarkBusy = loading.benchmark || starting.benchmark || benchmark.status === 'running';

  return (
    <div className="diagnostic-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">TRANSPORT LAB</span>
          <h1>Diagnostics</h1>
          <p>Run security checks and measure local transport performance.</p>
        </div>
        <span className="diagnostic-heading-icon" aria-hidden="true">
          <Activity size={24} />
        </span>
      </header>
      <div className="diagnostic-scope">
        <ShieldCheck size={21} />
        <div>
          <strong>A clear security boundary</strong>
          <p>
            Noise protects the Python application’s connection to its trusted relay. Flask and the
            relay can read messages. These checks do not establish browser-to-browser end-to-end
            encryption or certify the whole application.
          </p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Diagnostic tools" onKeyDown={tabKeys}>
        <button
          ref={securityTab}
          type="button"
          id="security-tab"
          role="tab"
          aria-selected={tab === 'security'}
          aria-controls="security-panel"
          tabIndex={tab === 'security' ? 0 : -1}
          onClick={() => chooseTab('security')}
        >
          <ShieldCheck size={17} /> Security checks
          {security.status === 'running' && <span className="tab-running" aria-label="Running" />}
        </button>
        <button
          ref={performanceTab}
          type="button"
          id="benchmark-tab"
          role="tab"
          aria-selected={tab === 'benchmark'}
          aria-controls="benchmark-panel"
          tabIndex={tab === 'benchmark' ? 0 : -1}
          onClick={() => chooseTab('benchmark')}
        >
          <Activity size={17} /> Performance
          {benchmark.status === 'running' && <span className="tab-running" aria-label="Running" />}
        </button>
      </div>

      <section
        id="security-panel"
        role="tabpanel"
        aria-labelledby="security-tab"
        hidden={tab !== 'security'}
      >
        <div className="diagnostic-tool-heading">
          <div>
            <h2>Inspect the protected transport</h2>
            <p>
              Eight executable checks cover the handshake, encryption, identity, replay, tampering,
              framing, session isolation, and acknowledged delivery.
            </p>
          </div>
          <Button
            icon={Play}
            loading={starting.security}
            disabled={securityBusy}
            onClick={() => start('security')}
          >
            {security.status === 'running'
              ? 'Checks running'
              : security.status === 'completed'
                ? 'Run checks again'
                : 'Run security checks'}
          </Button>
        </div>
        {errors.security && (
          <ErrorNotice onRetry={() => refresh('security')}>
            {errors.security} Checking the status again will not start another run.
          </ErrorNotice>
        )}
        {loading.security ? (
          <div className="diagnostic-card diagnostic-loading" role="status">
            <LoaderCircle size={21} className="spin" />
            <span>Checking for an existing run…</span>
          </div>
        ) : security.status === 'running' ? (
          <div className="diagnostic-card">
            <ActualProgress job={security} label="Running security checks" />
          </div>
        ) : security.status === 'completed' ? (
          <SecurityResults job={security} />
        ) : security.status === 'failed' ? (
          <div className="diagnostic-card">
            <ErrorNotice>
              {security.message ||
                'The checks could not finish. Run them again when the server is available.'}
            </ErrorNotice>
            <Button
              variant="secondary"
              icon={RefreshCw}
              onClick={() => start('security')}
              loading={starting.security}
            >
              Retry checks
            </Button>
          </div>
        ) : (
          !errors.security && (
            <div className="diagnostic-card">
              <EmptyState icon={ShieldCheck} title="Start with the evidence">
                Run a fresh set of transport checks. Each result includes the operation performed,
                its outcome, and its measured duration.
              </EmptyState>
            </div>
          )
        )}
      </section>

      <section
        id="benchmark-panel"
        role="tabpanel"
        aria-labelledby="benchmark-tab"
        hidden={tab !== 'benchmark'}
      >
        <form className="diagnostic-card benchmark-form" onSubmit={startBenchmark} noValidate>
          <header className="diagnostic-card-heading">
            <div>
              <span className="eyebrow">Same workload. Real traffic.</span>
              <h2>Compare local transport performance</h2>
              <p>
                Measure three trials for each protocol over loopback TCP. Results reflect this
                machine and this workload.
              </p>
            </div>
            <FlaskConical size={23} aria-hidden="true" />
          </header>
          <fieldset
            disabled={benchmarkBusy}
            className="benchmark-protocols"
            aria-describedby={
              formErrors.protocols ? 'benchmark-protocols-error' : 'benchmark-protocols-hint'
            }
          >
            <legend>Protocols to measure</legend>
            <p className="field-hint" id="benchmark-protocols-hint">
              Choose at least one. TLS certificates are validated, including in this local test.
            </p>
            <div className="protocol-options">
              {PROTOCOLS.map((protocol) => (
                <label
                  key={protocol.id}
                  className={`protocol-option ${form.protocols.includes(protocol.id) ? 'selected' : ''}`}
                >
                  <input
                    type="checkbox"
                    id={`benchmark-protocol-${protocol.id}`}
                    checked={form.protocols.includes(protocol.id)}
                    onChange={() => toggleProtocol(protocol.id)}
                    name="protocols"
                    value={protocol.id}
                  />
                  <span>
                    <strong>{protocol.label}</strong>
                    <small>{protocol.description}</small>
                  </span>
                </label>
              ))}
            </div>
            {formErrors.protocols && (
              <p className="field-error" id="benchmark-protocols-error" role="alert">
                {formErrors.protocols}
              </p>
            )}
          </fieldset>
          <div className="benchmark-inputs">
            <Field
              label="Messages per trial"
              id="benchmark-count"
              hint="1–2,000 messages. Each trial uses the same count."
              error={formErrors.count}
            >
              <input
                type="number"
                id="benchmark-count"
                min="1"
                max="2000"
                step="1"
                inputMode="numeric"
                value={form.count}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, count: event.target.value }))
                }
                aria-invalid={Boolean(formErrors.count)}
                aria-describedby={
                  formErrors.count ? 'benchmark-count-error' : 'benchmark-count-hint'
                }
                disabled={benchmarkBusy}
              />
            </Field>
            <Field
              label="Payload size"
              id="benchmark-size"
              hint="1–8,192 bytes per message."
              error={formErrors.size}
            >
              <div className="input-with-unit">
                <input
                  type="number"
                  id="benchmark-size"
                  min="1"
                  max="8192"
                  step="1"
                  inputMode="numeric"
                  value={form.size}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, size: event.target.value }))
                  }
                  aria-invalid={Boolean(formErrors.size)}
                  aria-describedby={
                    formErrors.size ? 'benchmark-size-error' : 'benchmark-size-hint'
                  }
                  disabled={benchmarkBusy}
                />
                <span aria-hidden="true">bytes</span>
              </div>
            </Field>
          </div>
          <footer className="benchmark-form-footer">
            <p>
              <Clock3 size={15} /> Most local runs finish in a few seconds. Progress updates after
              measured trials finish.
            </p>
            <Button type="submit" icon={Play} loading={starting.benchmark} disabled={benchmarkBusy}>
              {benchmark.status === 'running'
                ? 'Benchmark running'
                : benchmark.status === 'completed'
                  ? 'Run new benchmark'
                  : 'Run benchmark'}
            </Button>
          </footer>
        </form>
        {errors.benchmark && (
          <ErrorNotice onRetry={() => refresh('benchmark')}>
            {errors.benchmark} Checking the status again will not duplicate the job.
          </ErrorNotice>
        )}
        {loading.benchmark ? (
          <div className="diagnostic-card diagnostic-loading" role="status">
            <LoaderCircle size={21} className="spin" />
            <span>Looking for saved measurements…</span>
          </div>
        ) : benchmark.status === 'running' ? (
          <div className="diagnostic-card">
            <ActualProgress job={benchmark} label="Measuring loopback traffic" />
          </div>
        ) : benchmark.status === 'completed' ? (
          <BenchmarkResults job={benchmark} />
        ) : benchmark.status === 'failed' ? (
          <div className="diagnostic-card">
            <ErrorNotice>
              {benchmark.message ||
                'This benchmark could not finish. Check the connection and run it again.'}
            </ErrorNotice>
          </div>
        ) : (
          !errors.benchmark && (
            <div className="diagnostic-card">
              <EmptyState icon={Activity} title="No measurements yet">
                Choose your protocols and workload, then run a benchmark. The result table and
                exports will contain only measured values.
              </EmptyState>
            </div>
          )
        )}
      </section>
    </div>
  );
}
