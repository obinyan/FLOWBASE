"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "@/components/Icons";
import { confirmAction } from "@/components/ConfirmDialog";
import { useAccess } from "@/components/EditAccess";
import { createClient } from "@/lib/supabase/client";
import { ensureWorkspace } from "@/lib/workspace";
import { LEADS_EVENT, readLeads } from "@/lib/leads";
import {
  CHANNELS, KINDS, MERGE_FIELDS, STATUS_LABEL, DEFAULT_AUDIENCE, buildAudience, campaignFromRow, campaignProblems,
  campaignToRow, normaliseAudience, personFromUi, personalise, skippedTotal, smsParts,
} from "@/lib/campaigns";

const BLANK = { id: null, name: "", channel: "email", subject: "", body: "", whatsappTemplate: "", whatsappLanguage: "en", whatsappFirstName: true, audience: DEFAULT_AUDIENCE, status: "draft" };
const DEFAULT_STAGES = ["New", "Contacted", "Qualified", "Proposal"];
const DEFAULT_SOURCES = ["Website", "Instagram", "TikTok", "LinkedIn", "Facebook", "WhatsApp", "Email", "Phone", "Referral", "Event", "Other"];

const when = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const toLocalInput = (date) => { const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function skippedText(skipped, channel) {
  const parts = [];
  if (skipped.noAddress) parts.push(`${skipped.noAddress} ${skipped.noAddress === 1 ? "has" : "have"} no ${CHANNELS[channel].addressLabel}`);
  if (skipped.optedOut) parts.push(`${skipped.optedOut} asked not to get campaigns`);
  if (skipped.duplicate) parts.push(`${skipped.duplicate} ${skipped.duplicate === 1 ? "shares" : "share"} an address with someone else`);
  return parts.join(", ");
}

function audienceSummary(audience) {
  const a = normaliseAudience(audience);
  if (a.pick) return plural(a.ids.length, "chosen person", "chosen people");
  const kinds = KINDS.filter((k) => a.kinds.includes(k.value)).map((k) => k.label);
  const bits = [kinds.length === 3 ? "Everyone" : kinds.join(", ")];
  if (a.stages.length && a.kinds.includes("lead")) bits.push(`leads at ${a.stages.join(", ")}`);
  if (a.sources.length) bits.push(`from ${a.sources.join(", ")}`);
  if (a.priorityOnly) bits.push("priority only");
  return bits.join(" · ");
}

export default function CampaignsBoard() {
  // Connect only in the browser (never while the page is pre-built on the server).
  const clientRef = useRef(null);
  const db = useCallback(() => (clientRef.current ||= createClient()), []);
  const access = useAccess();
  const [workspaceId, setWorkspaceId] = useState(null);
  const [userId, setUserId] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [channels, setChannels] = useState(null);
  const [leads, setLeads] = useState([]);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [recipientFilter, setRecipientFilter] = useState("all");
  const [progress, setProgress] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pickerSearch, setPickerSearch] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const bodyRef = useRef(null);

  const load = useCallback(async () => {
    const ws = await ensureWorkspace();
    if (!ws) return;
    setWorkspaceId(ws);
    const { data, error: loadError } = await db().from("campaigns").select("*").eq("workspace_id", ws).order("created_at", { ascending: false });
    if (loadError) setError(loadError.message.includes("campaigns") ? "Campaigns are not set up in the database yet. Run the campaigns SQL file in Supabase." : loadError.message);
    else setCampaigns((data || []).map(campaignFromRow));
    setLoaded(true);
  }, [db]);

  useEffect(() => {
    load();
    db().auth.getUser().then(({ data }) => setUserId(data?.user?.id || null));
    fetch("/api/campaigns/channels").then((r) => (r.ok ? r.json() : null)).then(setChannels).catch(() => setChannels(null));
    const readPeople = () => setLeads(readLeads());
    readPeople();
    window.addEventListener(LEADS_EVENT, readPeople);
    const channel = db().channel(`campaigns-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "campaigns" }, () => load())
      .subscribe();
    return () => { window.removeEventListener(LEADS_EVENT, readPeople); db().removeChannel?.(channel); channel.unsubscribe?.(); };
  }, [db, load]);

  // keep the open results view in step with the list
  useEffect(() => {
    if (!viewing) return;
    const fresh = campaigns.find((c) => c.id === viewing.id);
    if (fresh && fresh.updatedAt !== viewing.updatedAt) setViewing(fresh);
  }, [campaigns, viewing]);

  const loadRecipients = useCallback(async (campaignId) => {
    const { data } = await db().from("campaign_recipients").select("*").eq("campaign_id", campaignId).order("created_at").limit(2000);
    setRecipients(data || []);
  }, [db]);

  useEffect(() => { if (viewing?.id) loadRecipients(viewing.id); }, [viewing?.id, viewing?.sent, viewing?.failed, loadRecipients]);

  const people = useMemo(() => leads.map(personFromUi), [leads]);
  const stageOptions = useMemo(() => [...new Set([...DEFAULT_STAGES, ...leads.map((l) => l.stage).filter((s) => s && s !== "Won")])], [leads]);
  const sourceOptions = useMemo(() => [...new Set([...DEFAULT_SOURCES, ...leads.map((l) => l.source).filter(Boolean)])], [leads]);
  const audience = useMemo(() => (editing ? buildAudience(people, editing.audience, editing.channel) : null), [people, editing]);

  const canWrite = access.canAdd;
  const canChange = (campaign) => access.isAdmin || access.canEdit || (campaign.createdBy && campaign.createdBy === userId && campaign.status === "draft");
  const channelReady = (channel) => Boolean(channels?.[channel]?.ready);

  const flash = (text) => { setNotice(text); setError(""); window.clearTimeout(flash.timer); flash.timer = window.setTimeout(() => setNotice(""), 4000); };

  // ---------------------------------------------------------------- editor
  const startNew = () => { setEditing({ ...BLANK, audience: { ...DEFAULT_AUDIENCE } }); setViewing(null); setError(""); setScheduleAt(""); };
  const openCampaign = (campaign) => {
    setError("");
    if (campaign.status === "draft" && canChange(campaign)) { setEditing({ ...campaign }); setViewing(null); setScheduleAt(""); }
    else { setViewing(campaign); setEditing(null); setRecipientFilter("all"); }
  };
  const change = (patch) => setEditing((current) => ({ ...current, ...patch }));
  const changeAudience = (patch) => setEditing((current) => ({ ...current, audience: normaliseAudience({ ...current.audience, ...patch }) }));
  const toggleIn = (list, value) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

  const insertToken = (token) => {
    const field = bodyRef.current;
    const text = editing.body || "";
    if (!field) return change({ body: `${text}${token}` });
    const start = field.selectionStart ?? text.length; const end = field.selectionEnd ?? text.length;
    change({ body: `${text.slice(0, start)}${token}${text.slice(end)}` });
    window.requestAnimationFrame(() => { field.focus(); field.selectionStart = field.selectionEnd = start + token.length; });
  };

  const save = async (campaign = editing, { quiet = false } = {}) => {
    setError("");
    const row = campaignToRow(campaign);
    if (campaign.id) {
      const { data, error: saveError } = await db().from("campaigns").update(row).eq("id", campaign.id).select("*").maybeSingle();
      if (saveError || !data) { setError(saveError?.message || "The campaign could not be saved."); return null; }
      const saved = campaignFromRow(data);
      setCampaigns((list) => list.map((c) => (c.id === saved.id ? saved : c)));
      setEditing((current) => (current ? { ...current, id: saved.id } : current));
      if (!quiet) flash("Draft saved.");
      return saved;
    }
    const { data, error: saveError } = await db().from("campaigns").insert({ ...row, workspace_id: workspaceId, created_by: userId, status: "draft" }).select("*").maybeSingle();
    if (saveError || !data) { setError(saveError?.message || "The campaign could not be saved."); return null; }
    const saved = campaignFromRow(data);
    setCampaigns((list) => [saved, ...list.filter((c) => c.id !== saved.id)]);
    setEditing((current) => (current ? { ...current, id: saved.id, createdBy: saved.createdBy } : current));
    if (!quiet) flash("Draft saved.");
    return saved;
  };

  const problemsNow = editing ? campaignProblems(editing) : [];

  const runSend = async (campaignId, first = "start") => {
    let action = first; let result = null;
    setProgress({ id: campaignId, sent: 0, failed: 0, total: 0 });
    for (let round = 0; round < 400; round += 1) {
      const response = await fetch("/api/campaigns/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaignId, action }) });
      result = await response.json().catch(() => ({}));
      if (!response.ok || result.error) { setProgress(null); setError(result.error || "The campaign could not be sent."); await load(); return null; }
      setProgress({ id: campaignId, sent: result.sent || 0, failed: result.failed || 0, total: result.total || 0 });
      if (result.done) break;
      action = "continue";
      if (result.preparing) await new Promise((resolve) => setTimeout(resolve, 800));
    }
    setProgress(null);
    await load();
    return result;
  };

  const sendNow = async () => {
    if (problemsNow.length) { setError(problemsNow[0]); return; }
    if (!audience.recipients.length) { setError(`No one in this audience has a ${CHANNELS[editing.channel].addressLabel}.`); return; }
    const count = audience.recipients.length;
    const ok = await confirmAction({
      title: `Send to ${plural(count, "person", "people")} now?`,
      message: `"${editing.name || "Untitled campaign"}" goes out by ${CHANNELS[editing.channel].label} straight away. This cannot be undone.`,
      confirmLabel: "Send now", tone: "neutral",
    });
    if (!ok) return;
    const saved = await save(editing, { quiet: true });
    if (!saved) return;
    setEditing(null); setViewing(saved);
    const result = await runSend(saved.id);
    if (result) flash(result.failed ? `Sent to ${result.sent}. ${result.failed} could not be sent; see the list below.` : `Sent to ${plural(result.sent, "person", "people")}.`);
  };

  const schedule = async () => {
    if (problemsNow.length) { setError(problemsNow[0]); return; }
    const at = scheduleAt ? new Date(scheduleAt) : null;
    if (!at || Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60000) { setError("Choose a time at least a minute from now."); return; }
    const saved = await save(editing, { quiet: true });
    if (!saved) return;
    const { data, error: scheduleError } = await db().from("campaigns").update({ status: "scheduled", scheduled_at: at.toISOString(), sent_by: userId }).eq("id", saved.id).select("*").maybeSingle();
    if (scheduleError || !data) { setError(scheduleError?.message || "The campaign could not be scheduled."); return; }
    const scheduled = campaignFromRow(data);
    setCampaigns((list) => list.map((c) => (c.id === scheduled.id ? scheduled : c)));
    setEditing(null); setViewing(scheduled);
    flash(`Scheduled for ${when(scheduled.scheduledAt)}.`);
  };

  const unschedule = async (campaign) => {
    const { data, error: updateError } = await db().from("campaigns").update({ status: "draft", scheduled_at: null }).eq("id", campaign.id).select("*").maybeSingle();
    if (updateError || !data) { setError(updateError?.message || "Could not cancel the schedule."); return; }
    const draft = campaignFromRow(data);
    setCampaigns((list) => list.map((c) => (c.id === draft.id ? draft : c)));
    setViewing(null); setEditing(draft); flash("Schedule cancelled. The campaign is a draft again.");
  };

  const duplicate = async (campaign) => {
    const copy = { ...campaign, id: null, name: `Copy of ${campaign.name}`.slice(0, 120), status: "draft" };
    setViewing(null);
    setEditing(copy);
    const saved = await save(copy, { quiet: true });
    if (saved) flash("Copied as a new draft.");
  };

  const remove = async (campaign) => {
    const ok = await confirmAction({ title: `Delete ${campaign.name}?`, message: campaign.status === "draft" ? "The draft will be deleted." : "The campaign and its list of who it went to will be deleted. Messages already sent stay sent.", confirmLabel: "Delete campaign" });
    if (!ok) return;
    const { error: deleteError } = await db().from("campaigns").delete().eq("id", campaign.id);
    if (deleteError) { setError(deleteError.message); return; }
    setCampaigns((list) => list.filter((c) => c.id !== campaign.id));
    setEditing(null); setViewing(null); flash("Campaign deleted.");
  };

  // ---------------------------------------------------------------- pieces
  const channelCards = (
    <section className="campaign-channels" aria-label="Sending channels">
      {Object.entries(CHANNELS).map(([key, meta]) => {
        const status = channels?.[key];
        return <article key={key} className={status?.ready ? "ready" : ""}>
          <span className="campaign-channel-icon"><Icon name={key === "email" ? "mail" : key === "sms" ? "note" : "link"} size={16} /></span>
          <div><b>{meta.label}</b><small>{status?.demo ? "Demo: sending is pretend" : status?.ready ? `Connected through ${meta.provider}` : channels ? `Not connected · ${meta.provider}` : "Checking…"}</small>
            {!status?.ready && status?.missing?.length && access.isAdmin ? <small className="campaign-missing">Add in Vercel: {status.missing.join(", ")}</small> : null}</div>
          <i>{status?.ready ? "Ready" : "Off"}</i>
        </article>;
      })}
    </section>
  );

  const progressBar = (campaign) => {
    const live = progress?.id === campaign.id ? progress : null;
    const total = Math.max(live?.total || campaign.total || 0, 0);
    const done = (live ? live.sent + live.failed : campaign.sent + campaign.failed) || 0;
    const percent = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return <div className="campaign-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }} /><small>{total ? `${done} of ${total} sent` : "Preparing the list…"}</small></div>;
  };

  // ---------------------------------------------------------------- views
  const header = (
    <section className="workspace-heading panel"><div><span className="workspace-eyebrow">REACH OUT</span><h1>Campaigns</h1><p>Send one message by email, SMS or WhatsApp to the people you choose.</p></div>
      <div className="workspace-heading-actions">{(editing || viewing) && <button type="button" className="workspace-action secondary" onClick={() => { setEditing(null); setViewing(null); setError(""); }}><Icon name="back" size={14} />All campaigns</button>}
        {canWrite && !editing && <button type="button" className="workspace-action" onClick={startNew}><Icon name="plus" size={15} />New campaign</button>}</div></section>
  );

  const messages = <>{notice && <p className="campaign-notice" role="status">{notice}</p>}{error && <p className="campaign-error" role="alert">{error}</p>}</>;

  if (editing) {
    const meta = CHANNELS[editing.channel];
    const a = editing.audience;
    const sample = audience.recipients[0] || { name: "Greenleaf Logistics", contact: "Ibrahim Musa" };
    const sms = smsParts(editing.body);
    const picked = new Set(a.ids);
    const pickList = people.filter((p) => !p.archived && (!pickerSearch || `${p.name} ${p.contact} ${p.email} ${p.phone}`.toLowerCase().includes(pickerSearch.toLowerCase()))).slice(0, 60);
    const ready = channelReady(editing.channel);
    return <div className="workspace-page campaigns-page">{header}{messages}
      <section className="workspace-panel campaign-editor">
        <header className="campaign-editor-head"><div><h2>{editing.id ? "Edit campaign" : "New campaign"}</h2><p>Saved as a draft until you send or schedule it.</p></div></header>
        <div className="campaign-grid">
          <div className="campaign-main">
            <label className="campaign-field">Campaign name<input value={editing.name} onChange={(e) => change({ name: e.target.value })} placeholder="e.g. December offer for clients" maxLength={120} /></label>
            <div className="campaign-field"><span>Send by</span><div className="campaign-segment" role="radiogroup" aria-label="Channel">
              {Object.entries(CHANNELS).map(([key, item]) => <button key={key} type="button" role="radio" aria-checked={editing.channel === key} className={editing.channel === key ? "active" : ""} onClick={() => change({ channel: key })}>{item.label}<i className={channelReady(key) ? "on" : ""} aria-label={channelReady(key) ? "connected" : "not connected"} /></button>)}
            </div></div>

            <fieldset className="campaign-block"><legend>Who gets it</legend>
              <div className="campaign-mode"><button type="button" className={!a.pick ? "active" : ""} aria-pressed={!a.pick} onClick={() => changeAudience({ pick: false, ids: [] })}>A group</button><button type="button" className={a.pick ? "active" : ""} aria-pressed={a.pick} onClick={() => changeAudience({ pick: true })}>Pick people</button></div>
              {!a.pick ? <>
                <div className="campaign-chips" aria-label="Record types">{KINDS.map((kind) => <label key={kind.value} className={a.kinds.includes(kind.value) ? "on" : ""}><input type="checkbox" checked={a.kinds.includes(kind.value)} onChange={() => changeAudience({ kinds: toggleIn(a.kinds, kind.value) })} />{kind.label}</label>)}</div>
                {a.kinds.includes("lead") && <div className="campaign-filter"><small>Lead stage {a.stages.length ? "" : "(all)"}</small><div className="campaign-chips small">{stageOptions.map((stage) => <label key={stage} className={a.stages.includes(stage) ? "on" : ""}><input type="checkbox" checked={a.stages.includes(stage)} onChange={() => changeAudience({ stages: toggleIn(a.stages, stage) })} />{stage}</label>)}</div></div>}
                <div className="campaign-filter"><small>Source {a.sources.length ? "" : "(all)"}</small><div className="campaign-chips small">{sourceOptions.map((source) => <label key={source} className={a.sources.includes(source) ? "on" : ""}><input type="checkbox" checked={a.sources.includes(source)} onChange={() => changeAudience({ sources: toggleIn(a.sources, source) })} />{source}</label>)}</div></div>
                <label className="campaign-toggle"><input type="checkbox" checked={a.priorityOnly} onChange={(e) => changeAudience({ priorityOnly: e.target.checked })} />Priority records only</label>
              </> : <div className="campaign-picker">
                <label className="campaign-field"><span className="sr-only">Search records</span><input value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} placeholder="Search by name, email or phone" /></label>
                <ul>{pickList.map((p) => <li key={p.id}><label><input type="checkbox" checked={picked.has(String(p.id))} onChange={() => changeAudience({ ids: toggleIn(a.ids, String(p.id)) })} /><span><b>{p.name}</b><small>{[p.kind === "lead" ? "Lead" : p.kind === "client" ? "Client" : "Business", editing.channel === "email" ? p.email || "no email" : p.phone || "no phone", p.optOut ? "does not want campaigns" : ""].filter(Boolean).join(" · ")}</small></span></label></li>)}</ul>
              </div>}
              <div className="campaign-count"><b>{plural(audience.recipients.length, "person", "people")} will get this</b>{skippedTotal(audience.skipped) > 0 && <small>Left out: {skippedText(audience.skipped, editing.channel)}.</small>}
                {audience.recipients.length > 0 && <small>{audience.recipients.slice(0, 4).map((r) => r.name).join(", ")}{audience.recipients.length > 4 ? ` and ${audience.recipients.length - 4} more` : ""}</small>}</div>
            </fieldset>

            <fieldset className="campaign-block"><legend>Message</legend>
              {editing.channel === "email" && <label className="campaign-field">Subject<input value={editing.subject} onChange={(e) => change({ subject: e.target.value })} placeholder="e.g. A December offer for {{first_name}}" maxLength={200} /></label>}
              {editing.channel === "whatsapp" && <>
                <p className="campaign-help">WhatsApp only lets businesses start a conversation with a <b>message template</b> approved in your Meta WhatsApp Manager. Type its name exactly as it appears there.</p>
                <div className="campaign-two"><label className="campaign-field">Template name<input value={editing.whatsappTemplate} onChange={(e) => change({ whatsappTemplate: e.target.value.replace(/\s+/g, "_").toLowerCase() })} placeholder="e.g. december_offer" /></label>
                  <label className="campaign-field">Template language<select value={editing.whatsappLanguage} onChange={(e) => change({ whatsappLanguage: e.target.value })}><option value="en">English (en)</option><option value="en_GB">English UK (en_GB)</option><option value="en_US">English US (en_US)</option><option value="fr">French (fr)</option><option value="ha">Hausa (ha)</option><option value="yo">Yoruba (yo)</option><option value="ig">Igbo (ig)</option></select></label></div>
                <label className="campaign-toggle"><input type="checkbox" checked={editing.whatsappFirstName} onChange={(e) => change({ whatsappFirstName: e.target.checked })} />The template's {"{{1}}"} is the contact's first name</label>
              </>}
              <label className="campaign-field">{editing.channel === "whatsapp" ? "What the template says (a note for your team, not sent)" : "Message"}
                <textarea ref={bodyRef} rows={editing.channel === "email" ? 9 : 5} value={editing.body} onChange={(e) => change({ body: e.target.value })} placeholder={editing.channel === "email" ? "Hi {{first_name}},\n\nWrite your message here." : editing.channel === "sms" ? "Hi {{first_name}}, …" : "Paste the template text so your team knows what was sent"} maxLength={10000} /></label>
              {editing.channel !== "whatsapp" && <div className="campaign-tokens"><small>Add:</small>{MERGE_FIELDS.map((field) => <button key={field.token} type="button" title={field.hint} onClick={() => insertToken(field.token)}>{field.label}</button>)}
                {editing.channel === "sms" && <span className={`campaign-sms-count ${sms.parts > 1 ? "warn" : ""}`}>{sms.chars} characters · {plural(sms.parts, "text", "texts")} per person{sms.unicode ? " (special characters use more)" : ""}</span>}</div>}
              {editing.channel === "email" && <p className="campaign-help">Every email ends with an unsubscribe link. People who use it are left out of future campaigns.</p>}
              {editing.channel === "sms" && <p className="campaign-help">Each text is charged by Termii. Tick "Do not send campaigns" on a record when someone asks to stop.</p>}
            </fieldset>
          </div>

          <aside className="campaign-side">
            <section className="campaign-preview"><h3>Preview</h3><small>As {sample.contact || sample.name} would see it</small>
              {editing.channel === "email" ? <div className="campaign-preview-email"><b>{personalise(editing.subject, sample) || "No subject yet"}</b><p>{personalise(editing.body, sample) || "Your message will appear here."}</p><small>Unsubscribe</small></div>
                : editing.channel === "sms" ? <div className="campaign-preview-bubble">{personalise(editing.body, sample) || "Your text will appear here."}</div>
                  : <div className="campaign-preview-bubble whatsapp"><small>Template: {editing.whatsappTemplate || "not set"}{editing.whatsappFirstName ? ` · {{1}} = ${personalise("{{first_name}}", sample)}` : ""}</small>{editing.body ? <span>{editing.body.replace(/\{\{1\}\}/g, personalise("{{first_name}}", sample))}</span> : null}</div>}
            </section>
            <section className="campaign-actions">
              {problemsNow.length > 0 && <p className="campaign-help">{problemsNow[0]}</p>}
              <button type="button" className="workspace-action secondary" onClick={() => save()}>Save draft</button>
              {access.isAdmin ? <>
                {!ready && <p className="campaign-help warn">{meta.label} is not connected yet, so this can be saved but not sent.{channels?.[editing.channel]?.missing?.length ? ` Missing in Vercel: ${channels[editing.channel].missing.join(", ")}.` : ""}</p>}
                <button type="button" className="workspace-action" disabled={!ready || problemsNow.length > 0 || !audience.recipients.length} onClick={sendNow}><Icon name="mail" size={14} />Send now</button>
                <div className="campaign-schedule"><label className="campaign-field">Or send later<input type="datetime-local" value={scheduleAt} min={toLocalInput(new Date(Date.now() + 5 * 60000))} onChange={(e) => setScheduleAt(e.target.value)} /></label>
                  <button type="button" className="workspace-action secondary" disabled={!ready || !scheduleAt || problemsNow.length > 0 || (channels && !channels.scheduler)} onClick={schedule}><Icon name="clock" size={14} />Schedule</button>
                  {channels && !channels.scheduler ? <small className="campaign-help">Scheduling needs CRON_SECRET in Vercel and the campaigns workflow in GitHub.</small> : <small className="campaign-help">Goes out within 30 minutes of the time you choose.</small>}</div>
              </> : <p className="campaign-help">Save your draft. An owner or admin sends or schedules campaigns.</p>}
              {editing.id && canChange(editing) && <button type="button" className="campaign-delete" onClick={() => remove(editing)}><Icon name="trash" size={13} />Delete draft</button>}
            </section>
          </aside>
        </div>
      </section>
    </div>;
  }

  if (viewing) {
    const c = viewing;
    const shown = recipients.filter((r) => recipientFilter === "all" || r.status === recipientFilter);
    const sendingNow = progress?.id === c.id;
    return <div className="workspace-page campaigns-page">{header}{messages}
      <section className="workspace-panel campaign-result">
        <header className="campaign-result-head"><div><span className={`campaign-status ${c.status}`}>{STATUS_LABEL[c.status]}</span><h2>{c.name}</h2>
          <p>{CHANNELS[c.channel].label} · {audienceSummary(c.audience)}{c.status === "scheduled" ? ` · goes out ${when(c.scheduledAt)}` : c.finishedAt ? ` · ${when(c.finishedAt)}` : c.startedAt ? ` · started ${when(c.startedAt)}` : ""}</p></div>
          <div className="campaign-result-actions">
            {c.status === "scheduled" && access.isAdmin && <button type="button" className="workspace-action secondary" onClick={() => unschedule(c)}>Cancel schedule</button>}
            {c.status === "sending" && access.isAdmin && !sendingNow && <button type="button" className="workspace-action" onClick={() => runSend(c.id, "continue")}>Continue sending</button>}
            {canWrite && <button type="button" className="workspace-action secondary" onClick={() => duplicate(c)}>Duplicate</button>}
            {c.status !== "sending" && canChange(c) && <button type="button" className="workspace-action secondary" onClick={() => remove(c)}><Icon name="trash" size={13} />Delete</button>}
          </div></header>
        {(c.status === "sending" || sendingNow) && progressBar(c)}
        {c.lastError && <p className="campaign-error">{c.lastError}</p>}
        <div className="campaign-stats"><article><span>SENT</span><b>{c.sent}</b></article><article><span>NOT SENT</span><b>{c.failed}</b></article><article><span>LEFT OUT</span><b>{c.skipped}</b><small>No address, opted out or repeated</small></article><article><span>MESSAGE</span><b className="campaign-stat-text">{c.channel === "email" ? c.subject : c.channel === "whatsapp" ? c.whatsappTemplate : (c.body || "").slice(0, 70)}</b></article></div>
        {c.status === "scheduled" ? <p className="workspace-muted">The list of who gets it is worked out when it sends, so new leads that match are included.</p> : <>
          <div className="campaign-recipient-tabs" role="tablist">{[["all", "Everyone"], ["sent", "Sent"], ["failed", "Not sent"]].map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={recipientFilter === value} className={recipientFilter === value ? "active" : ""} onClick={() => setRecipientFilter(value)}>{label}</button>)}</div>
          <div className="campaign-recipients">{shown.slice(0, 500).map((r) => <div key={r.id} className="campaign-recipient"><span><b>{r.name || "—"}</b><small>{r.address}</small></span><i className={r.status}>{r.status === "sent" ? "Sent" : r.status === "failed" ? "Not sent" : "Waiting"}</i>{r.error && <small className="campaign-recipient-error">{r.error}</small>}</div>)}
            {!shown.length && <p className="workspace-muted">{recipients.length ? "No one here." : "No messages yet."}</p>}</div>
        </>}
      </section>
    </div>;
  }

  return <div className="workspace-page campaigns-page">{header}{messages}{channelCards}
    <section className="workspace-panel campaign-list">
      <header><div><h2>All campaigns</h2><p>Drafts, scheduled and sent campaigns for this workspace.</p></div></header>
      {campaigns.map((c) => <button type="button" key={c.id} className="campaign-row" onClick={() => openCampaign(c)}>
        <span className={`campaign-row-icon ${c.channel}`}><Icon name={c.channel === "email" ? "mail" : c.channel === "sms" ? "note" : "link"} size={16} /></span>
        <span className="campaign-row-main"><b>{c.name}</b><small>{CHANNELS[c.channel].label} · {audienceSummary(c.audience)}</small></span>
        <span className="campaign-row-meta"><span className={`campaign-status ${c.status}`}>{STATUS_LABEL[c.status]}</span><small>{c.status === "scheduled" ? when(c.scheduledAt) : c.status === "draft" ? `Edited ${when(c.updatedAt || c.createdAt)}` : `${c.sent} sent${c.failed ? ` · ${c.failed} not sent` : ""}`}</small></span>
        <Icon name="chevron" size={14} />
      </button>)}
      {loaded && !campaigns.length && !error && <div className="workspace-empty"><Icon name="mail" size={24} /><b>No campaigns yet</b><span>Write one message and send it to a group of leads, clients or businesses.</span>{canWrite && <button type="button" onClick={startNew}>New campaign</button>}</div>}
      {!loaded && <p className="workspace-muted">Loading campaigns…</p>}
    </section>
  </div>;
}
