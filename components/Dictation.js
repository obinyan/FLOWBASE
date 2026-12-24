"use client";

// Speak instead of type, in any text box in Flowbase.
// When a text box (or an input marked data-dictate) has focus, a small microphone button appears in
// its corner. Tap it and speak: the words go in where the cursor is, and keep going through pauses
// until you tap stop or leave the box. Say "full stop", "comma", "question mark", "new line" or
// "new paragraph" for punctuation.
// Uses the speech recognition built into the browser (Chrome, Edge, Android Chrome; Safari partly).
// No account or payment needed. In Chrome the audio is turned into text by Google. Where the browser
// has no speech recognition, the button doesn't appear.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const SPOKEN = [
  [/\s*\b(new paragraph)\b\s*/gi, "\n\n"],
  [/\s*\b(new line|next line)\b\s*/gi, "\n"],
  [/\s*\b(full stop|period)\b/gi, "."],
  [/\s*\bcomma\b/gi, ","],
  [/\s*\bquestion mark\b/gi, "?"],
  [/\s*\bexclamation mark\b/gi, "!"],
  [/\s*\bcolon\b/gi, ":"],
];

function getRecognizer() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

const isTarget = (el) => el && ((el.tagName === "TEXTAREA" && !el.readOnly && !el.disabled && !el.hasAttribute("data-no-dictate")) || (el.tagName === "INPUT" && el.hasAttribute("data-dictate") && !el.readOnly && !el.disabled));

/** Writes into a React-controlled field so React sees the change. */
function setFieldValue(el, value) {
  const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Turns spoken punctuation into marks and capitalises the start of sentences. */
export function tidy(spoken, before) {
  let t = spoken.trim();
  for (const [re, mark] of SPOKEN) t = t.replace(re, mark);
  t = t.replace(/\s+([.,?!:])/g, "$1").replace(/([.?!])(?=[^\s\n])/g, "$1 ").replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n");
  const startOfSentence = !before.trim() || /[.?!:\n]\s*$/.test(before);
  t = t.replace(/([.?!]\s+|\n)([a-z])/g, (m, p, c) => p + c.toUpperCase());
  if (startOfSentence) t = t.replace(/^([a-z])/, (c) => c.toUpperCase());
  if (!t) return "";
  const needsSpace = before && !/[\s\n]$/.test(before) && !/^[.,?!:\n]/.test(t);
  return (needsSpace ? " " : "") + t;
}

export default function Dictation() {
  const [field, setField] = useState(null);       // the text box that has focus
  const [box, setBox] = useState(null);           // where to draw the button
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState("");     // words still being recognised
  const [note, setNote] = useState("");
  const rec = useRef(null);
  const want = useRef(false);                     // keep listening through pauses until stopped
  const target = useRef(null);
  const lang = useRef("en-NG");
  const supported = typeof window !== "undefined" && Boolean(getRecognizer());

  const place = useCallback((el) => {
    if (!el || !document.contains(el)) { setBox(null); return; }
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 24) { setBox(null); return; }
    setBox({ top: r.bottom - 40, left: r.right - 40 });
  }, []);

  const stop = useCallback(() => {
    want.current = false;
    try { rec.current?.stop(); } catch { /* already stopped */ }
    setListening(false); setHearing("");
  }, []);

  const start = useCallback(() => {
    const Recognition = getRecognizer(); const el = target.current;
    if (!Recognition || !el) return;
    setNote("");
    const r = new Recognition();
    r.lang = lang.current; r.continuous = true; r.interimResults = true;
    r.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          const el2 = target.current; if (!el2) continue;
          const pos = el2.selectionStart ?? el2.value.length; const end = el2.selectionEnd ?? pos;
          const before = el2.value.slice(0, pos);
          const add = tidy(res[0].transcript, before);
          if (!add) continue;
          const max = el2.maxLength > 0 ? el2.maxLength : Infinity;
          const next = (before + add + el2.value.slice(end)).slice(0, max);
          setFieldValue(el2, next);
          const caret = Math.min(before.length + add.length, next.length);
          requestAnimationFrame(() => { try { el2.setSelectionRange(caret, caret); } catch { /* inputs without selection */ } });
        } else interim += res[0].transcript;
      }
      setHearing(interim.trim());
    };
    r.onerror = (e) => {
      if (e.error === "language-not-supported" && lang.current !== "en-US") { lang.current = "en-US"; return; }
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { want.current = false; setNote("Allow the microphone for this site to dictate."); }
      else if (e.error === "audio-capture") { want.current = false; setNote("No microphone found."); }
      else if (e.error === "network") { want.current = false; setNote("Dictation needs an internet connection."); }
    };
    r.onend = () => {
      if (want.current && target.current && document.contains(target.current)) { try { r.start(); return; } catch { /* fall through */ } }
      setListening(false); setHearing("");
    };
    rec.current = r; want.current = true;
    try { r.start(); setListening(true); } catch { want.current = false; setListening(false); }
  }, []);

  // Follow focus: show the button for the focused text box; stop listening when focus leaves it.
  useEffect(() => {
    if (!supported) return;
    const onIn = (e) => { if (isTarget(e.target)) { if (target.current !== e.target) { stop(); target.current?.classList.remove("dictate-field"); } target.current = e.target; e.target.classList.add("dictate-field"); setField(e.target); place(e.target); } };
    const onOut = (e) => {
      if (e.target !== target.current) return;
      setTimeout(() => {
        const active = document.activeElement;
        if (active && active.closest && active.closest(".dictate-btn")) return;
        if (active === target.current) return;
        stop(); target.current?.classList.remove("dictate-field"); target.current = null; setField(null); setBox(null); setNote("");
      }, 120);
    };
    const onMove = () => place(target.current);
    document.addEventListener("focusin", onIn); document.addEventListener("focusout", onOut);
    window.addEventListener("scroll", onMove, true); window.addEventListener("resize", onMove);
    const ro = new ResizeObserver(onMove);
    if (target.current) ro.observe(target.current);
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut); window.removeEventListener("scroll", onMove, true); window.removeEventListener("resize", onMove); ro.disconnect(); };
  }, [supported, place, stop, field]);

  useEffect(() => () => { want.current = false; try { rec.current?.abort(); } catch { /* ignore */ } }, []);

  if (!supported || !field || !box) return null;
  return createPortal(<div id="dictate-root" className="dictate" style={{ top: box.top, left: box.left }}>
    {(listening && hearing) || note ? <span className={`dictate-hint${note ? " warn" : ""}`} role="status">{note || hearing}</span> : null}
    <button type="button" className={`dictate-btn${listening ? " on" : ""}`}
      aria-label={listening ? "Stop dictation" : "Dictate: speak instead of typing"} aria-pressed={listening}
      title={listening ? "Stop dictation" : "Dictate (speak instead of typing)"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { if (listening) stop(); else { target.current?.focus(); start(); } }}>
      {listening
        ? <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" /></svg>
        : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
    </button>
  </div>, document.body);
}
