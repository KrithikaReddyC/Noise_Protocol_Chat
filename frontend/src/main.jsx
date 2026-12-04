import { I18nProvider } from './i18n';
import { OfflinePage } from './OfflineVault';
import { listOfflineVaults, lockAllOfflineVaults } from './offline';
import { pauseAccountTransfers } from './Uploads';
('use client');

import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { MotionEnvironmentProvider } from './motion';
import { usePortableApp } from './Portable';
import '@fontsource-variable/ibm-plex-sans';
import '@fontsource-variable/bricolage-grotesque';
import { api } from './api';
import { captureRoomKeyFragment } from './crypto';
import { Brand, Button, ErrorNotice, Toasts } from './ui';
import Landing from './Landing';
import Auth from './Auth';
import { Preferences } from './preferences';
import { setNonce } from 'get-nonce';
const Workspace = lazy(() => import('./Workspace'));
setNonce(document.querySelector('meta[name=csp-nonce]')?.content);
import './styles.css';
import './studio.css';
import './prism.css';
import './sharing.css';
import './dialog-polish.css';
let invitationError = '';
try {
  captureRoomKeyFragment();
} catch (error) {
  invitationError = error.message;
}

function readPreference(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}
function locationState() {
  return { path: location.pathname, search: location.search };
}
class ErrorBoundary extends React.Component {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <main className="fatal-page">
        <Brand />
        <h1>Let’s get you back.</h1>
        <p>Something interrupted this view. Your saved conversations are still on the server.</p>
        <Button onClick={() => location.reload()}>Reload Noise</Button>
      </main>
    ) : (
      this.props.children
    );
  }
}
function App() {
  const portable = usePortableApp();
  const [route, setRoute] = useState(locationState);
  useEffect(() => {
    if (route.path !== '/app')
      document.title =
        route.path === '/login'
          ? 'Sign in · Noise'
          : route.path === '/signup'
            ? 'Create account · Noise'
            : 'Noise — Room for conversation';
  }, [route.path]);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [hasOfflineVault, setHasOfflineVault] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(() => readPreference('noise_theme', 'light'));
  const [readingSize, setReadingSize] = useState(() => readPreference('noise_reading_size', '100'));
  const [contrast, setContrast] = useState(() => readPreference('noise_contrast', 'standard'));
  useEffect(() => {
    document.documentElement.dataset.readingSize = readingSize;
    document.documentElement.dataset.contrast = contrast;
    try {
      localStorage.setItem('noise_reading_size', readingSize);
      localStorage.setItem('noise_contrast', contrast);
    } catch {}
  }, [readingSize, contrast]);
  const [effects, setEffects] = useState(() => readPreference('noise_effects', 'full'));
  useEffect(() => {
    document.documentElement.dataset.effects = effects;
    try {
      localStorage.setItem('noise_effects', effects);
    } catch {}
  }, [effects]);
  const [reduceMotion, setReduceMotion] = useState(
    () => readPreference('noise_reduce_motion', '0') === '1',
  );
  useEffect(() => {
    const listener = () => setRoute(locationState());
    window.addEventListener('popstate', listener);
    return () => window.removeEventListener('popstate', listener);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        'content',
        getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim(),
      );
    try {
      localStorage.setItem('noise_theme', theme);
    } catch {}
  }, [theme]);
  useEffect(() => {
    try {
      localStorage.setItem('noise_reduce_motion', reduceMotion ? '1' : '0');
      document.documentElement.dataset.reducedMotion = reduceMotion ? 'true' : 'false';
    } catch {}
  }, [reduceMotion]);
  const navigate = useCallback((path) => {
    if (location.pathname + location.search !== path) history.pushState({}, '', path);
    setRoute(locationState());
    requestAnimationFrame(() =>
      (document.getElementById('main-content') || document.querySelector('main'))?.focus({
        preventScroll: true,
      }),
    );
    if (!path.startsWith('/app')) window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  const refreshSession = useCallback(async () => {
    const data = await api('/api/session');
    setSession(data);
    return data;
  }, []);
  const loadSession = useCallback(async () => {
    lockAllOfflineVaults();
    setLoading(true);
    setLoadError('');
    try {
      await refreshSession();
    } catch (error) {
      setHasOfflineVault((await listOfflineVaults().catch(() => [])).length > 0);
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, [refreshSession]);
  useEffect(() => {
    loadSession();
  }, [loadSession]);
  const toast = useCallback((message, error = false) => {
    const id = crypto.randomUUID();
    setToasts((items) => [...items.slice(-3), { id, message, error }]);
    setTimeout(
      () => setToasts((items) => items.filter((item) => item.id !== id)),
      error ? 8000 : 4500,
    );
  }, []);
  useEffect(() => {
    if (!loading && invitationError) {
      toast(invitationError, true);
      invitationError = '';
    }
  }, [loading, toast]);
  useEffect(() => {
    if (loading || loadError) return;
    if (route.path === '/app' && !session?.user) navigate('/login' + route.search);
    if ((route.path === '/login' || route.path === '/signup') && session?.user)
      navigate('/app' + route.search);
  }, [route.path, route.search, session?.user, loading, loadError, navigate]);
  const logout = async () => {
    lockAllOfflineVaults();
    pauseAccountTransfers(session?.user?.id);
    await api('/api/auth/logout', { method: 'POST', data: {} });
    try {
      for (const key of Object.keys(sessionStorage))
        if (
          key.startsWith('noise_draft:') ||
          key.startsWith('noise_pending:') ||
          key.startsWith('noise_view:') ||
          key.startsWith('noise-e2ee-retry-v1:')
        )
          sessionStorage.removeItem(key);
    } catch {}
    await refreshSession();
    navigate('/login');
    toast('You’re signed out.');
  };
  let content;
  if (loading)
    content = (
      <main className="boot-page" tabIndex={-1}>
        <Brand />
        <div className="boot-lines" aria-label="Loading Noise" role="status">
          <span />
          <span />
          <span />
        </div>
        <p>Opening your workspace…</p>
      </main>
    );
  else if (loadError && hasOfflineVault) content = <OfflinePage onRetry={loadSession} />;
  else if (loadError)
    content = (
      <main className="fatal-page" tabIndex={-1}>
        <Brand />
        <h1>A little quiet. Too quiet.</h1>
        <ErrorNotice onRetry={loadSession}>{loadError}</ErrorNotice>
      </main>
    );
  else if (route.path === '/app' && session?.user)
    content = (
      <Suspense
        fallback={
          <main className="boot-page" role="status">
            <Brand />
            <p>Opening your conversations…</p>
          </main>
        }
      >
        <Workspace
          user={session.user}
          session={session}
          search={route.search}
          navigate={navigate}
          refreshSession={refreshSession}
          onLogout={logout}
          toast={toast}
        />
      </Suspense>
    );
  else if (route.path === '/login' || route.path === '/signup')
    content = (
      <Auth
        mode={route.path.slice(1)}
        navigate={navigate}
        limits={session?.limits || {}}
        invite={new URLSearchParams(route.search).get('invite')}
        onAuthenticated={async () => {
          await refreshSession();
          navigate('/app' + route.search);
        }}
      />
    );
  else content = <Landing user={session?.user} navigate={navigate} />;
  return (
    <Preferences.Provider
      value={{
        theme,
        setTheme,
        reduceMotion,
        setReduceMotion,
        effects,
        setEffects,
        readingSize,
        setReadingSize,
        contrast,
        setContrast,
        portable,
      }}
    >
      <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
        <MotionEnvironmentProvider>
          <a className="skip-link" href="#main-content">
            Skip to content
          </a>
          {content}
          <Toasts
            items={toasts}
            dismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))}
          />
        </MotionEnvironmentProvider>
      </MotionConfig>
    </Preferences.Provider>
  );
}
createRoot(document.getElementById('root')).render(
  <I18nProvider>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </I18nProvider>,
);
