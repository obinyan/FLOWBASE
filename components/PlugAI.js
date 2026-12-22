"use client";
// Plug AI: a small card at the bottom of the side panel that opens a chat panel.
// Plug AI isn't switched on yet, so every question gets an honest "not open yet" reply
// (the same wording the PlugNet website uses). When Plug AI goes live, answer() is the
// only place that needs to change.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PLUG_AI_URL } from "@/lib/config";

const SUGGESTIONS = [
  "Which leads should I follow up today?",
  "How much have clients paid this month?",
  "Which deals are close to closing?",
];
const NOT_OPEN = "Thanks for asking! Plug AI isn't open yet, so I can't answer this one. It will be soon.";

export function Sparkle({ size = 16, color = "currentColor" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: "none" }}>
      <path d="M12 1.5C12.7 8 16 11.3 22.5 12C16 12.7 12.7 16 12 22.5C11.3 16 8 12.7 1.5 12C8 11.3 11.3 8 12 1.5Z" fill={color} />
    </svg>
  );
}

async function answer() {
  return NOT_OPEN;
}

export default function PlugAI() {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState([
    { from: "ai", text: "Hi, I'm Plug AI. Soon you'll be able to ask me about your leads, clients, tasks and payments in plain words." },
  ]);
  const opener = useRef(null);
  const input = useRef(null);
  const list = useRef(null);

  useEffect(() => {
    setReady(true);
    const show = () => setOpen(true);
    window.addEventListener("plugai:open", show);
    return () => window.removeEventListener("plugai:open", show);
  }, []);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => input.current?.focus(), 280);
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); };
  }, [open]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages, busy]);

  function close() {
    setOpen(false);
    if (opener.current?.offsetParent) opener.current.focus();
  }

  async function ask(q) {
    const question = q.trim();
    if (!question || busy) return;
    setText("");
    setMessages((m) => [...m, { from: "me", text: question }]);
    setBusy(true);
    await new Promise((r) => setTimeout(r, 700));
    const reply = await answer(question);
    setMessages((m) => [...m, { from: "ai", text: reply }]);
    setBusy(false);
  }

  const panel = (
    <>
      <div className={`plugai-scrim ${open ? "open" : ""}`} onClick={close} aria-hidden="true" />
      <section id="plugai-panel" className={`plugai-panel ${open ? "open" : ""}`} role="dialog" aria-modal="true" aria-labelledby="plugai-title" aria-hidden={!open} inert={!open}>
        <header className="plugai-head">
          <span className="plugai-badge"><Sparkle size={18} color="#0b0846" /></span>
          <div>
            <h2 id="plugai-title">Plug AI</h2>
            <span className="plugai-soon">Coming soon</span>
          </div>
          <button type="button" className="plugai-close" onClick={close} aria-label="Close Plug AI">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>
        <div className="plugai-list" ref={list} aria-live="polite">
          {messages.map((m, i) => <p key={i} className={`plugai-msg ${m.from}`}>{m.text}</p>)}
          {busy && <p className="plugai-msg ai plugai-typing" aria-label="Plug AI is typing"><i /><i /><i /></p>}
          {messages.length === 1 && (
            <div className="plugai-try">
              <span>Try asking</span>
              {SUGGESTIONS.map((s) => <button type="button" key={s} onClick={() => ask(s)}>{s}</button>)}
            </div>
          )}
        </div>
        <form className="plugai-form" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
          <label htmlFor="plugai-input" className="sr-only">Ask Plug AI</label>
          <input id="plugai-input" ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask Plug AI anything…" autoComplete="off" />
          <button type="submit" aria-label="Send" disabled={!text.trim() || busy}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
        <p className="plugai-foot">One Plug AI for Flowbase, PulseNet and A-set, with your PlugNet ID. <a href={PLUG_AI_URL} target="_blank" rel="noreferrer">Learn more</a></p>
      </section>
    </>
  );

  return (
    <>
      <div id="plugai-card" className="plugai-card">
        <div className="plugai-card-top"><Sparkle size={16} color="#c7ceff" /><b>Plug AI</b><span className="plugai-new">New</span></div>
        <button type="button" ref={opener} className="plugai-ask" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <span className="plugai-ask-text">Ask anything…</span>
          <span className="plugai-go" aria-hidden="true"><Sparkle size={13} color="#0b0846" /></span>
        </button>
      </div>
      {ready && createPortal(panel, document.body)}
    </>
  );
}
