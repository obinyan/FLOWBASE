"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icons";

// Helps people put Flowbase on their home screen.
// - Android / Chrome / Edge: uses the browser's own install prompt (caught early by PwaRegister).
// - iPhone / iPad: browsers there have no prompt, so we show the two taps instead.
// The phone banner can be hidden for two weeks ("Not now") or switched off in Settings → Preferences.

const DISMISS_KEY = "flowbase:install-dismissed-until";
const REMINDER_KEY = "flowbase:install-reminder";
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;

const store = {
  get(key) { try { return window.localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { window.localStorage.setItem(key, value); } catch { /* private mode */ } },
};

function detectPlatform() {
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

function isInstalled() {
  return window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

export function useInstallApp() {
  const [state, setState] = useState({ ready: false, installed: false, platform: "desktop", canPrompt: false });

  useEffect(() => {
    const refresh = () => setState({ ready: true, installed: isInstalled(), platform: detectPlatform(), canPrompt: Boolean(window.__flowbaseInstallPrompt) });
    refresh();
    window.addEventListener("flowbase:install-available", refresh);
    window.addEventListener("appinstalled", refresh);
    return () => {
      window.removeEventListener("flowbase:install-available", refresh);
      window.removeEventListener("appinstalled", refresh);
    };
  }, []);

  const install = async () => {
    const prompt = window.__flowbaseInstallPrompt;
    if (!prompt) return false;
    prompt.prompt();
    const choice = await prompt.userChoice.catch(() => null);
    window.__flowbaseInstallPrompt = null;
    setState((s) => ({ ...s, canPrompt: false, installed: choice?.outcome === "accepted" || s.installed }));
    return choice?.outcome === "accepted";
  };

  return { ...state, install };
}

function Steps({ platform }) {
  if (platform === "ios") {
    return (
      <ol className="install-steps">
        <li>Tap the <strong>Share</strong> button <span className="install-share" aria-hidden="true">⬆︎</span> in your browser bar.</li>
        <li>Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
      </ol>
    );
  }
  return (
    <ol className="install-steps">
      <li>Open your browser menu <strong>⋮</strong>.</li>
      <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
    </ol>
  );
}

export function InstallBanner() {
  const app = useInstallApp();
  const [hidden, setHidden] = useState(true);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    if (!app.ready) return;
    const until = Number(store.get(DISMISS_KEY) || 0);
    const off = store.get(REMINDER_KEY) === "off";
    setHidden(app.installed || app.platform === "desktop" || off || until > Date.now());
  }, [app.ready, app.installed, app.platform]);

  if (hidden) return null;

  const notNow = () => { store.set(DISMISS_KEY, String(Date.now() + TWO_WEEKS)); setHidden(true); };
  const onInstall = async () => {
    if (app.canPrompt) { if (await app.install()) setHidden(true); }
    else setShowSteps((v) => !v);
  };

  return (
    <aside className="install-banner" aria-label="Add Flowbase to your home screen">
      <img src="/flowbase-icon-192.png" alt="" width="44" height="44" />
      <div className="install-banner-text">
        <strong>Add Flowbase to your home screen</strong>
        <span>Open it in one tap, full-screen, like an app.</span>
        {showSteps && <Steps platform={app.platform} />}
      </div>
      <div className="install-banner-actions">
        <button type="button" className="install-primary" onClick={onInstall}>{app.canPrompt ? "Install" : showSteps ? "Hide steps" : "Show me how"}</button>
        <button type="button" className="install-later" onClick={notNow}>Not now</button>
      </div>
      <button type="button" className="install-close" aria-label="Hide for two weeks" onClick={notNow}><Icon name="close" size={16} /></button>
    </aside>
  );
}

export function InstallAppSettings() {
  const app = useInstallApp();
  const [reminder, setReminder] = useState(true);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => { setReminder(store.get(REMINDER_KEY) !== "off"); }, []);

  const toggleReminder = () => {
    const next = !reminder;
    setReminder(next);
    store.set(REMINDER_KEY, next ? "on" : "off");
    if (next) store.set(DISMISS_KEY, "0");
  };

  return (
    <div className="install-settings">
      <div className="install-settings-head">
        <img src="/flowbase-icon-192.png" alt="" width="40" height="40" />
        <div>
          <strong>Flowbase on your phone</strong>
          <small>{app.installed ? "Installed on this device. Open it from your home screen." : "Add Flowbase to your home screen and open it in one tap, full-screen, like an app."}</small>
        </div>
      </div>
      {!app.installed && <div className="install-settings-actions">
        <button type="button" className="settings-button" onClick={() => (app.canPrompt ? app.install() : setShowSteps((v) => !v))}>{app.canPrompt ? "Install Flowbase" : showSteps ? "Hide steps" : "How to install"}</button>
      </div>}
      {!app.installed && showSteps && <Steps platform={app.platform === "desktop" ? "android" : app.platform} />}
      <label className="install-toggle">
        <input type="checkbox" checked={reminder} onChange={toggleReminder} />
        <span><strong>Remind me on my phone</strong><small>Shows a small "Add to home screen" card on the dashboard until Flowbase is installed.</small></span>
      </label>
    </div>
  );
}
