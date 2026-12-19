"use client";

import { useEffect, useMemo, useState } from "react";
import Icon from "@/components/Icons";
import { confirmAction } from "@/components/ConfirmDialog";
import { useAccess } from "@/components/EditAccess";
import { getCurrentWorkspace, getTeamData, reloadAutomations } from "@/lib/backendSync";
import { createClient } from "@/lib/supabase/client";
import {
  ACTIONS, AUTOMATIONS_EVENT, TEMPLATES, TRIGGERS, describeRule, readAutomationRuns, readAutomations, writeAutomations,
} from "@/lib/work";

const when = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const blankRule = { name: "", trigger: "lead_won", conditions: {}, action: "create_task", config: { title: "Kick-off call with {name}", due_in_days: 1, priority: "high", assign: "record_owner" }, enabled: true };

export default function AutomationsBoard() {
  const { isAdmin } = useAccess();
  const [rules, setRules] = useState([]);
  const [runs, setRuns] = useState([]);
  const [stages, setStages] = useState([]);
  const [team, setTeam] = useState([]);
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = () => { setRules(readAutomations()); setRuns(readAutomationRuns()); };
    load();
    void reloadAutomations();
    window.addEventListener(AUTOMATIONS_EVENT, load);
    window.addEventListener("flowbase:records-ready", load);
    (async () => {
      try { setTeam((await getTeamData()).filter((m) => !m.invitation && m.status === "Active")); } catch {}
      try {
        const ws = await getCurrentWorkspace();
        const { data } = await createClient().from("pipeline_stages").select("id,name,position").eq("workspace_id", ws?.id).order("position");
        setStages(data || []);
      } catch {}
    })();
    return () => { window.removeEventListener(AUTOMATIONS_EVENT, load); window.removeEventListener("flowbase:records-ready", load); };
  }, []);

  const stageNames = useMemo(() => Object.fromEntries(stages.map((s) => [s.id, s.name])), [stages]);
  const ruleNames = useMemo(() => Object.fromEntries(rules.map((r) => [r.id, r.name])), [rules]);
  const save = (next) => { setRules(next); writeAutomations(next); };
  const unused = TEMPLATES.filter((t) => !rules.some((r) => r.trigger === t.trigger && r.action === t.action));

  const submit = (event) => {
    event.preventDefault();
    setError("");
    if (!form.name.trim()) return setError("Give the automation a name.");
    if (form.action === "create_task" && !String(form.config.title || "").trim()) return setError("Give the task a title.");
    const clean = { ...form, name: form.name.trim().slice(0, 120) };
    if (form.id) save(rules.map((r) => (r.id === form.id ? { ...r, ...clean } : r)));
    else save([...rules, { ...clean, id: crypto.randomUUID(), runCount: 0, lastRunAt: null, createdAt: new Date().toISOString() }]);
    setForm(null);
  };
  const toggle = (rule) => save(rules.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r)));
  const remove = async (rule) => {
    if (!(await confirmAction({ title: "Delete this automation?", message: `“${rule.name}” will stop running for everyone. Tasks and notifications it already made stay.`, confirmLabel: "Delete automation" }))) return;
    save(rules.filter((r) => r.id !== rule.id));
  };
  const addTemplate = (t) => save([...rules, { id: crypto.randomUUID(), name: t.name, trigger: t.trigger, conditions: t.conditions, action: t.action, config: t.config, enabled: true, runCount: 0, lastRunAt: null, createdAt: new Date().toISOString() }]);

  const timeTrigger = (trigger) => TRIGGERS.find((t) => t.value === trigger)?.time;
  const setTrigger = (trigger) => setForm((f) => ({ ...f, trigger, conditions: trigger === "follow_up_overdue" || trigger === "task_overdue" ? { days: 1 } : trigger === "request_no_reply" ? { hours: 24 } : {} }));
  const setAction = (action) => setForm((f) => ({ ...f, action, config: action === "create_task" ? { title: "Follow up with {name}", due_in_days: 1, priority: "medium", assign: "record_owner" } : {} }));

  return <div className="tasks-page wm-page">
    <section className="tasks-heading panel"><div><h1>Automations</h1><p>Simple “when this happens, do that” rules for your team.</p></div>
      <div className="tasks-heading-actions">{isAdmin && <button type="button" className="tasks-add-button" onClick={() => { setError(""); setForm({ ...blankRule }); }}><Icon name="plus" size={16} />New automation</button>}</div>
    </section>
    <p className="wm-banner"><Icon name="shield" size={16} />Automations only create tasks and notifications for your own team. They never message clients. {isAdmin ? "Rules about time (overdue follow-ups and tasks, unanswered requests) are checked every half hour." : "Only owners and admins can add or change automations."}</p>

    <section className="tasks-list-panel wm-list">
      <div className="tasks-toolbar"><h2 className="wm-section-title">Your automations <b>{rules.length}</b></h2></div>
      {rules.length ? <ul className="wm-rules">{rules.map((rule) => <li key={rule.id} className={`wm-rule ${rule.enabled ? "" : "is-paused"}`}>
        <label className="wm-switch" title={rule.enabled ? "On" : "Paused"}><input type="checkbox" role="switch" checked={rule.enabled} disabled={!isAdmin} onChange={() => toggle(rule)} aria-label={`${rule.enabled ? "Pause" : "Turn on"} ${rule.name}`} /><span /></label>
        <div className="wm-rule-main"><b>{rule.name}</b><p>{describeRule(rule, stageNames)}</p><small>{rule.enabled ? "On" : "Paused"} · ran {rule.runCount || 0} time{rule.runCount === 1 ? "" : "s"}{rule.lastRunAt ? ` · last ${when(rule.lastRunAt)}` : ""}</small></div>
        {isAdmin && <div className="wm-rule-actions"><button type="button" onClick={() => { setError(""); setForm({ ...rule, conditions: { ...rule.conditions }, config: { ...rule.config } }); }}>Edit</button><button type="button" className="danger" aria-label={`Delete ${rule.name}`} onClick={() => remove(rule)}><Icon name="trash" size={14} /></button></div>}
      </li>)}</ul> : <div className="tasks-empty"><Icon name="clock" size={26} /><p>No automations yet. Start with one of the ideas below.</p></div>}
    </section>

    {isAdmin && unused.length > 0 && <section className="tasks-list-panel wm-list">
      <div className="tasks-toolbar"><h2 className="wm-section-title">Ideas to start with</h2></div>
      <ul className="wm-templates">{unused.map((t) => <li key={t.name}><div><b>{t.name}</b><p>{describeRule(t, stageNames)}</p></div><button type="button" className="wm-secondary" onClick={() => addTemplate(t)}><Icon name="plus" size={13} />Add</button></li>)}</ul>
    </section>}

    <section className="tasks-list-panel wm-list">
      <div className="tasks-toolbar"><h2 className="wm-section-title">What they did recently</h2></div>
      {runs.length ? <ol className="wm-runs">{runs.slice(0, 30).map((run) => <li key={run.id}><span>{when(run.ranAt)}</span><b>{ruleNames[run.automationId] || "Automation"}</b><p>{run.summary}</p></li>)}</ol> : <p className="wm-empty-line">Nothing yet. When a rule runs, it shows up here.</p>}
    </section>

    {form && <div className="pipeline-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setForm(null); }}>
      <section className="pipeline-modal wm-rule-modal" role="dialog" aria-modal="true" aria-labelledby="rule-title">
        <header><div><h2 id="rule-title">{form.id ? "Edit automation" : "New automation"}</h2><p>{describeRule(form, stageNames)}</p></div><button type="button" aria-label="Close" onClick={() => setForm(null)}><Icon name="close" size={18} /></button></header>
        <form onSubmit={submit}>
          <label>Name<input required autoFocus maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Kick-off task when a lead is won" /></label>
          <fieldset className="wm-step"><legend>When</legend>
            <label>This happens<select value={form.trigger} onChange={(e) => setTrigger(e.target.value)}>{TRIGGERS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
            {form.trigger === "stage_changed" && <label>Stage<select value={form.conditions.stage_id || ""} onChange={(e) => setForm({ ...form, conditions: e.target.value ? { stage_id: e.target.value } : {} })}><option value="">Any stage</option>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
            {(form.trigger === "follow_up_overdue" || form.trigger === "task_overdue") && <label>Days overdue<input type="number" min={0} max={60} value={form.conditions.days ?? 1} onChange={(e) => setForm({ ...form, conditions: { days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) } })} /></label>}
            {form.trigger === "request_no_reply" && <label>Hours without a reply<input type="number" min={1} max={720} value={form.conditions.hours ?? 24} onChange={(e) => setForm({ ...form, conditions: { hours: Math.max(1, Math.min(720, Number(e.target.value) || 24)) } })} /></label>}
            {timeTrigger(form.trigger) && <p className="form-hint">Checked every half hour. Each item is handled once per due date.</p>}
          </fieldset>
          <fieldset className="wm-step"><legend>Then</legend>
            <label>Do this<select value={form.action} onChange={(e) => setAction(e.target.value)}>{ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select></label>
            {form.action === "create_task" && <>
              <label>Task title<input maxLength={200} value={form.config.title || ""} onChange={(e) => setForm({ ...form, config: { ...form.config, title: e.target.value } })} placeholder="Follow up with {name}" /></label>
              <p className="form-hint">{"{name}"} becomes the lead, client, task or request it’s about.</p>
              <div className="pipeline-modal-fields">
                <label>Due in (days)<input type="number" min={0} max={365} value={form.config.due_in_days ?? 1} onChange={(e) => setForm({ ...form, config: { ...form.config, due_in_days: Math.max(0, Math.min(365, Number(e.target.value) || 0)) } })} /></label>
                <label>Priority<select value={form.config.priority || "medium"} onChange={(e) => setForm({ ...form, config: { ...form.config, priority: e.target.value } })}><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
              </div>
              <label>Assign to<select value={form.config.assign === "member" ? form.config.member_id || "" : "record_owner"} onChange={(e) => setForm({ ...form, config: e.target.value === "record_owner" ? { ...form.config, assign: "record_owner", member_id: undefined } : { ...form.config, assign: "member", member_id: e.target.value } })}><option value="record_owner">Whoever owns the record</option>{team.map((m) => <option key={m.userId || m.id} value={m.userId || m.id}>{m.isCurrent ? "You" : m.name}</option>)}</select></label>
            </>}
          </fieldset>
          <label className="wm-check"><input type="checkbox" checked={form.enabled} onChange={() => setForm({ ...form, enabled: !form.enabled })} />Turned on</label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <footer><button type="button" onClick={() => setForm(null)}>Cancel</button><button className="pipeline-add" type="submit"><Icon name="check" size={15} />{form.id ? "Save changes" : "Create automation"}</button></footer>
        </form>
      </section>
    </div>}
  </div>;
}
