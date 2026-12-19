"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Icon from "@/components/Icons";
import { confirmAction } from "@/components/ConfirmDialog";
import { askForEditAccess, useAccess } from "@/components/EditAccess";
import { getTeamData } from "@/lib/backendSync";
import { LEADS_EVENT, readLeads } from "@/lib/leads";
import {
  CHANNELS, REQUEST_PRIORITIES, REQUEST_STATUSES, SUPPORT_EVENT, channelLabel, duration, hoursBetween,
  readRequests, requestStatusLabel, withRequestTimes, writeRequests,
} from "@/lib/work";

const ago = (iso) => {
  if (!iso) return "";
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
};
const when = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
/** The signed-in person's name, for the updates they add (shown to the whole team). */
function myName() {
  try { const s = JSON.parse(window.localStorage.getItem("flowbase:settings") || "{}"); return `${s.firstName || ""} ${s.lastName || ""}`.trim() || s.email || "Team member"; } catch { return "Team member"; }
}
const blank = { subject: "", body: "", clientId: "", channel: "whatsapp", contactName: "", contactDetail: "", priority: "normal", owner: "" };

export default function SupportBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const { canEdit, canAdd, isViewer } = useAccess();
  const [requests, setRequests] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [team, setTeam] = useState([]);
  const [view, setView] = useState("open");
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState("");
  const openId = params.get("open");
  const clientFilter = params.get("client") || "";
  const selected = requests.find((r) => r.id === openId);

  useEffect(() => {
    const load = () => { setRequests(readRequests()); setAccounts(readLeads().filter((r) => !r.archived)); };
    load();
    const loadTeam = async () => { try { setTeam((await getTeamData()).filter((m) => !m.invitation && m.status === "Active")); } catch {} };
    loadTeam();
    const events = [SUPPORT_EVENT, LEADS_EVENT, "flowbase:records-ready", "storage"];
    events.forEach((e) => window.addEventListener(e, load));
    window.addEventListener("flowbase:team-updated", loadTeam);
    return () => { events.forEach((e) => window.removeEventListener(e, load)); window.removeEventListener("flowbase:team-updated", loadTeam); };
  }, []);
  useEffect(() => { if (params.get("new") === "1" && canAdd) setForm({ ...blank, clientId: clientFilter }); }, [params, clientFilter, canAdd]);

  const owners = useMemo(() => {
    const list = team.map((m) => (m.isCurrent ? "You" : m.name)).filter(Boolean);
    return list.length ? [...new Set(["You", ...list])] : ["You"];
  }, [team]);
  const save = (next) => { setRequests(next); writeRequests(next); };
  const mayChange = async (request) => {
    if (canEdit || (!isViewer && (!request.owner || request.owner === "You"))) return true;
    const message = await askForEditAccess("this request");
    if (message) setNotice(message);
    return false;
  };
  const change = async (request, patch, update) => {
    if (!(await mayChange(request))) return false;
    const me = myName();
    const updates = update ? [...(request.updates || []), { id: crypto.randomUUID(), at: new Date().toISOString(), by: me, ...update }] : request.updates;
    save(requests.map((r) => (r.id === request.id ? withRequestTimes({ ...r, ...patch, updates }) : r)));
    return true;
  };

  const submit = (event) => {
    event.preventDefault();
    if (!form.subject.trim()) return;
    const client = accounts.find((r) => String(r.id) === String(form.clientId));
    const now = new Date().toISOString();
    const created = { ...form, id: crypto.randomUUID(), subject: form.subject.trim(), client: client?.name || "", clientId: client?.id || "", contactName: form.contactName || client?.contact || "", contactDetail: form.contactDetail || client?.phone || client?.email || "", status: "open", updates: [], openedAt: now, firstResponseAt: null, resolvedAt: null, createdAt: now };
    save([created, ...requests]);
    setForm(null);
    router.push(`/support?open=${created.id}`);
  };

  const term = query.trim().toLowerCase();
  const inView = (r) => view === "all" || (view === "open" ? ["open", "in_progress"].includes(r.status) : r.status === view);
  const listed = requests
    .filter(inView)
    .filter((r) => !mine || r.owner === "You")
    .filter((r) => !clientFilter || r.clientId === clientFilter)
    .filter((r) => !term || `${r.subject} ${r.client} ${r.contactName} ${r.body}`.toLowerCase().includes(term))
    .sort((a, b) => (a.status === "resolved") - (b.status === "resolved") || ["urgent", "high", "normal", "low"].indexOf(a.priority) - ["urgent", "high", "normal", "low"].indexOf(b.priority) || String(b.openedAt).localeCompare(String(a.openedAt)));
  const monthAgo = Date.now() - 30 * 86400000;
  const answered = requests.filter((r) => r.firstResponseAt && new Date(r.openedAt) >= monthAgo);
  const avgFirst = answered.length ? answered.reduce((sum, r) => sum + hoursBetween(r.openedAt, r.firstResponseAt), 0) / answered.length : null;
  const weekAgo = Date.now() - 7 * 86400000;
  const counts = { open: requests.filter((r) => ["open", "in_progress"].includes(r.status)).length, waiting: requests.filter((r) => r.status === "waiting").length, resolved: requests.filter((r) => r.status === "resolved").length };
  const clientName = clientFilter ? accounts.find((r) => r.id === clientFilter)?.name : "";

  return <div className="tasks-page wm-page">
    {notice && <p className="workspace-notice workspace-toast" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></p>}
    <section className="tasks-heading panel"><div><h1>Support</h1><p>Requests from your clients and businesses, with who’s handling them and how fast.</p></div>
      <div className="tasks-heading-actions">
        <label className="tasks-top-search"><Icon name="search" size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search requests" aria-label="Search requests" /></label>
        {canAdd && <button type="button" className="tasks-add-button" onClick={() => setForm({ ...blank, clientId: clientFilter })}><Icon name="plus" size={16} />Log a request</button>}
      </div>
    </section>

    <section className="tasks-stats wm-stats">
      <button type="button" className="tasks-stat" style={{ "--task-stat-color": "#f28d77" }} onClick={() => setView("open")}><span>OPEN</span><strong>{counts.open}</strong><small>{requests.filter((r) => r.status === "open" && !r.firstResponseAt).length} not answered</small></button>
      <button type="button" className="tasks-stat" style={{ "--task-stat-color": "#f4bb4d" }} onClick={() => setView("waiting")}><span>WAITING ON CLIENT</span><strong>{counts.waiting}</strong><small>Paused</small></button>
      <article className="tasks-stat" style={{ "--task-stat-color": "#58c8f0" }}><span>AVG. FIRST RESPONSE</span><strong>{avgFirst === null ? "—" : duration(new Date(0).toISOString(), new Date(avgFirst * 3600000).toISOString())}</strong><small>Last 30 days</small></article>
      <button type="button" className="tasks-stat" style={{ "--task-stat-color": "#53d5aa" }} onClick={() => setView("resolved")}><span>RESOLVED THIS WEEK</span><strong>{requests.filter((r) => r.resolvedAt && new Date(r.resolvedAt) >= weekAgo).length}</strong><small>{counts.resolved} in all</small></button>
    </section>

    <section className="tasks-list-panel wm-list">
      <div className="tasks-toolbar">
        <div className="tasks-tabs" role="tablist" aria-label="Request status">
          {[["open", "Open", counts.open], ["waiting", "Waiting", counts.waiting], ["resolved", "Resolved", counts.resolved], ["all", "All", requests.length]].map(([value, label, n]) =>
            <button key={value} type="button" role="tab" aria-selected={view === value} className={view === value ? "active" : ""} onClick={() => setView(value)}>{label} <b>{n}</b></button>)}
        </div>
        <label className="wm-check"><input type="checkbox" checked={mine} onChange={() => setMine((v) => !v)} />Assigned to me</label>
        {clientFilter && <span className="wm-chip">For {clientName || "this record"} <Link href="/support" aria-label="Show all requests"><Icon name="close" size={12} /></Link></span>}
      </div>
      {listed.length ? <ul className="wm-requests">{listed.map((r) => {
        const waitingHours = !r.firstResponseAt && r.status !== "resolved" ? hoursBetween(r.openedAt, new Date().toISOString()) : null;
        return <li key={r.id}><Link href={`/support?open=${r.id}`} className={`wm-request ${r.status === "resolved" ? "is-resolved" : ""}`}>
          <span className={`wm-dot p-${r.priority}`} aria-hidden="true" />
          <span className="wm-request-main"><b>{r.subject}</b><small>{[r.client || r.contactName || "No client", channelLabel(r.channel), `opened ${ago(r.openedAt)}`].join(" · ")}</small></span>
          <span className={`wm-status r-${r.status}`}>{requestStatusLabel(r.status)}</span>
          <span className={`wm-response ${waitingHours !== null && waitingHours >= 24 ? "wm-late" : ""}`}>{r.firstResponseAt ? `Replied in ${duration(r.openedAt, r.firstResponseAt)}` : r.status === "resolved" ? "Resolved" : `No reply · ${duration(r.openedAt, new Date().toISOString())}`}</span>
          <span className="wm-avatar" title={r.owner || "Unassigned"}>{r.owner ? (r.owner === "You" ? "Y" : r.owner[0]) : "—"}</span>
        </Link></li>;
      })}</ul> : <div className="tasks-empty"><Icon name="help" size={26} /><p>{requests.length ? "No requests here." : "No support requests yet. Log one when a client asks for help, so it doesn’t get lost in a chat."}</p>{canAdd && <button type="button" onClick={() => setForm({ ...blank, clientId: clientFilter })}>Log a request</button>}</div>}
    </section>

    {selected && <RequestPanel request={selected} owners={owners} isViewer={isViewer} canEdit={canEdit} onClose={() => router.push(clientFilter ? `/support?client=${clientFilter}` : "/support")} change={change}
      onDelete={async () => {
        if (!canEdit) { const m = await askForEditAccess("this request"); if (m) setNotice(m); return; }
        if (!(await confirmAction({ title: "Delete this request?", message: `“${selected.subject}” will be removed for everyone. This cannot be undone.`, confirmLabel: "Delete request" }))) return;
        save(requests.filter((r) => r.id !== selected.id)); router.push("/support");
      }} />}

    {form && <div className="pipeline-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setForm(null); }}>
      <section className="pipeline-modal" role="dialog" aria-modal="true" aria-labelledby="request-form-title">
        <header><div><h2 id="request-form-title">Log a request</h2><p>Record what a client asked for, so someone owns it until it’s resolved.</p></div><button type="button" aria-label="Close" onClick={() => setForm(null)}><Icon name="close" size={18} /></button></header>
        <form onSubmit={submit}>
          <label>What do they need?<input required autoFocus maxLength={200} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Can’t log in to the booking page" /></label>
          <label>Client or business<select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}><option value="">Not linked to a record</option>{accounts.map((r) => <option key={r.id} value={r.id}>{r.name}{r.recordType === "business" ? " (business)" : r.recordType === "client" ? " (client)" : ""}</option>)}</select></label>
          <label>Details<textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="What they said, screenshots received, order numbers…" /></label>
          <div className="pipeline-modal-fields">
            <label>Came in by<select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>{CHANNELS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
            <label>Priority<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{REQUEST_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
          </div>
          <div className="pipeline-modal-fields">
            <label>Contact person<input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="From the record if empty" /></label>
            <label>Handled by<select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })}><option value="">Unassigned</option>{owners.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
          </div>
          <footer><button type="button" onClick={() => setForm(null)}>Cancel</button><button className="pipeline-add" type="submit"><Icon name="plus" size={15} />Log request</button></footer>
        </form>
      </section>
    </div>}
  </div>;
}

