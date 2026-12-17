// The scheduled report: work out the figures for a period, and turn them into an email.
// Takes any Supabase-style client (the signed-in user's, the server's, or the demo's).
import { formatCurrency } from "@/lib/money";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function rowsOf(db, table, columns, workspaceId) {
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db.from(table).select(columns).eq("workspace_id", workspaceId).range(from, from + 999);
    if (error) { if (rows.length || from) break; return { rows: [], error }; }
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { rows };
}

const inPeriod = (value, period) => { if (!value) return false; const t = new Date(value).getTime(); return t >= period.from.getTime() && t < period.to.getTime(); };
const dayOf = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : "");
const dateKey = (date, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

function sumByCurrency(rows, fallback) {
  const totals = new Map();
  rows.forEach((r) => { const c = r.currency || fallback; totals.set(c, (totals.get(c) || 0) + Number(r.amount_minor || 0) / 100); });
  if (!totals.size) return formatCurrency(0, fallback, { maximumFractionDigits: 0 });
  return [...totals].map(([c, v]) => formatCurrency(v, c, { maximumFractionDigits: 0 })).join(" + ");
}

/** All the numbers for one report. */
export async function buildReport(db, workspaceId, period, include = {}) {
  const { data: workspace } = await db.from("workspaces").select("id, name, currency, timezone").eq("id", workspaceId).maybeSingle();
  if (!workspace) throw new Error("Workspace not found.");
  const currency = workspace.currency || "USD";
  const timeZone = workspace.timezone || "UTC";
  const money = (v) => formatCurrency(v, currency, { maximumFractionDigits: 0 });
  const report = { workspace: { name: workspace.name, currency, timeZone }, period: { from: period.from.toISOString(), to: period.to.toISOString(), label: period.label } };

  if (include.sales !== false) {
    const [{ rows: leads }, { rows: stages }] = await Promise.all([
      rowsOf(db, "leads", "id, record_type, stage_id, source, value_minor, archived, created_at, converted_at", workspaceId),
      rowsOf(db, "pipeline_stages", "id, name, position, terminal_type", workspaceId),
    ]);
    const stageById = new Map(stages.map((s) => [s.id, s]));
    const isWon = (l) => stageById.get(l.stage_id)?.terminal_type === "won" || l.record_type === "client" || l.record_type === "business";
    const created = leads.filter((l) => inPeriod(l.created_at, period));
    const won = leads.filter((l) => isWon(l) && inPeriod(l.converted_at || (stageById.get(l.stage_id)?.terminal_type === "won" ? l.created_at : null), period));
    const open = leads.filter((l) => !l.archived && l.record_type === "lead" && !["won", "lost"].includes(stageById.get(l.stage_id)?.terminal_type));
    const sources = Object.entries(created.reduce((m, l) => { const k = l.source || "Other"; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const byStage = [...stages].filter((s) => !s.terminal_type || s.terminal_type === "open").sort((a, b) => a.position - b.position)
      .map((s) => ({ name: s.name, count: open.filter((l) => l.stage_id === s.id).length }));
    report.sales = {
      newLeads: created.length, won: won.length, wonValue: money(won.reduce((t, l) => t + Number(l.value_minor || 0) / 100, 0)),
      conversion: created.length ? `${Math.round((won.length / created.length) * 100)}%` : "—",
      openCount: open.length, openValue: money(open.reduce((t, l) => t + Number(l.value_minor || 0) / 100, 0)),
      byStage, topSources: sources.map(([name, count]) => ({ name, count })),
    };
  }

  if (include.payments !== false) {
    const { rows: payments } = await rowsOf(db, "payments", "amount_minor, currency, status, payment_date, created_at", workspaceId);
    const fromKey = dateKey(period.from, timeZone); const toKey = dateKey(period.to, timeZone);
    const received = payments.filter((p) => p.status === "paid" && (p.payment_date ? dayOf(p.payment_date) >= fromKey && dayOf(p.payment_date) < toKey : inPeriod(p.created_at, period)));
    const expected = payments.filter((p) => p.status === "expected");
    const overdue = payments.filter((p) => p.status === "overdue");
    report.payments = { received: sumByCurrency(received, currency), receivedCount: received.length, expected: sumByCurrency(expected, currency), expectedCount: expected.length, overdue: sumByCurrency(overdue, currency), overdueCount: overdue.length };
  }

  if (include.tasks !== false) {
    const { rows: tasks } = await rowsOf(db, "tasks", "id, due_date, completed_at", workspaceId);
    const today = dateKey(period.to, timeZone);
    const weekAhead = dateKey(new Date(period.to.getTime() + 7 * 86400000), timeZone);
    report.tasks = {
      completed: tasks.filter((t) => inPeriod(t.completed_at, period)).length,
      overdue: tasks.filter((t) => !t.completed_at && t.due_date && dayOf(t.due_date) < today).length,
      dueSoon: tasks.filter((t) => !t.completed_at && t.due_date && dayOf(t.due_date) >= today && dayOf(t.due_date) <= weekAhead).length,
      open: tasks.filter((t) => !t.completed_at).length,
    };
  }
  if (include.work !== false) {
    const [{ rows: activities }, { rows: tasks }, { rows: leads }, { rows: members }, { rows: campaigns }] = await Promise.all([
      rowsOf(db, "lead_activities", "lead_id, type, title, created_by, created_at", workspaceId),
      rowsOf(db, "tasks", "owner_id, completed_at", workspaceId),
      rowsOf(db, "leads", "id, business_name", workspaceId),
      rowsOf(db, "workspace_members", "user_id, status", workspaceId),
      rowsOf(db, "campaigns", "status, sent_count, finished_at", workspaceId),
    ]);
    const recent = activities.filter((a) => inPeriod(a.created_at, period));
    const work = recent.filter((a) => a.type === "work" || a.type === "note");
    const doneTasks = tasks.filter((t) => inPeriod(t.completed_at, period));
    const nameOf = new Map(leads.map((l) => [l.id, l.business_name]));
    const perAccount = Object.entries(work.reduce((m, a) => { m[a.lead_id] = (m[a.lead_id] || 0) + 1; return m; }, {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, count]) => ({ name: nameOf.get(id) || "Removed record", count }));
    const memberIds = members.filter((m) => m.status === "active").map((m) => m.user_id);
    let profiles = [];
    if (memberIds.length) { const { data } = await db.from("profiles").select("id, first_name, last_name, email").in("id", memberIds); profiles = data || []; }
    const people = memberIds.map((id) => {
      const p = profiles.find((x) => x.id === id) || {};
      return { name: `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.email || "Team member", work: work.filter((a) => a.created_by === id).length, tasks: doneTasks.filter((t) => t.owner_id === id).length };
    }).sort((a, b) => (b.work + b.tasks) - (a.work + a.tasks) || a.name.localeCompare(b.name));
    const campaignMessages = campaigns.filter((c) => c.status === "sent" && inPeriod(c.finished_at, period)).reduce((t, c) => t + Number(c.sent_count || 0), 0);
    const whatsapp = recent.filter((a) => /^WhatsApp/i.test(a.title || "")).length;
    report.work = { logged: work.length, tasksDone: doneTasks.length, messages: campaignMessages + whatsapp, campaignMessages, whatsapp, perAccount, people };
  }
  return report;
}

function tiles(items) {
  const cells = items.map((t) => `<td width="${Math.floor(100 / items.length)}%" style="padding:6px;vertical-align:top"><div style="border:1px solid #e4e1f5;border-radius:10px;background:#f7f6fd;padding:12px 12px 10px">`
    + `<div style="font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#6b7280">${esc(t.label)}</div>`
    + `<div style="font-size:20px;font-weight:700;color:#111827;margin-top:4px">${esc(t.value)}</div>${t.note ? `<div style="font-size:11px;color:#6b7280;margin-top:2px">${esc(t.note)}</div>` : ""}</div></td>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${cells}</tr></table>`;
}
const heading = (text) => `<h2 style="font-size:15px;color:#111827;margin:22px 0 6px">${esc(text)}</h2>`;
const line = (text) => `<p style="font-size:13px;color:#374151;margin:6px 0 0;line-height:1.5">${text}</p>`;

/** Subject, HTML and plain text for the email. */
export function renderReportEmail(report, { origin = "", scheduleText = "" } = {}) {
  const { workspace, period } = report;
  const subject = `${workspace.name}: Flowbase report for ${period.label}`;
  let body = ""; const text = [`${workspace.name} — Flowbase report`, period.label, ""];
  if (report.sales) {
    const s = report.sales;
    body += heading("Sales") + tiles([{ label: "New leads", value: s.newLeads }, { label: "Won", value: s.won, note: s.wonValue }, { label: "Conversion", value: s.conversion }]);
    body += line(`<b>${s.openCount}</b> open ${s.openCount === 1 ? "lead" : "leads"} in the pipeline, worth <b>${esc(s.openValue)}</b>${s.byStage.some((x) => x.count) ? `: ${s.byStage.filter((x) => x.count).map((x) => `${esc(x.name)} ${x.count}`).join(" · ")}` : ""}.`);
    if (s.topSources.length) body += line(`Top sources for new leads: ${s.topSources.map((x) => `${esc(x.name)} (${x.count})`).join(", ")}.`);
    text.push("SALES", `New leads: ${s.newLeads}`, `Won: ${s.won} (${s.wonValue})`, `Conversion: ${s.conversion}`, `Open pipeline: ${s.openCount} leads, ${s.openValue}`, "");
  }
  if (report.payments) {
    const p = report.payments;
    body += heading("Payments") + tiles([{ label: "Received", value: p.received, note: `${p.receivedCount} ${p.receivedCount === 1 ? "payment" : "payments"}` }, { label: "Expected", value: p.expected, note: `${p.expectedCount} open` }, { label: "Overdue", value: p.overdue, note: `${p.overdueCount} to chase` }]);
    text.push("PAYMENTS", `Received: ${p.received} (${p.receivedCount})`, `Expected: ${p.expected} (${p.expectedCount})`, `Overdue: ${p.overdue} (${p.overdueCount})`, "");
  }
  if (report.tasks) {
    const t = report.tasks;
    body += heading("Tasks") + tiles([{ label: "Completed", value: t.completed }, { label: "Overdue", value: t.overdue }, { label: "Due in 7 days", value: t.dueSoon }]);
    text.push("TASKS", `Completed: ${t.completed}`, `Overdue: ${t.overdue}`, `Due in the next 7 days: ${t.dueSoon}`, "");
  }
  if (report.work) {
    const w = report.work;
    body += heading("Work and team") + tiles([{ label: "Work logged", value: w.logged, note: "on clients and businesses" }, { label: "Tasks completed", value: w.tasksDone }, { label: "Messages sent", value: w.messages, note: `${w.campaignMessages} campaign · ${w.whatsapp} WhatsApp` }]);
    if (w.perAccount.length) body += line(`Most work done for: ${w.perAccount.map((x) => `${esc(x.name)} (${x.count})`).join(", ")}.`);
    const active = w.people.filter((p) => p.work || p.tasks);
    if (w.people.length) {
      const rows = w.people.map((p) => `<tr><td style="padding:7px 8px;border-top:1px solid #eceaf6;font-size:13px;color:#111827">${esc(p.name)}</td><td align="right" style="padding:7px 8px;border-top:1px solid #eceaf6;font-size:13px;color:#111827">${p.work}</td><td align="right" style="padding:7px 8px;border-top:1px solid #eceaf6;font-size:13px;color:#111827">${p.tasks}</td></tr>`).join("");
      body += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:10px"><tr><td style="padding:6px 8px;font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.04em">Person</td><td align="right" style="padding:6px 8px;font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.04em">Work logged</td><td align="right" style="padding:6px 8px;font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.04em">Tasks done</td></tr>${rows}</table>`;
      if (!active.length) body += line("Nobody logged work or completed tasks in this period.");
    }
    text.push("WORK AND TEAM", `Work logged: ${w.logged}`, `Tasks completed: ${w.tasksDone}`, `Messages sent: ${w.messages} (${w.campaignMessages} campaign, ${w.whatsapp} WhatsApp)`,
      ...(w.perAccount.length ? [`Most work done for: ${w.perAccount.map((x) => `${x.name} (${x.count})`).join(", ")}`] : []),
      ...w.people.map((p) => `  ${p.name}: ${p.work} work logged, ${p.tasks} tasks done`), "");
  }
  if (!body) body = line("No sections are turned on for this report.");
  const reportUrl = origin ? `${origin}/report` : "";
  const settingsUrl = origin ? `${origin}/settings#notifications` : "";
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f3f2fa;font-family:Arial,Helvetica,sans-serif">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;border-top:5px solid #6d5bd0">`
    + `<tr><td style="padding:22px 24px 26px">`
    + `<div style="font-size:11px;font-weight:700;letter-spacing:.08em;color:#6d5bd0">FLOWBASE REPORT</div>`
    + `<h1 style="font-size:22px;color:#111827;margin:6px 0 2px">${esc(workspace.name)}</h1>`
    + `<div style="font-size:13px;color:#6b7280">${esc(period.label)}</div>${body}`
    + (reportUrl ? `<p style="margin:24px 0 0"><a href="${reportUrl}" style="display:inline-block;background:#6d5bd0;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:11px 18px;border-radius:8px">Open reports in Flowbase</a></p>` : "")
    + `</td></tr></table>`
    + `<p style="max-width:600px;font-size:11px;color:#6b7280;line-height:1.5;margin:14px auto 0">${esc((() => { const t = String(scheduleText || "A scheduled report from your Flowbase workspace").trim(); return /[.!?]$/.test(t) ? t : `${t}.`; })())}${settingsUrl ? ` To stop getting these emails, turn off <a href="${settingsUrl}" style="color:#6b7280">Scheduled reports</a> in your Flowbase settings.` : ""}</p>`
    + `</td></tr></table></body></html>`;
  if (reportUrl) text.push(`Open reports: ${reportUrl}`);
  if (settingsUrl) text.push(`Stop these emails: ${settingsUrl}`);
  return { subject, html, text: text.join("\n") };
}
