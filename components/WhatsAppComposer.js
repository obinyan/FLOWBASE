"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/Icons";
import { ModalPortal } from "@/components/ConfirmDialog";
import { useAccess } from "@/components/EditAccess";
import { kindOf, KIND_LABEL, openLeadEditor } from "@/lib/leads";
import { MERGE_FIELDS, firstNameOf } from "@/lib/campaigns";
import { OPEN_WHATSAPP_EVENT, STARTERS, fillMessage, logWhatsAppActivity, rememberServerActivity, whatsappLink, whatsappNumber } from "@/lib/whatsapp";

const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ""));

export default function WhatsAppComposer() {
  const access = useAccess();
  const [record, setRecord] = useState(null);
  const [mode, setMode] = useState("open");
  const [text, setText] = useState("");
  const [logIt, setLogIt] = useState(true);
  const [template, setTemplate] = useState("");
  const [language, setLanguage] = useState("en");
  const [useFirstName, setUseFirstName] = useState(true);
  const [channel, setChannel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const textRef = useRef(null);

  useEffect(() => {
    const open = (event) => {
      setRecord(event.detail); setMode("open"); setText(STARTERS[0].text); setLogIt(true);
      setTemplate(""); setLanguage("en"); setUseFirstName(true); setError(""); setDone(""); setBusy(false);
      fetch("/api/campaigns/channels").then((r) => (r.ok ? r.json() : null)).then((data) => setChannel(data?.whatsapp || null)).catch(() => setChannel(null));
    };
    window.addEventListener(OPEN_WHATSAPP_EVENT, open);
    return () => window.removeEventListener(OPEN_WHATSAPP_EVENT, open);
  }, []);

  useEffect(() => {
    if (!record) return undefined;
    const onKey = (event) => { if (event.key === "Escape") setRecord(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [record]);

  if (!record) return null;
  const kind = kindOf(record);
  const number = whatsappNumber(record);
  const filled = fillMessage(text, record);
  const canLog = access.canAdd && isUuid(record.id);
  const close = () => setRecord(null);

  const insertToken = (token) => {
    const field = textRef.current;
    const start = field?.selectionStart ?? text.length; const end = field?.selectionEnd ?? text.length;
    setText(`${text.slice(0, start)}${token}${text.slice(end)}`);
    window.requestAnimationFrame(() => { if (field) { field.focus(); field.selectionStart = field.selectionEnd = start + token.length; } });
  };

  const openInWhatsApp = () => {
    if (!number) return;
    window.open(whatsappLink(number, filled), "_blank", "noopener,noreferrer");
    if (logIt && canLog) logWhatsAppActivity(record, { title: "WhatsApp message (opened in WhatsApp)", note: filled });
    setDone(logIt && canLog ? "WhatsApp opened with your message. Press send there. Saved to this record's history." : "WhatsApp opened with your message. Press send there.");
  };

  const sendFromFlowbase = async () => {
    setError(""); setBusy(true);
    try {
      const response = await fetch("/api/whatsapp/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId: record.id, template, language, useFirstName }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.error) { setError(result.error || "The message could not be sent."); return; }
      rememberServerActivity(record, { id: result.activityId, createdAt: result.createdAt, title: "WhatsApp sent from Flowbase", note: `Template ${template} to +${result.to || number}` });
      setDone("Sent from your business WhatsApp number and saved to this record's history.");
    } finally { setBusy(false); }
  };

  return <ModalPortal><div className="pipeline-modal-backdrop add-lead-backdrop whatsapp-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <section className="pipeline-modal add-lead-modal whatsapp-modal" role="dialog" aria-modal="true" aria-labelledby="whatsapp-title">
      <header><div><h2 id="whatsapp-title">WhatsApp {record.name}</h2><p>{KIND_LABEL[kind]}{record.contactName || (record.contact && record.contact !== "New contact") ? ` · ${record.contactName || record.contact}` : ""}{number ? ` · +${number}` : ""}</p></div><button type="button" aria-label="Close" onClick={close}><Icon name="close" size={18} /></button></header>

      {!number ? <div className="whatsapp-body"><p className="whatsapp-empty">{record.phone ? `"${record.phone}" doesn't look like a phone number WhatsApp can use.` : "This record has no phone number yet."} Add one (for example 0803 123 4567 or +234 803 123 4567) and try again.</p>
        <footer className="whatsapp-footer"><button type="button" onClick={close}>Close</button>{access.canAdd && <button type="button" className="pipeline-add" onClick={() => { close(); openLeadEditor(record); }}><Icon name="pencil" size={14} />Add phone number</button>}</footer></div>

      : done ? <div className="whatsapp-body"><p className="whatsapp-done" role="status"><Icon name="checkCircle" size={18} />{done}</p>
        <footer className="whatsapp-footer"><button type="button" onClick={() => { setDone(""); setError(""); }}>Write another</button><button type="button" className="pipeline-add" onClick={close}>Done</button></footer></div>

      : <div className="whatsapp-body">
        <div className="campaign-segment whatsapp-modes" role="tablist" aria-label="How to send">
          <button type="button" role="tab" aria-selected={mode === "open"} className={mode === "open" ? "active" : ""} onClick={() => { setMode("open"); setError(""); }}>Open in WhatsApp</button>
          <button type="button" role="tab" aria-selected={mode === "send"} className={mode === "send" ? "active" : ""} onClick={() => { setMode("send"); setError(""); }}>Send from Flowbase<i className={channel?.ready ? "on" : ""} /></button>
        </div>

        {mode === "open" ? <>
          <p className="campaign-help">Opens WhatsApp on your phone or computer with this message typed in. You press send there, from your own WhatsApp.</p>
          <div className="whatsapp-starters" aria-label="Starting points">{STARTERS.map((s) => <button key={s.id} type="button" className={text === s.text ? "active" : ""} onClick={() => setText(s.text)}>{s.label}</button>)}</div>
          <label className="campaign-field">Message<textarea ref={textRef} rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} /></label>
          <div className="campaign-tokens"><small>Add:</small>{MERGE_FIELDS.map((f) => <button key={f.token} type="button" title={f.hint} onClick={() => insertToken(f.token)}>{f.label}</button>)}</div>
          <div className="whatsapp-preview"><small>{record.name} will see</small><div className="campaign-preview-bubble whatsapp">{filled || "Your message"}</div></div>
          {record.marketingOptOut && <p className="campaign-help warn">This person asked not to get campaigns. A one-to-one message is fine if they'd expect it.</p>}
          {canLog && <label className="campaign-toggle"><input type="checkbox" checked={logIt} onChange={(e) => setLogIt(e.target.checked)} />Save this message to the record's history</label>}
          <footer className="whatsapp-footer"><button type="button" onClick={close}>Cancel</button><button type="button" className="pipeline-add" disabled={!filled.trim()} onClick={openInWhatsApp}><Icon name="forward" size={14} />Open WhatsApp</button></footer>
        </> : <>
          <p className="campaign-help">Sends from your business WhatsApp number. WhatsApp only lets a business start a chat with a <b>template</b> approved in your Meta WhatsApp Manager, so type its name exactly.</p>
          {!channel?.ready && <p className="campaign-help warn">WhatsApp sending isn't connected yet{access.isAdmin && channel?.missing?.length ? ` (add ${channel.missing.join(" and ")} in Vercel)` : ""}. Use "Open in WhatsApp" until then.</p>}
          <div className="campaign-two"><label className="campaign-field">Template name<input value={template} onChange={(e) => setTemplate(e.target.value.replace(/\s+/g, "_").toLowerCase())} placeholder="e.g. payment_reminder" /></label>
            <label className="campaign-field">Language<select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="en">English (en)</option><option value="en_GB">English UK (en_GB)</option><option value="en_US">English US (en_US)</option><option value="fr">French (fr)</option><option value="ha">Hausa (ha)</option><option value="yo">Yoruba (yo)</option><option value="ig">Igbo (ig)</option></select></label></div>
          <label className="campaign-toggle"><input type="checkbox" checked={useFirstName} onChange={(e) => setUseFirstName(e.target.checked)} />The template's {"{{1}}"} is the contact's first name ({firstNameOf(record.contactName || record.contact) || "there"})</label>
          {!access.canAdd && <p className="campaign-help">Viewers can't send messages from Flowbase.</p>}
          {error && <p className="campaign-error" role="alert">{error}</p>}
          <footer className="whatsapp-footer"><button type="button" onClick={close}>Cancel</button><button type="button" className="pipeline-add" disabled={busy || !template || !channel?.ready || !access.canAdd || !isUuid(record.id)} onClick={sendFromFlowbase}><Icon name="forward" size={14} />{busy ? "Sending…" : "Send"}</button></footer>
        </>}
      </div>}
    </section>
  </div></ModalPortal>;
}
