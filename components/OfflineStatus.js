"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icons";
import { flushOutbox, isOffline, OUTBOX_EVENT, outboxState, startOutbox } from "@/lib/offlineOutbox";

// A small bar at the bottom of the screen: offline, changes waiting, saving, all saved.
export default function OfflineStatus() {
  const [offline, setOffline] = useState(false);
  const [box, setBox] = useState({ pending: false, changes: 0 });
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    startOutbox();
    setOffline(isOffline());
    setBox(outboxState());
    let timer = null;
    const onBox = (event) => {
      const detail = event.detail || outboxState();
      setBox(detail);
      if (typeof detail.saving === "boolean") setSaving(detail.saving);
      if (detail.saving === false && !detail.pending) {
        setJustSaved(true);
        clearTimeout(timer);
        timer = setTimeout(() => setJustSaved(false), 4000);
      }
    };
    const goOffline = () => { setOffline(true); setJustSaved(false); };
    const goOnline = () => { setOffline(false); void flushOutbox(); };
    window.addEventListener(OUTBOX_EVENT, onBox);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => { clearTimeout(timer); window.removeEventListener(OUTBOX_EVENT, onBox); window.removeEventListener("offline", goOffline); window.removeEventListener("online", goOnline); };
  }, []);

  const count = box.changes || 0;
  const changes = `${count} ${count === 1 ? "change" : "changes"}`;
  let tone = "";
  let text = "";
  if (offline) {
    tone = "is-offline";
    text = box.pending
      ? `You're offline. ${changes} saved on this device will go to Flowbase when you're back online.`
      : "You're offline. You can keep working: changes are saved on this device until you're back online.";
  } else if (box.pending) {
    tone = "is-saving";
    text = saving ? `Back online. Saving ${changes}…` : `${changes} made offline still waiting to save.`;
  } else if (justSaved) {
    tone = "is-saved";
    text = "All changes saved.";
  }
  if (!text) return null;

  return (
    <div className={`offline-status ${tone}`} role="status" aria-live="polite">
      <Icon name={tone === "is-saved" ? "checkCircle" : tone === "is-offline" ? "globe" : "clock"} size={16} />
      <span>{text}</span>
      {tone === "is-saving" && !saving && <button type="button" onClick={() => void flushOutbox()}>Try now</button>}
    </div>
  );
}
