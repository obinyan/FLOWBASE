"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icons";

const OPEN_EVENT = "flowbase:confirm-open";

/**
 * Ask the user to confirm something in a styled pop-up.
 *   const ok = await confirmAction({ title: "Delete payment?", message: "...", confirmLabel: "Delete", tone: "danger" });
 * Resolves true when confirmed, false when cancelled.
 */
export function confirmAction(options = {}) {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (!window.__flowbaseConfirmHost) {
    // Fallback if the host is not mounted (e.g. on a public page).
    return Promise.resolve(window.confirm(options.message || options.title || "Are you sure?"));
  }
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { ...options, resolve } }));
  });
}

/**
 * Ask the user to pick one of several answers.
 *   const kind = await chooseAction({ title, message, choices: [{ value: "client", label: "Client" }, ...] });
 * Resolves the chosen value, or false when cancelled.
 */
export function chooseAction(options = {}) {
  return confirmAction({ tone: "neutral", ...options, choices: options.choices || [] });
}

export function ConfirmHost() {
  const [request, setRequest] = useState(null);
  const confirmRef = useRef(null);

  useEffect(() => {
    window.__flowbaseConfirmHost = true;
    const open = (event) => setRequest((current) => {
      current?.resolve(false);
      return event.detail;
    });
    window.addEventListener(OPEN_EVENT, open);
    // Keep small menus on screen: if a menu would run past the bottom, open it upwards instead.
    const placeMenus = () => window.requestAnimationFrame(() => {
      document.querySelectorAll(".pipeline-popover:not(.open-up)").forEach((menu) => {
        const rect = menu.getBoundingClientRect();
        const anchor = menu.parentElement?.getBoundingClientRect();
        if (rect.height && rect.bottom > window.innerHeight - 8 && anchor && anchor.top - rect.height - 10 > 0) menu.classList.add("open-up");
      });
    });
    document.addEventListener("click", placeMenus, true);
    return () => { window.__flowbaseConfirmHost = false; window.removeEventListener(OPEN_EVENT, open); document.removeEventListener("click", placeMenus, true); };
  }, []);

  useEffect(() => {
    if (!request) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") { event.stopPropagation(); finish(false); }
    };
    window.addEventListener("keydown", onKey, true);
    window.setTimeout(() => confirmRef.current?.focus(), 30);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const finish = (answer) => {
    request?.resolve(answer);
    setRequest(null);
  };

  if (!request || typeof document === "undefined") return null;
  const danger = request.tone !== "neutral";
  return createPortal(<div className="pipeline-modal-backdrop confirm-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && finish(false)}>
    <section className={`pipeline-modal confirm-modal${danger ? " is-danger" : ""}`} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
      <div className="confirm-icon"><Icon name={danger ? "trash" : "check"} size={18} /></div>
      <h2 id="confirm-title">{request.title || "Are you sure?"}</h2>
      {request.message && <p id="confirm-message">{request.message}</p>}
      {request.choices?.length ? <footer className="confirm-choices">
        <button type="button" onClick={() => finish(false)}>{request.cancelLabel || "Cancel"}</button>
        {request.choices.map((choice, index) => <button type="button" key={choice.value} ref={index === 0 ? confirmRef : undefined} className="pipeline-add" onClick={() => finish(choice.value)}>{choice.label}</button>)}
      </footer> : <footer>
        <button type="button" onClick={() => finish(false)}>{request.cancelLabel || "Cancel"}</button>
        <button type="button" ref={confirmRef} className={danger ? "confirm-danger" : "pipeline-add"} onClick={() => finish(true)}>{request.confirmLabel || "Confirm"}</button>
      </footer>}
    </section>
  </div>, document.body);
}

/** Render a modal straight into <body> so it is never trapped inside a scrolling or blurred panel. */
export function ModalPortal({ children }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready) return null;
  return createPortal(children, document.body);
}
