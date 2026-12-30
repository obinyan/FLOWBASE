"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/Icons";

// Helps people install Flowbase as an app on any device: phone, tablet or computer.
// - Chrome, Edge, Samsung Internet (Android, Windows, Mac, Linux): the browser's own install window,
//   caught early by PwaRegister. Where it hasn't fired yet, we show the menu steps instead.
// - iPhone / iPad: Share → Add to Home Screen.
// - Safari on a Mac: File → Add to Dock.
// - Firefox on a computer can't install web apps: we suggest Chrome or Edge.
// The dashboard card can be hidden for two weeks ("Not now") or switched off in Settings → Preferences.

const DISMISS_KEY = "flowbase:install-dismissed-until";
const REMINDER_KEY = "flowbase:install-reminder";
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;

const store = {
  get(key) { try { return window.localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { window.localStorage.setItem(key, value); } catch { /* private mode */ } },
};

function detectDevice() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Firefox\//.test(ua)) return "desktop-other";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return "mac-safari";
  if (/Chrome|Chromium|Edg\//.test(ua)) return "desktop";
  return "desktop-other";
}

function isInstalled() {
  return window.__flowbaseInstalled === true || window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

export function useInstallApp() {
  const [state, setState] = useState({ ready: false, installed: false, device: "desktop", canPrompt: false });

  useEffect(() => {
    const refresh = () => setState({ ready: true, installed: isInstalled(), device: detectDevice(), canPrompt: Boolean(window.__flowbaseInstallPrompt) });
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
    const accepted = choice?.outcome === "accepted";
    if (accepted) window.__flowbaseInstalled = true;
    setState((s) => ({ ...s, canPrompt: false, installed: accepted || s.installed }));
    // let every other install card and button on the page update too
    window.dispatchEvent(new Event("flowbase:install-available"));
    return accepted;
  };

  const supported = state.canPrompt || state.device !== "desktop-other";
  return { ...state, supported, install };
}

export function InstallSteps({ device }) {
  if (device === "ios") return (
    <ol className="install-steps">
      <li>Tap the <strong>Share</strong> button <span className="install-share" aria-hidden="true">⬆︎</span> in your browser.</li>
      <li>Choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
    </ol>
  );
  if (device === "android") return (
    <ol className="install-steps">
      <li>Open your browser menu <strong>⋮</strong>.</li>
      <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
    </ol>
  );
  if (device === "mac-safari") return (
    <ol className="install-steps">
      <li>In Safari's menu bar, open <strong>File</strong>.</li>
      <li>Choose <strong>Add to Dock</strong>, then click <strong>Add</strong>.</li>
    </ol>
  );
  if (device === "desktop") return (
    <ol className="install-steps">
      <li>Click the <strong>install icon</strong> <span className="install-share" aria-hidden="true">⊕</span> at the right end of the address bar.</li>
      <li>Or open the browser menu <strong>⋮</strong> or <strong>…</strong> and choose <strong>Install Flowbase</strong> (in Chrome it's under <strong>Cast, save and share</strong>; in Edge under <strong>Apps</strong>).</li>
    </ol>
  );
  return <p className="install-steps-note">This browser can't install apps. Open Flowbase in <strong>Chrome</strong> or <strong>Edge</strong> (or Safari on a Mac) to install it.</p>;
}

const deviceWord = (device) => (device === "desktop" || device === "mac-safari" || device === "desktop-other" ? "computer" : "home screen");

/* ---------------------------------------------------------------- dashboard card */
export function InstallBanner() {
  const app = useInstallApp();
  const [hidden, setHidden] = useState(true);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    if (!app.ready) return;
    const until = Number(store.get(DISMISS_KEY) || 0);
    const off = store.get(REMINDER_KEY) === "off";
    setHidden(app.installed || !app.supported || off || until > Date.now());
  }, [app.ready, app.installed, app.supported]);

  if (hidden) return null;

  const notNow = () => { store.set(DISMISS_KEY, String(Date.now() + TWO_WEEKS)); setHidden(true); };
  const onInstall = async () => {
    if (app.canPrompt) { if (await app.install()) setHidden(true); }
    else setShowSteps((v) => !v);
  };
  const onComputer = deviceWord(app.device) === "computer";

  return (
    <aside className={`install-banner ${onComputer ? "is-desktop" : ""}`} aria-label="Install Flowbase">
      <img src="/flowbase-icon-192.png" alt="" width="44" height="44" />
      <div className="install-banner-text">
        <strong>{onComputer ? "Install Flowbase on this computer" : "Add Flowbase to your home screen"}</strong>
        <span>{onComputer ? "Open it from your taskbar or dock in its own window, like an app." : "Open it in one tap, full-screen, like an app."}</span>
        {showSteps && <InstallSteps device={app.device} />}
      </div>
      <div className="install-banner-actions">
        <button type="button" className="install-primary" onClick={onInstall}>{app.canPrompt ? "Install" : showSteps ? "Hide steps" : "Show me how"}</button>
        <button type="button" className="install-later" onClick={notNow}>Not now</button>
      </div>
      <button type="button" className="install-close" aria-label="Hide for two weeks" onClick={notNow}><Icon name="close" size={16} /></button>
    </aside>
  );
}

/* ---------------------------------------------------------------- button with pop-up steps (sidebar, website) */
export function InstallButton({ variant = "sidebar", onDone }) {
  const app = useInstallApp();
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (wrap.current && !wrap.current.contains(event.target)) setOpen(false); };
    const esc = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!app.ready || app.installed || !app.supported) return null;

  const onClick = async () => {
    if (app.canPrompt) { if (await app.install()) onDone?.(); }
    else setOpen((v) => !v);
  };
  const label = variant === "site" ? "Get the app" : "Install app";

  return (
    <div className={`install-button-wrap is-${variant}`} ref={wrap}>
      {variant === "sidebar"
        ? <button type="button" className="nav-item small nav-install" onClick={onClick} aria-expanded={open}><Icon name="download" size={26} /><span>{label}</span></button>
        : <button type="button" className="site-link install-site-link" onClick={onClick} aria-expanded={open}>{label}</button>}
      {open && <div className="install-popover" role="dialog" aria-label="How to install Flowbase">
        <strong>Install Flowbase</strong>
        <InstallSteps device={app.device} />
      </div>}
    </div>
  );
}

/* ---------------------------------------------------------------- Settings → Preferences */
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
          <strong>Install the Flowbase app</strong>
          <small>{app.installed ? "Installed on this device. Open it from your home screen, taskbar or dock." : "Put Flowbase on your phone's home screen or your computer's taskbar or dock, and open it in one tap in its own window."}</small>
        </div>
      </div>
      {!app.installed && <div className="install-settings-actions">
        {app.supported
          ? <button type="button" className="settings-button" onClick={() => (app.canPrompt ? app.install() : setShowSteps((v) => !v))}>{app.canPrompt ? "Install Flowbase" : showSteps ? "Hide steps" : "How to install"}</button>
          : <InstallSteps device={app.device} />}
      </div>}
      {!app.installed && app.supported && showSteps && <InstallSteps device={app.device} />}
      <label className="install-toggle">
        <input type="checkbox" checked={reminder} onChange={toggleReminder} />
        <span><strong>Show the install reminder</strong><small>Shows a small "Install Flowbase" card on the dashboard until Flowbase is installed on that device.</small></span>
      </label>
    </div>
  );
}
