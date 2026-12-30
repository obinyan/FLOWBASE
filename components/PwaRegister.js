"use client";

import { useEffect } from "react";

// Registers the service worker so Flowbase can be installed on phones and computers.
export default function PwaRegister() {
  useEffect(() => {
    // Keep the browser's install prompt so the "Install" buttons can show it later.
    const onPrompt = (event) => {
      event.preventDefault();
      window.__flowbaseInstallPrompt = event;
      window.dispatchEvent(new Event("flowbase:install-available"));
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", () => { window.__flowbaseInstallPrompt = null; window.__flowbaseInstalled = true; });
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  return null;
}
