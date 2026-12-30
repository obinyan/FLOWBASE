"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icons";
import { createClient } from "@/lib/supabase/client";
import { isDemoActive } from "@/lib/supabase/demo";

// Settings → Notifications: turn on notifications on this phone or computer, and send a test.
// Works in Chrome, Edge, Firefox and Safari on computers and Android. On iPhone and iPad,
// Apple only allows it once Flowbase is added to the home screen (iOS 16.4 or later).

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

function keyToBytes(base64) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function deviceName() {
  const ua = navigator.userAgent || "";
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Computer";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

function readState() {
  if (typeof window === "undefined") return "checking";
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return ios && !installed ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "ready";
}

export default function DeviceNotifications() {
  const [state, setState] = useState("checking");
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const s = readState();
    setState(s);
    if (s !== "ready") return;
    navigator.serviceWorker.getRegistration().then((reg) => reg?.pushManager.getSubscription()).then((sub) => setOn(Boolean(sub) && Notification.permission === "granted")).catch(() => {});
  }, []);

  const turnOn = async () => {
    setBusy(true); setMessage("");
    try {
      if (isDemoActive()) throw new Error("Notifications on your devices work in your own workspace, not in the demo.");
      if (!PUBLIC_KEY) throw new Error("Notifications aren't set up on the server yet.");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "ready"); throw new Error("Notifications weren't allowed on this device."); }
      const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(PUBLIC_KEY) }));
      const json = sub.toJSON();
      const { error } = await createClient().rpc("save_push_subscription", { p_endpoint: json.endpoint, p_p256dh: json.keys.p256dh, p_auth: json.keys.auth, p_device: deviceName() });
      if (error) throw new Error("Couldn't save this device. Please try again.");
      setOn(true);
      setMessage("Notifications are on for this device.");
    } catch (error) {
      setMessage(error.message);
    } finally { setBusy(false); }
  };

  const turnOff = async () => {
    setBusy(true); setMessage("");
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await createClient().rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setOn(false);
      setMessage("Notifications are off for this device.");
    } catch { setMessage("Couldn't turn notifications off. Please try again."); }
    finally { setBusy(false); }
  };

  const sendTest = async () => {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/push/test", { method: "POST" });
      const body = await response.json().catch(() => ({}));
      setMessage(response.ok ? "Test sent. It should appear in a few seconds." : body.error || "The test couldn't be sent.");
    } finally { setBusy(false); }
  };

  const note = {
    "ios-install": "On iPhone and iPad, first add Flowbase to your home screen (Share → Add to Home Screen), open it from there, then turn this on.",
    unsupported: "This browser can't show notifications. Use Chrome, Edge, Firefox or Safari.",
    blocked: "Notifications are blocked for Flowbase in this browser. Allow them in the browser's site settings (the icon next to the address), then come back.",
  }[state];

  return (
    <div className="settings-row device-notify">
      <span className="settings-row-icon"><Icon name="bellOn" size={17} /></span>
      <span className="settings-row-copy">
        <strong>Notifications on this device</strong>
        <small>Reminders, assignments and updates on this phone or computer, even when Flowbase is closed.</small>
        {note && <small className="device-notify-note">{note}</small>}
        {message && <small className="device-notify-msg" role="status">{message}</small>}
        {on && <span className="device-notify-actions"><button type="button" className="settings-text-button" disabled={busy} onClick={sendTest}>Send a test</button></span>}
      </span>
      {state === "ready" && <button type="button" className={on ? "settings-button subtle" : "settings-button"} disabled={busy} onClick={on ? turnOff : turnOn}>{on ? "Turn off" : "Turn on"}</button>}
    </div>
  );
}
