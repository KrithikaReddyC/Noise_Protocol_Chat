'use client';

import React, { useContext, useEffect, useState } from 'react';
import { Check, Download, MonitorSmartphone, WifiOff } from 'lucide-react';
import { Preferences } from './preferences';
import { Button, Dialog } from './ui';

export function usePortableApp() {
  const [prompt, setPrompt] = useState(null),
    [installed, setInstalled] = useState(false),
    [offlineReady, setOfflineReady] = useState(false);
  useEffect(() => {
    const media = matchMedia('(display-mode: standalone)');
    const sync = () => setInstalled(media.matches || Boolean(navigator.standalone));
    const ready = (event) => {
      event.preventDefault();
      setPrompt(event);
    };
    const complete = () => {
      setInstalled(true);
      setPrompt(null);
    };
    sync();
    media.addEventListener('change', sync);
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', complete);
    let active = true;
    if ('serviceWorker' in navigator)
      navigator.serviceWorker
        .register('/service-worker.js', { scope: '/' })
        .then(() => navigator.serviceWorker.ready)
        .then(() => {
          if (active) setOfflineReady(true);
        })
        .catch(() => {});
    return () => {
      active = false;
      media.removeEventListener('change', sync);
      window.removeEventListener('beforeinstallprompt', ready);
      window.removeEventListener('appinstalled', complete);
    };
  }, []);
  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setPrompt(null);
  }
  return { available: Boolean(prompt), installed, offlineReady, install };
}
export function InstallDialog({ onClose }) {
  const { portable } = useContext(Preferences),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function install() {
    setBusy(true);
    try {
      await portable.install();
    } catch {
      setError('Use your browser’s install menu to add Noise.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="A place on your device"
      description="Use Noise in its own window, on desktop or phone."
      className="install-dialog"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {portable.available && !portable.installed && (
            <Button icon={Download} loading={busy} onClick={install}>
              Install Noise
            </Button>
          )}
        </>
      }
    >
      <div className="install-intro">
        <MonitorSmartphone size={35} />
        <p>
          {portable.installed
            ? 'Noise is running as an installed app.'
            : 'Your browser can add a shortcut or install this workspace when supported.'}
        </p>
      </div>
      <ol className="install-steps">
        <li>
          <strong>Desktop</strong>
          <span>
            Open your browser menu and choose “Install Noise” or “Install this page as an app” when
            available.
          </span>
        </li>
        <li>
          <strong>iPhone / iPad</strong>
          <span>Open this page in Safari. Tap Share, then Add to Home Screen.</span>
        </li>
        <li>
          <strong>Android</strong>
          <span>Open the browser menu and choose Install app or Add to Home screen.</span>
        </li>
      </ol>
      <div className="install-offline">
        {portable.offlineReady ? <Check size={17} /> : <WifiOff size={17} />}
        <p>
          <strong>
            {portable.offlineReady
              ? 'Offline recovery is ready.'
              : 'A connection is needed for the workspace.'}
          </strong>
          <span>
            The offline page helps you reconnect. Messages, files, and account data are never stored
            in the service-worker cache.
          </span>
        </p>
      </div>
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}