function RequestPanel({ request, owners, isViewer, canEdit, onClose, change, onDelete }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState("reply");
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const addUpdate = async (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    const patch = kind === "reply" && request.status === "open" ? { status: "in_progress" } : {};
    if (await change(request, patch, { kind, text: text.trim().slice(0, 2000) })) setText("");
  };
  const setStatus = (status) => change(request, { status }, { kind: "status", text: `Status: ${requestStatusLabel(status)}` });
  const response = request.firstResponseAt ? duration(request.openedAt, request.firstResponseAt) : null;
  return <div className="pipeline-modal-backdrop wm-drawer-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <aside className="wm-drawer" role="dialog" aria-modal="true" aria-labelledby="request-title">
      <header>
        <div><span className={`wm-status r-${request.status}`}>{requestStatusLabel(request.status)}</span><h2 id="request-title">{request.subject}</h2>
          <p>{request.clientId ? <Link href={`/leads?open=${request.clientId}`}>{request.client || "Open record"}</Link> : request.contactName || "No client"}{request.contactDetail ? ` · ${request.contactDetail}` : ""} · {channelLabel(request.channel)}</p></div>
        <button type="button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
      </header>
      <dl className="wm-facts">
        <div><dt>Opened</dt><dd>{when(request.openedAt)}</dd></div>
        <div><dt>First response</dt><dd>{response ? `${response} after opening` : "Not yet"}</dd></div>
        <div><dt>Resolved</dt><dd>{request.resolvedAt ? `${when(request.resolvedAt)} · took ${duration(request.openedAt, request.resolvedAt)}` : "Not yet"}</dd></div>
      </dl>
      <fieldset className="wm-controls" disabled={isViewer}>
        <label>Status<select value={request.status} onChange={(e) => setStatus(e.target.value)}>{REQUEST_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
        <label>Handled by<select value={request.owner || ""} onChange={(e) => change(request, { owner: e.target.value }, { kind: "status", text: e.target.value ? `Assigned to ${e.target.value}` : "Unassigned" })}><option value="">Unassigned</option>{[...new Set([request.owner, ...owners].filter(Boolean))].map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
        <label>Priority<select value={request.priority} onChange={(e) => change(request, { priority: e.target.value })}>{REQUEST_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
      </fieldset>
      {request.body && <p className="wm-body">{request.body}</p>}
      <ol className="wm-timeline" aria-label="Updates">
        <li className="k-opened"><b>Request logged</b><span>{when(request.openedAt)}</span></li>
        {(request.updates || []).map((u) => <li key={u.id} className={`k-${u.kind}`}><b>{u.kind === "reply" ? "Reply to client" : u.kind === "note" ? "Internal note" : "Update"}</b>{u.by && <em>{u.by === myName() ? "You" : u.by}</em>}<p>{u.text}</p><span>{when(u.at)}</span></li>)}
      </ol>
      {!isViewer && <form className="wm-composer" onSubmit={addUpdate}>
        <div className="wm-kind" role="radiogroup" aria-label="Type of update">
          <label className={kind === "reply" ? "on" : ""}><input type="radio" name="kind" checked={kind === "reply"} onChange={() => setKind("reply")} />Reply sent</label>
          <label className={kind === "note" ? "on" : ""}><input type="radio" name="kind" checked={kind === "note"} onChange={() => setKind("note")} />Internal note</label>
        </div>
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "reply" ? "What you told the client (by WhatsApp, phone or email)…" : "A note only your team sees…"} aria-label="Update" />
        <div className="wm-composer-actions">
          {request.status !== "resolved" ? <button type="button" className="wm-secondary" onClick={() => setStatus("resolved")}><Icon name="check" size={14} />Mark resolved</button> : <button type="button" className="wm-secondary" onClick={() => setStatus("in_progress")}>Reopen</button>}
          {canEdit && <button type="button" className="wm-secondary danger" onClick={onDelete}><Icon name="trash" size={14} />Delete</button>}
          <button type="submit" className="tasks-add-button">Add update</button>
        </div>
        <p className="form-hint">Replies aren’t sent from here: log what you told the client. The first reply sets the response time.</p>
      </form>}
    </aside>
  </div>;
}
