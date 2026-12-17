"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "@/components/Icons";
import { ModalPortal } from "@/components/ConfirmDialog";
import { useAccess } from "@/components/EditAccess";
import { createClient } from "@/lib/supabase/client";
import { ensureWorkspace } from "@/lib/workspace";
import { DEFAULT_SCHEDULE, WEEKDAYS, describeSchedule, nextRunAt, scheduleFromRow, scheduleToRow } from "@/lib/reportSchedule";

const fmtWhen = (date, timeZone) => {
  try { return new Date(date).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone }); }
  catch { return new Date(date).toLocaleString(); }
};
const SECTIONS = [["sales", "Sales", "New leads, deals won, conversion, open pipeline"], ["payments", "Payments", "Received, expected and overdue"], ["tasks", "Tasks", "Completed, overdue, due in the next 7 days"], ["work", "Work and team", "Work logged on clients and businesses, who did what, messages sent"]];

export default function ReportScheduleModal({ open, onClose }) {
  const access = useAccess();
  const clientRef = useRef(null);
  const db = useCallback(() => (clientRef.current ||= createClient()), []);
  const [loading, setLoading] = useState(true);
  const [workspace, setWorkspace] = useState(null);
  const [userId, setUserId] = useState(null);
  const [members, setMembers] = useState([]);
  const [schedule, setSchedule] = useState(DEFAULT_SCHEDULE);
  const [saved, setSaved] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState({ type: "", text: "" });

  const load = useCallback(async () => {
    setLoading(true); setMessage({ type: "", text: "" }); setPreview(null);
    try {
      const id = await ensureWorkspace();
      const [{ data: ws }, { data: auth }, { data: row, error: rowError }, { data: memberRows }] = await Promise.all([
        db().from("workspaces").select("id, name, timezone").eq("id", id).maybeSingle(),
        db().auth.getUser(),
        db().from("report_schedules").select("*").eq("workspace_id", id).maybeSingle(),
        db().from("workspace_members").select("user_id, role, status").eq("workspace_id", id),
      ]);
      const ids = (memberRows || []).filter((m) => m.status === "active").map((m) => m.user_id);
      const { data: profiles } = ids.length ? await db().from("profiles").select("id, first_name, last_name, email, weekly_digest").in("id", ids) : { data: [] };
      const byId = new Map((profiles || []).map((p) => [p.id, p]));
      const me = auth?.user?.id || null;
      setWorkspace(ws); setUserId(me);
      setMembers((memberRows || []).filter((m) => m.status === "active").map((m) => { const p = byId.get(m.user_id) || {}; return { id: m.user_id, role: m.role, name: `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.email || "Team member", email: p.email || "", optedOut: p.weekly_digest === false }; }));
      const current = row ? scheduleFromRow(row) : { ...DEFAULT_SCHEDULE, include: { ...DEFAULT_SCHEDULE.include }, recipients: me ? [me] : [] };
      setSchedule(current); setSaved(row ? current : null);
      if (rowError && /report_schedules/.test(rowError.message || "")) setMessage({ type: "error", text: "Scheduled reports aren't set up in the database yet. Run the report schedules SQL file in Supabase." });
    } catch (error) { setMessage({ type: "error", text: error.message || "Could not load the schedule." }); }
    finally { setLoading(false); }
  }, [db]);

  useEffect(() => { if (open) load(); }, [open, load]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const canEdit = access.isAdmin;
  const zone = workspace?.timezone || "UTC";
  const next = schedule.enabled ? nextRunAt(schedule, zone, new Date()) : null;
  const change = (patch) => { setSchedule((s) => ({ ...s, ...patch })); setPreview(null); };
  const toggleRecipient = (id) => change({ recipients: schedule.recipients.includes(id) ? schedule.recipients.filter((r) => r !== id) : [...schedule.recipients, id] });
  const reachable = members.filter((m) => schedule.recipients.includes(m.id) && !m.optedOut && m.email);

  const save = async () => {
    if (schedule.enabled && !reachable.length) { setMessage({ type: "error", text: "Choose at least one person who can receive it." }); return; }
    setBusy("save"); setMessage({ type: "", text: "" });
    const row = { workspace_id: workspace.id, ...scheduleToRow(schedule, next ? next.toISOString() : null), updated_by: userId, last_error: null };
    const { data, error } = await db().from("report_schedules").upsert(row, { onConflict: "workspace_id" }).select("*").maybeSingle();
    setBusy("");
    if (error || !data) { setMessage({ type: "error", text: error?.message || "The schedule could not be saved." }); return; }
    const fresh = scheduleFromRow(data); setSchedule(fresh); setSaved(fresh);
    setMessage({ type: "ok", text: fresh.enabled ? `Saved. Next report: ${fmtWhen(fresh.nextRunAt, zone)}.` : "Saved. Scheduled reports are off." });
  };

  const runPreview = async () => {
    setBusy("preview"); setMessage({ type: "", text: "" });
    try {
      const response = await fetch("/api/reports/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId: workspace.id, schedule }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.error) setMessage({ type: "error", text: result.error || "The preview could not be made." });
      else setPreview(result);
    } finally { setBusy(""); }
  };

  const sendTest = async () => {
    setBusy("test"); setMessage({ type: "", text: "" });
    try {
      const response = await fetch("/api/reports/send-test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId: workspace.id, schedule }) });
      const result = await response.json().catch(() => ({}));
      setMessage(!response.ok || result.error ? { type: "error", text: result.error || "The test could not be sent." } : { type: "ok", text: `Test report sent to ${result.to}.` });
    } finally { setBusy(""); }
  };

  return <ModalPortal><div className="pipeline-modal-backdrop add-lead-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="pipeline-modal add-lead-modal report-schedule-modal" role="dialog" aria-modal="true" aria-labelledby="report-schedule-title">
      <header><div><h2 id="report-schedule-title">Scheduled reports</h2><p>A summary of sales, payments, tasks and the work your team did, emailed to them.</p></div><button type="button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button></header>
      {loading ? <p className="workspace-muted">Loading…</p> : <div className="report-schedule-body">
        {!canEdit && <p className="campaign-help">{saved?.enabled ? describeSchedule(saved) : "Scheduled reports are off for this workspace."} Only owners and admins can change this. You can stop getting these emails yourself in Settings → Notifications.</p>}

        <label className="campaign-toggle report-schedule-switch"><input type="checkbox" checked={schedule.enabled} disabled={!canEdit} onChange={(e) => change({ enabled: e.target.checked })} /><span><b>Send scheduled reports</b><small>{schedule.enabled ? describeSchedule(schedule) : "Off"}</small></span></label>

        <fieldset className="campaign-block" disabled={!canEdit}><legend>When</legend>
          <div className="campaign-segment" role="radiogroup" aria-label="How often">{[["weekly", "Weekly"], ["monthly", "Monthly"]].map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={schedule.frequency === value} className={schedule.frequency === value ? "active" : ""} onClick={() => change({ frequency: value })}>{label}</button>)}</div>
          <div className="campaign-two">
            {schedule.frequency === "weekly"
              ? <label className="campaign-field">Day<select value={schedule.weekday} onChange={(e) => change({ weekday: Number(e.target.value) })}>{WEEKDAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></label>
              : <label className="campaign-field">Day of the month<select value={schedule.monthDay} onChange={(e) => change({ monthDay: Number(e.target.value) })}>{Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select></label>}
            <label className="campaign-field">Time<select value={schedule.sendHour} onChange={(e) => change({ sendHour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>)}</select></label>
          </div>
          <small className="campaign-help">Times are in the workspace time zone ({zone}). Reports go out within 30 minutes of the time.{schedule.enabled && next ? ` Next: ${fmtWhen(next, zone)}.` : ""}</small>
        </fieldset>

        <fieldset className="campaign-block" disabled={!canEdit}><legend>Who gets it</legend>
          <ul className="report-recipients">{members.map((m) => <li key={m.id}><label><input type="checkbox" checked={schedule.recipients.includes(m.id)} onChange={() => toggleRecipient(m.id)} /><span><b>{m.name}{m.id === userId ? " (you)" : ""}</b><small>{[m.role, m.email, m.optedOut ? "turned scheduled reports off" : ""].filter(Boolean).join(" · ")}</small></span></label></li>)}</ul>
        </fieldset>

        <fieldset className="campaign-block" disabled={!canEdit}><legend>What's in it</legend>
          <div className="report-sections">{SECTIONS.map(([key, label, hint]) => <label key={key} className="campaign-toggle"><input type="checkbox" checked={schedule.include[key]} onChange={(e) => change({ include: { ...schedule.include, [key]: e.target.checked } })} /><span><b>{label}</b><small>{hint}</small></span></label>)}</div>
        </fieldset>

        {saved?.lastSentAt && <small className="campaign-help">Last sent {fmtWhen(saved.lastSentAt, zone)}.</small>}
        {saved?.lastError && <p className="campaign-error">Last attempt: {saved.lastError}</p>}
        {message.text && <p className={message.type === "error" ? "campaign-error" : "campaign-notice"} role={message.type === "error" ? "alert" : "status"}>{message.text}</p>}

        {preview && <div className="report-preview"><small>Subject: {preview.subject}</small><iframe title="Report email preview" srcDoc={preview.html} sandbox="" /></div>}

        <footer className="whatsapp-footer">
          <button type="button" onClick={runPreview} disabled={Boolean(busy)}>{busy === "preview" ? "Making preview…" : preview ? "Refresh preview" : "Preview email"}</button>
          {canEdit && <button type="button" onClick={sendTest} disabled={Boolean(busy)}>{busy === "test" ? "Sending…" : "Send a test to me"}</button>}
          {canEdit && <button type="button" className="pipeline-add" onClick={save} disabled={Boolean(busy)}>{busy === "save" ? "Saving…" : "Save schedule"}</button>}
        </footer>
      </div>}
    </section>
  </div></ModalPortal>;
}
