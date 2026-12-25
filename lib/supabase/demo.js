// ─────────────────────────────────────────────────────────────────────────────
// Flowbase DEMO MODE — a local stand-in for Supabase, for testing on your own computer.
//
// It switches on ONLY when both are true:
//   1. the app is running with `pnpm dev` (never in `pnpm build` / Vercel production), and
//   2. NEXT_PUBLIC_SUPABASE_URL is not set (no .env.local with real keys).
// The live site always has the Supabase keys, so this file never runs there.
//
// What it does: answers every Supabase call the app makes (login, tables, functions,
// file uploads, live updates) from sample data kept in this browser's localStorage.
// Nothing is sent anywhere.
//
// LIVE DEMO (public "Try live demo" button): the same stand-in also runs on the live site
// for visitors who open /demo. That sets the "fb-live-demo" cookie for 24 hours; while it is
// set, this browser talks only to this file — never to Supabase — and sees sample data.
// Visitors' changes stay in their own browser and the sample data resets after 24 hours.
//
// Handy in the browser console while testing:
//   flowbaseDemo.reset()    → put the sample data back and reload
//   flowbaseDemo.empty()    → empty workspace (to test empty states) and reload
// ─────────────────────────────────────────────────────────────────────────────

import { buildAudience, personFromRow, CHANNELS } from "@/lib/campaigns";
import { buildReport, renderReportEmail } from "@/lib/reportEmail";
import { describeSchedule, reportPeriod } from "@/lib/reportSchedule";
import { DEMO_PLANS } from "@/lib/plans";

export const DEMO_MODE =
  process.env.NODE_ENV !== "production" && !process.env.NEXT_PUBLIC_SUPABASE_URL;

export const DEMO_AUTH_COOKIE = "fbdemo-auth"; // "out" = signed out; anything else = signed in
export const LIVE_DEMO_COOKIE = "fb-live-demo"; // "1" while a visitor is using the public live demo
export const LIVE_DEMO_HOURS = 24;
const DB_KEY = "fbdemo:db:v1";
const OPTIONS_KEY = "fbdemo:options";

function readCookie(name, getCookie) {
  if (getCookie) return getCookie(name);
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** True while this visitor is in the public live demo (cookie set by /demo). */
export function isLiveDemo(getCookie) {
  return readCookie(LIVE_DEMO_COOKIE, getCookie) === "1";
}

/** Use the stand-in instead of Supabase: local testing, or a visitor in the live demo. */
export function isDemoActive(getCookie) {
  return DEMO_MODE || isLiveDemo(getCookie);
}

export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
const WORKSPACE_ID = "00000000-0000-4000-8000-0000000000aa";
const DEMO_EMAIL = "tolu@demo.flowbase.test";

const uid = (group, n) => `00000000-0000-4000-${group}-${String(n).padStart(12, "0")}`;
const newId = () =>
  (globalThis.crypto?.randomUUID?.() ||
    "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => ((Math.random() * 16) | 0).toString(16)));
const clone = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
const nowIso = () => new Date().toISOString();

// ─── Sample data ─────────────────────────────────────────────────────────────
function dayOffset(days, hour = 10, minute = 0) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, minute, 0, 0);
  return date;
}
const isoDate = (days) => {
  const d = dayOffset(days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const isoTime = (days, hour, minute = 0) => dayOffset(days, hour, minute).toISOString();

// Options picked on the website's demo form: kind of business, currency, role.
const DEMO_NAMES = { studio: "Brightline Studio", consulting: "Brightline Consulting", agency: "Brightline Agency", other: "Brightline Ventures" };
const CURRENCY_SCALE = { NGN: 1, USD: 1 / 1500, GBP: 1 / 2000 };
function readOptions() {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(window.localStorage.getItem(OPTIONS_KEY) || "{}") || {}; } catch { return {}; }
}
function applyOptions(seed, options = {}) {
  const live = isLiveDemo();
  if (!live && !options.business && !options.currency && !options.role) return seed;
  const workspace = seed.workspaces[0];
  workspace.name = DEMO_NAMES[options.business] || DEMO_NAMES.studio;
  const currency = CURRENCY_SCALE[options.currency] ? options.currency : "NGN";
  const scale = CURRENCY_SCALE[currency];
  const round = (minor) => Math.max(100, Math.round((minor * scale) / 1000) * 1000);
  workspace.currency = currency;
  for (const lead of seed.leads) { lead.currency = currency; if (lead.value_minor) lead.value_minor = round(lead.value_minor); }
  for (const payment of seed.payments) { payment.currency = currency; payment.amount_minor = round(payment.amount_minor); }
  const me = seed.workspace_members.find((m) => m.user_id === DEMO_USER_ID);
  if (me && options.role === "member") me.role = "member";
  return seed;
}

function buildSeed(empty = false) {
  return applyOptions(buildBaseSeed(empty), readOptions());
}

function buildBaseSeed(empty = false) {
  const people = [
    { id: DEMO_USER_ID, first_name: "Tolu", last_name: "Adeyemi", email: DEMO_EMAIL, role: "owner", job_title: "Founder" },
    { id: uid("8001", 2), first_name: "Chinedu", last_name: "Okeke", email: "chinedu@demo.flowbase.test", role: "admin", job_title: "Sales lead" },
    { id: uid("8001", 3), first_name: "Amaka", last_name: "Eze", email: "amaka@demo.flowbase.test", role: "member", job_title: "Account manager" },
    { id: uid("8001", 4), first_name: "Oluwaseun", last_name: "Johnson-Bankole", email: "oluwaseun.johnson-bankole@demo.flowbase.test", role: "viewer", job_title: "Finance and operations analyst" },
  ];
  const profiles = people.map((p) => ({
    id: p.id, email: p.email, first_name: p.first_name, last_name: p.last_name, phone: p.id === DEMO_USER_ID ? "+234 803 555 0101" : null,
    timezone: "Africa/Lagos", avatar_path: null, theme: "dark", email_updates: true, weekly_digest: true, product_tips: false,
    preferences: {}, last_workspace_id: WORKSPACE_ID, created_at: isoTime(-120, 9), updated_at: isoTime(-2, 9),
  }));
  const workspaces = [{ id: WORKSPACE_ID, name: "PlugNet Demo Workspace", currency: "NGN", timezone: "Africa/Lagos", logo_path: null, created_by: DEMO_USER_ID, created_at: isoTime(-120, 9), updated_at: isoTime(-3, 9) }];
  const workspace_members = people.map((p) => ({ workspace_id: WORKSPACE_ID, user_id: p.id, role: p.role, can_edit: false, status: p.id === uid("8001", 4) ? "suspended" : "active", job_title: p.job_title, created_at: isoTime(-100, 9) }));
  const stageNames = [["New", "open"], ["Contacted", "open"], ["Qualified", "open"], ["Proposal", "open"], ["Won", "won"]];
  const pipeline_stages = stageNames.map(([name, kind], i) => ({ id: uid("8002", i + 1), workspace_id: WORKSPACE_ID, name, position: i + 1, terminal_type: kind, created_at: isoTime(-120, 9) }));

  if (empty) {
    return { profiles, workspaces, workspace_members, pipeline_stages, leads: [], tasks: [], calendar_events: [], payments: [], lead_activities: [], conversations: [], messages: [], conversation_user_state: [], notifications: [], invitations: [], saved_analyses: [], attachments: [], provider_connections: [], lead_stage_history: [], audit_events: [], projects: [], support_requests: [], automations: [], automation_runs: [] };
  }

  const leadSeed = [
    ["Greenleaf Logistics & Haulage Services Limited", "Ibrahim Musa", 0, 4500000, "Referral", 2, "client", true],
    ["Kola's Kitchen", "Kola Balogun", 1, 350000, "Instagram", 0, "lead", false],
    ["Brightpath International Schools", "Mrs. Folake Adeniran-Williams", 3, 12000000, "Website", 1, "lead", true],
    ["Zenith Auto Parts", "Emeka Nwosu", 2, 980000, "Walk-in", 2, "lead", false],
    ["Adunni Beauty Studio", "Adunni Lawal", 4, 600000, "TikTok", 0, "client", false],
    ["Northgate Pharmacy", "Dr. Aisha Bello", 1, 1500000, "LinkedIn", 1, "lead", false],
    ["Lagos Creative Hub", "Tunde Ogunleye", 0, 250000, "Event", 3, "lead", false],
    ["Okafor & Sons Construction Company Nigeria", "Chukwuemeka Okafor", 3, 25000000, "Referral", 0, "lead", true],
    ["Mama Put Express", "Grace Udoh", 2, 120000, "Facebook", 2, "lead", false],
    ["Delta Solar Energy Solutions", "Efe Omonigho", 4, 7800000, "Website", 1, "client", false],
    ["Sky", "Bola", 0, 0, "Other", 0, "lead", false],
    ["Harmony Events & Rentals", "Nneka Obi", 1, 450000, "Instagram", 3, "lead", false],
  ];
  const leads = leadSeed.map(([business_name, contact_name, stage, value, source, owner, record_type, priority], i) => ({
    id: uid("8003", i + 1), workspace_id: WORKSPACE_ID, record_type, business_name, contact_name,
    email: `${contact_name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "")}@example.com`,
    phone: `+234 80${i % 10} 555 01${String(i).padStart(2, "0")}`, website: i % 3 === 0 ? `https://www.${business_name.toLowerCase().replace(/[^a-z]+/g, "")}.com` : null,
    instagram: i % 2 === 0 ? `@${business_name.toLowerCase().replace(/[^a-z]+/g, "").slice(0, 18)}` : null, tiktok: null, linkedin: null, facebook: null,
    address: i % 2 ? "14 Admiralty Way, Lekki Phase 1, Lagos" : null, industry: ["Logistics", "Food", "Education", "Automotive", "Beauty", "Health"][i % 6],
    about: i === 0 ? "Long-standing client running a fleet of 40 trucks across the South-West. Wants a full dispatch and invoicing dashboard, plus WhatsApp notifications for drivers and a monthly performance report for management." : null,
    notes: i % 4 === 0 ? "Prefers calls after 2pm. Send proposal as PDF." : null, service: ["Website", "Mobile app", "Branding", "Hotspot setup"][i % 4],
    source, source_detail: null, stage_id: pipeline_stages[stage].id, owner_id: owner === 3 ? null : people[owner].id,
    value_minor: value * 100, currency: "NGN", follow_up_date: i % 3 === 2 ? null : isoDate(i - 4), priority, archived: i === 11,
    converted_at: record_type === "client" ? isoTime(-20 + i, 10) : null, created_by: DEMO_USER_ID,
    created_at: isoTime(-40 + i * 3, 9 + (i % 8)), updated_at: isoTime(-10 + i, 11),
  }));
  // Two businesses: one owned by the first client, one standing alone.
  [["Greenleaf Cold Storage", "Ibrahim Musa", "Logistics", 1800000, 0], ["Ojo Printing Press", "Funmi Ojo", "Printing", 650000, null]].forEach(([business_name, contact_name, industry, value, owner], i) => {
    const base = leads[0];
    leads.push({ ...base, id: uid("8013", i + 1), record_type: "business", business_name, contact_name, industry,
      email: `${contact_name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`, phone: `+234 81${i} 555 02${i}0`, website: null, instagram: null,
      about: null, notes: null, service: i ? "Branding" : "Website", source: "Referral", stage_id: pipeline_stages[4].id, priority: false, archived: false,
      value_minor: value * 100, parent_id: owner === null ? null : leads[owner].id, converted_at: isoTime(-8 + i, 10), created_at: isoTime(-9 + i, 10), updated_at: isoTime(-2, 11) });
  });
  leads.forEach((lead) => { if (!("parent_id" in lead)) lead.parent_id = null; });
  const L = (n) => leads[n].id;

  const taskSeed = [
    ["Call Ibrahim about the dispatch dashboard scope", "urgent", -2, "09:30", 0, 0, false],
    ["Send revised proposal to Brightpath", "high", 0, "11:00", 2, 0, false],
    ["Prepare invoice for Delta Solar phase 2", "medium", 1, "14:00", 9, 1, false],
    ["Follow up with Northgate Pharmacy", "low", 3, "10:00", 5, 2, false],
    ["Collect logo files", "medium", -5, "16:00", 4, 0, true],
    ["Site visit — Okafor & Sons head office in Victoria Island (bring the printed contract and the signed NDA copy)", "high", 6, "08:00", 7, 1, false],
    ["Review Q4 pipeline numbers", "medium", 10, "15:30", null, 0, false],
    ["Reply to Kola's Kitchen", "low", -1, "12:00", 1, 2, true],
  ];
  const tasks = taskSeed.map(([title, priority, due, time, lead, owner, done], i) => ({
    id: uid("8004", i + 1), workspace_id: WORKSPACE_ID, lead_id: lead === null ? null : L(lead), title, detail: i % 2 ? "" : "Agreed on the last call — keep it short.",
    priority, due_date: isoDate(due), due_time: `${time}:00`, owner_id: people[owner].id, completed_at: done ? isoTime(due, 17) : null,
    created_by: DEMO_USER_ID, created_at: isoTime(-15 + i, 9), updated_at: isoTime(-3 + i, 9),
  }));

  const eventSeed = [
    ["Discovery call — Northgate", "call", 0, 10, 5], ["Proposal review with Brightpath board", "proposal", 1, 13, 2],
    ["Follow-up: Zenith Auto Parts", "follow_up", 2, 9, 3], ["Monthly review", "review", 4, 16, null],
    ["Team stand-up", "other", 0, 8, null], ["Contract signing — Okafor & Sons Construction Company Nigeria", "proposal", 7, 11, 7],
    ["Call Adunni", "call", -3, 15, 4], ["Delta Solar handover", "review", 12, 10, 9], ["Lunch with Tunde", "other", -8, 13, 6],
  ];
  const calendar_events = eventSeed.map(([title, kind, day, hour, lead], i) => ({
    id: uid("8005", i + 1), workspace_id: WORKSPACE_ID, lead_id: lead === null ? null : L(lead), title, description: i % 2 ? null : "Agenda shared in the inbox.",
    kind, starts_at: isoTime(day, hour), ends_at: isoTime(day, hour + 1), owner_id: DEMO_USER_ID, external_provider: null, external_event_id: null,
    created_by: DEMO_USER_ID, created_at: isoTime(-10, 9), updated_at: isoTime(-10, 9),
  }));

  const paymentSeed = [
    [0, "Dispatch dashboard — phase 1", 2250000, "paid", -30], [0, "Dispatch dashboard — phase 2", 2250000, "expected", 14],
    [4, "Brand identity package", 600000, "paid", -12], [9, "Solar monitoring portal", 3900000, "paid", -20],
    [9, "Solar monitoring portal — balance", 3900000, "overdue", -5], [2, "Deposit", 1200000, "expected", 7],
    [7, "Mobilisation fee", 12500000, "expected", 21],
  ];
  const payments = paymentSeed.map(([lead, service, amount, status, day], i) => ({
    id: uid("8006", i + 1), workspace_id: WORKSPACE_ID, lead_id: L(lead), service, amount_minor: amount * 100, currency: "NGN",
    status, payment_date: isoDate(day), reference: null, source: "manual", created_by: DEMO_USER_ID,
    created_at: isoTime(day - 2, 10), updated_at: isoTime(day - 2, 10),
  }));

  const lead_activities = [
    ...payments.map((p, i) => ({ id: uid("8007", i + 1), workspace_id: WORKSPACE_ID, lead_id: p.lead_id, payment_id: p.id, type: "payment", title: `Payment ${p.status}: ${p.service}`, note: null, created_by: DEMO_USER_ID, created_at: p.created_at })),
    { id: uid("8007", 20), workspace_id: WORKSPACE_ID, lead_id: L(0), payment_id: null, type: "work", title: "Wireframes delivered", note: "Client approved 9 of 11 screens. Two changes requested on the driver app.", created_by: DEMO_USER_ID, created_at: isoTime(-6, 15) },
    { id: uid("8007", 21), workspace_id: WORKSPACE_ID, lead_id: L(0), payment_id: null, type: "note", title: "Call notes", note: "Wants WhatsApp alerts for drivers.", created_by: DEMO_USER_ID, created_at: isoTime(-4, 11) },
    { id: uid("8007", 22), workspace_id: WORKSPACE_ID, lead_id: L(2), payment_id: null, type: "system", title: "Moved to Proposal", note: null, created_by: DEMO_USER_ID, created_at: isoTime(-2, 9) },
  ];

  const convoSeed = [
    [0, "Dispatch dashboard", [["them", "Good morning, can we move the call to 2pm?", -1, 9], ["me", "Yes, 2pm works. I'll send the updated invite.", -1, 9], ["them", "Thanks. Also, please add the fuel report to phase 2 — the operations team really needs it before the end of the quarter.", 0, 8]]],
    [2, "Brightpath proposal", [["me", "Hi Mrs. Adeniran-Williams, the revised proposal is attached.", -2, 14], ["them", "Received. The board meets on Thursday.", -2, 16]]],
    [5, "Pharmacy inventory app", [["them", "Do you also build mobile apps?", -6, 10]]],
    [6, "Creative hub website", [["me", "Sharing the moodboard now.", -9, 12], ["them", "Love it 🔥", -9, 13]]],
  ];
  const conversations = [];
  const messages = [];
  convoSeed.forEach(([lead, subject, rows], c) => {
    const id = uid("8008", c + 1);
    rows.forEach(([side, body, day, hour], m) => messages.push({
      id: uid("8009", c * 10 + m + 1), workspace_id: WORKSPACE_ID, conversation_id: id, direction: "internal",
      sender_id: side === "me" ? DEMO_USER_ID : people[1].id, body, delivery_status: "internal", external_id: null, sent_at: isoTime(day, hour, m * 7),
    }));
    conversations.push({ id, workspace_id: WORKSPACE_ID, lead_id: L(lead), subject, channel: "internal", external_thread: null, last_message_at: messages.at(-1).sent_at, created_by: DEMO_USER_ID, created_at: isoTime(-12, 9) });
  });
  const conversation_user_state = [{ workspace_id: WORKSPACE_ID, conversation_id: conversations[3].id, user_id: DEMO_USER_ID, archived: false, last_read_at: isoTime(0, 23) }];

  const notifications = [
    ["New lead assigned to you", "Kola's Kitchen was assigned to you by Chinedu.", "/leads", -1, false],
    ["Payment overdue", "Delta Solar Energy Solutions — ₦3,900,000 balance is 5 days overdue.", "/workspace?tab=Payments", 0, false],
    ["Task due today", "Send revised proposal to Brightpath", "/tasks", 0, false],
    ["Amaka commented", "Left a note on Northgate Pharmacy", "/leads", -3, true],
    ["Weekly digest ready", "Your pipeline grew by 18% this week.", "/report", -7, true],
  ].map(([title, detail, href, day, read], i) => ({ id: uid("8010", i + 1), workspace_id: WORKSPACE_ID, user_id: DEMO_USER_ID, type: "system", title, detail, href, payload: {}, read_at: read ? isoTime(day, 18) : null, created_at: isoTime(day, 9 + i) }));

  const invitations = [
    { id: uid("8011", 1), workspace_id: WORKSPACE_ID, email: "new.hire@example.com", role: "member", token_hash: "demo", invited_by: DEMO_USER_ID, expires_at: isoTime(5, 9), accepted_at: null, created_at: isoTime(-2, 9) },
  ];
  const saved_analyses = [
    { id: uid("8012", 1), workspace_id: WORKSPACE_ID, user_id: DEMO_USER_ID, question: "Which source brings the highest-value leads?", summary: "Referrals bring the highest average value (₦29.5m across 2 leads).", details: "Referral 2 leads · Website 2 leads · Instagram 2 leads", metric: "₦29,500,000", created_at: isoTime(-3, 10) },
    { id: uid("8012", 2), workspace_id: WORKSPACE_ID, user_id: DEMO_USER_ID, question: "How many leads are stuck in Contacted?", summary: "3 leads have been in Contacted for more than 10 days.", details: "", metric: "3", created_at: isoTime(-9, 10) },
  ];

  // Work management: two projects with tasks on their boards, support requests and starter automations.
  const STAGES = [{ id: "todo", name: "To do" }, { id: "doing", name: "In progress" }, { id: "review", name: "Review" }, { id: "done", name: "Done", done: true }];
  const projects = [
    { id: uid("8014", 1), workspace_id: WORKSPACE_ID, lead_id: L(0), name: "Dispatch dashboard — phase 2", description: "Fuel report, driver WhatsApp alerts and the monthly management report.", status: "active", stages: STAGES, owner_id: DEMO_USER_ID, start_date: isoDate(-14), due_date: isoDate(21), created_by: DEMO_USER_ID, created_at: isoTime(-14, 9), updated_at: isoTime(-1, 9) },
    { id: uid("8014", 2), workspace_id: WORKSPACE_ID, lead_id: L(9), name: "Solar monitoring portal handover", description: "Training, documentation and the final handover meeting.", status: "active", stages: [{ id: "plan", name: "Planned" }, { id: "doing", name: "Doing" }, { id: "done", name: "Handed over", done: true }], owner_id: people[1].id, start_date: isoDate(-6), due_date: isoDate(12), created_by: DEMO_USER_ID, created_at: isoTime(-6, 9), updated_at: isoTime(-1, 9) },
  ];
  const projectTasks = [
    [0, "Fuel report design", "done", -9, 1, "high", -12],
    [0, "Driver WhatsApp alerts", "doing", 3, 0, "urgent", -10],
    [0, "Monthly management report", "todo", 9, 2, "medium", -8],
    [0, "Test with three drivers", "todo", 12, 1, "medium", -7],
    [0, "Client review of phase 2", "review", 5, 0, "high", -5],
    [1, "Write the user guide", "doing", 2, 1, "medium", -5],
    [1, "Train the operations team", "plan", 8, 2, "medium", -4],
    [1, "Hand over admin logins", "done", -2, 1, "low", -6],
  ];
  projectTasks.forEach(([p, title, stage, due, owner, priority, created], i) => {
    const project = projects[p];
    const done = project.stages.find((s) => s.done).id === stage;
    tasks.push({ id: uid("8015", i + 1), workspace_id: WORKSPACE_ID, lead_id: project.lead_id, project_id: project.id, stage, position: i,
      title, detail: "", priority, due_date: isoDate(due), due_time: "10:00:00", owner_id: people[owner].id,
      completed_at: done ? isoTime(due, 16) : null, created_by: DEMO_USER_ID, created_at: isoTime(created, 9), updated_at: isoTime(-1, 9) });
  });
  tasks.forEach((t) => { if (!("project_id" in t)) Object.assign(t, { project_id: null, stage: null, position: 0 }); });

  const support_requests = [
    { lead: 0, subject: "Drivers can't see today's route", body: "Three drivers say the app shows yesterday's route this morning.", channel: "whatsapp", status: "in_progress", priority: "urgent", owner: 1, opened: -0.2, reply: 0.4, resolved: null },
    { lead: 4, subject: "Change the logo on the booking page", body: "Wants the new gold logo used everywhere.", channel: "email", status: "open", priority: "normal", owner: null, opened: -1.6, reply: null, resolved: null },
    { lead: 9, subject: "Invoice copy for the accounts team", body: "Needs a copy of the March invoice.", channel: "phone", status: "resolved", priority: "low", owner: 2, opened: -6, reply: 2, resolved: 5 },
    { lead: 0, subject: "Add a second admin login", body: "", channel: "in_person", status: "waiting", priority: "normal", owner: 0, opened: -3, reply: 1, resolved: null },
  ].map((r, i) => {
    const opened = new Date(Date.now() + r.opened * 86400000);
    const at = (hours) => hours === null ? null : new Date(opened.getTime() + hours * 3600000).toISOString();
    const updates = r.reply === null ? [] : [{ id: `u${i}a`, kind: "reply", text: r.channel === "phone" ? "Called back and confirmed the details." : "Replied and asked for screenshots.", by: r.owner === null ? "Tolu Adeyemi" : `${people[r.owner].first_name} ${people[r.owner].last_name}`, at: at(r.reply) }];
    if (r.status === "resolved") updates.push({ id: `u${i}b`, kind: "status", text: "Status: Resolved", by: `${people[r.owner].first_name} ${people[r.owner].last_name}`, at: at(r.resolved) });
    return { id: uid("8016", i + 1), workspace_id: WORKSPACE_ID, lead_id: L(r.lead), subject: r.subject, body: r.body || null, channel: r.channel, contact_name: leads[r.lead].contact_name, contact_detail: leads[r.lead].phone,
      status: r.status, priority: r.priority, owner_id: r.owner === null ? null : people[r.owner].id, updates, opened_at: opened.toISOString(),
      first_response_at: at(r.reply), resolved_at: r.status === "resolved" ? at(r.resolved) : null, created_by: DEMO_USER_ID, created_at: opened.toISOString(), updated_at: nowIso() };
  });

  const automations = [
    { id: uid("8017", 1), name: "Kick-off task when a lead is won", trigger: "lead_won", conditions: {}, action: "create_task", action_config: { title: "Kick-off call with {name}", due_in_days: 1, priority: "high", assign: "record_owner" }, enabled: true, run_count: 3, last_run_at: isoTime(-4, 11) },
    { id: uid("8017", 2), name: "Remind the owner of overdue follow-ups", trigger: "follow_up_overdue", conditions: { days: 1 }, action: "notify_owner", action_config: {}, enabled: true, run_count: 7, last_run_at: isoTime(-1, 8) },
    { id: uid("8017", 3), name: "Tell the admins about new support requests", trigger: "request_opened", conditions: {}, action: "notify_admins", action_config: {}, enabled: false, run_count: 0, last_run_at: null },
  ].map((a) => ({ workspace_id: WORKSPACE_ID, created_by: DEMO_USER_ID, created_at: isoTime(-20, 9), updated_at: isoTime(-4, 9), ...a }));
  const automation_runs = [
    { automation_id: automations[0].id, target_table: "leads", target_id: L(4), summary: "Created task: Kick-off call with Adunni Beauty Studio", ran_at: isoTime(-4, 11) },
    { automation_id: automations[1].id, target_table: "leads", target_id: L(1), summary: "Reminded the owner: Follow-up with Kola's Kitchen was due yesterday", ran_at: isoTime(-1, 8) },
  ].map((r, i) => ({ id: uid("8018", i + 1), workspace_id: WORKSPACE_ID, run_key: "", ...r }));

  return { profiles, workspaces, workspace_members, pipeline_stages, leads, tasks, calendar_events, payments, lead_activities, conversations, messages, conversation_user_state, notifications, invitations, saved_analyses, attachments: [], provider_connections: [], lead_stage_history: [], audit_events: [], projects, support_requests, automations, automation_runs };
}

// ─── Storage of the fake database ────────────────────────────────────────────
const isBrowser = typeof window !== "undefined";
let serverDb = null;
let browserDb = null;
let storageObjects = {}; // "bucket/path" -> data URL (browser) or "" (server)

function loadDb() {
  if (!isBrowser) return (serverDb ||= buildSeed());
  if (browserDb) return browserDb;
  try { browserDb = JSON.parse(window.localStorage.getItem(DB_KEY) || "null"); } catch { browserDb = null; }
  const expired = isLiveDemo() && (!browserDb?.startedAt || Date.now() - browserDb.startedAt > LIVE_DEMO_HOURS * 3600 * 1000);
  if (!browserDb?.tables || expired) {
    if (expired) clearAppCaches();
    browserDb = { tables: buildSeed(), files: {}, startedAt: Date.now() };
  }
  storageObjects = browserDb.files || {};
  saveDb();
  return browserDb;
}
function tables() { const db = loadDb(); return isBrowser ? db.tables : db; }
let resetting = false; // set while reset()/empty() reloads, so late writes from this page can't undo the reset
function saveDb() {
  if (!isBrowser || !browserDb || resetting) return;
  browserDb.files = storageObjects;
  try { window.localStorage.setItem(DB_KEY, JSON.stringify(browserDb)); }
  catch { // storage full (big uploads): drop stored files and try again
    browserDb.files = storageObjects = {};
    try { window.localStorage.setItem(DB_KEY, JSON.stringify(browserDb)); } catch {}
  }
}
function table(name) {
  const all = tables();
  if (!all[name]) all[name] = [];
  return all[name];
}

// ─── Live updates (stand-in for Supabase Realtime) ───────────────────────────
const channels = new Set();
function notifyChange(tableName, eventType) {
  for (const ch of channels) {
    for (const listener of ch.listeners) {
      if (listener.table && listener.table !== tableName) continue;
      if (listener.event && listener.event !== "*" && listener.event !== eventType) continue;
      setTimeout(() => { try { listener.callback({ eventType, table: tableName }); } catch {} }, 0);
    }
  }
}

// ─── Query builder (stand-in for supabase.from(...)) ─────────────────────────
const RELATIONS = {
  "workspace_members.profiles": { local: "user_id", foreign: "id" },
  "leads.pipeline_stages": { local: "stage_id", foreign: "id" },
  "leads.profiles": { local: "owner_id", foreign: "id" },
  "tasks.profiles": { local: "owner_id", foreign: "id" },
  "tasks.leads": { local: "lead_id", foreign: "id" },
  "payments.leads": { local: "lead_id", foreign: "id" },
};

function splitTopLevel(text) {
  const parts = []; let depth = 0; let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) { parts.push(current.trim()); current = ""; } else current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function project(tableName, row, columns) {
  if (!columns || columns.trim() === "*") return clone(row);
  const out = {};
  for (const part of splitTopLevel(columns)) {
    const embed = part.match(/^(?:(\w+):)?(\w+)(?:!\w+)?\((.*)\)$/s);
    if (embed) {
      const [, alias, relation, inner] = embed;
      const rel = RELATIONS[`${tableName}.${relation}`] || { local: `${relation.replace(/s$/, "")}_id`, foreign: "id" };
      const match = table(relation).find((item) => item[rel.foreign] === row[rel.local]);
      out[alias || relation] = match ? project(relation, match, inner) : null;
      continue;
    }
    if (part === "*") { Object.assign(out, clone(row)); continue; }
    const [name, alias] = part.split(":").map((s) => s.trim()).reverse();
    const column = name.split("::")[0];
    out[alias || column] = clone(row[column]) ?? null;
  }
  return out;
}

const compare = (a, b) => (a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : a < b ? -1 : 1);
const likeToRegex = (pattern, flags) => new RegExp(`^${String(pattern).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, flags);

function applyDefaults(tableName, row) {
  const base = { id: row.id || newId(), created_at: row.created_at || nowIso(), ...row };
  if (["leads", "tasks", "calendar_events", "payments", "workspaces", "profiles"].includes(tableName)) base.updated_at = base.updated_at || base.created_at;
  if (["leads", "tasks", "calendar_events", "payments", "lead_activities", "conversations", "invitations"].includes(tableName)) base.created_by = base.created_by || currentUserId();
  if (tableName === "leads") {
    const stages = table("pipeline_stages").filter((s) => s.workspace_id === base.workspace_id).sort((a, b) => a.position - b.position);
    base.stage_id = base.stage_id || stages[0]?.id || null;
    base.currency = base.currency || table("workspaces").find((w) => w.id === base.workspace_id)?.currency || "USD";
    base.record_type = base.record_type || "lead";
    base.value_minor = base.value_minor ?? 0;
  }
  if (tableName === "payments") { base.currency = base.currency || "USD"; base.source = base.source || "manual"; base.status = base.status || "expected"; }
  if (tableName === "messages") base.sent_at = base.sent_at || nowIso();
  if (tableName === "workspace_members") { base.role = base.role || "member"; base.status = base.status || "active"; delete base.id; }
  if (tableName === "conversation_user_state") delete base.id;
  if (["projects", "support_requests", "automations"].includes(tableName)) { base.updated_at = base.updated_at || base.created_at; base.created_by = base.created_by || currentUserId(); }
  if (tableName === "projects") { base.status = base.status || "active"; base.stages = base.stages || [{ id: "todo", name: "To do" }, { id: "doing", name: "In progress" }, { id: "review", name: "Review" }, { id: "done", name: "Done", done: true }]; }
  if (tableName === "support_requests") { Object.assign(base, { status: base.status || "open", priority: base.priority || "normal", channel: base.channel || "other", updates: base.updates || [] }); base.opened_at = nowIso(); base.first_response_at = null; base.resolved_at = null; demoRequestTimes(base); }
  if (tableName === "automations") { base.enabled = base.enabled !== false; base.run_count = 0; base.last_run_at = null; }
  if (tableName === "tasks") demoPlaceTask(base, null);
  if (tableName === "campaigns") {
    base.updated_at = base.updated_at || base.created_at; base.created_by = base.created_by || currentUserId();
    Object.assign(base, { status: base.status || "draft", channel: base.channel || "email", audience: base.audience || {}, total_count: 0, sent_count: 0, failed_count: 0, skipped_count: 0 });
  }
  return base;
}

function afterInsert(tableName, row) {
  // Mirrors the database triggers that matter to the screens.
  if (tableName === "payments") {
    table("lead_activities").push({ id: newId(), workspace_id: row.workspace_id, lead_id: row.lead_id, payment_id: row.id, type: "payment", title: `Payment ${row.status}: ${row.service || "Payment"}`, note: null, created_by: row.created_by, created_at: nowIso() });
    notifyChange("lead_activities", "INSERT");
  }
  if (tableName === "messages") {
    const convo = table("conversations").find((c) => c.id === row.conversation_id);
    if (convo) convo.last_message_at = row.sent_at;
  }
  if (tableName === "support_requests") demoAutomations("request_opened", row);
}

// ─── Work management (mirrors 202612190001_work_management.sql) ──────────────
function demoPlaceTask(task, before) {
  if (!task.project_id) { task.stage = null; return; }
  const project = table("projects").find((p) => p.id === task.project_id);
  if (!project) return;
  const done = project.stages.find((s) => s.done)?.id; const first = project.stages[0]?.id;
  if (!task.stage || !project.stages.some((s) => s.id === task.stage)) task.stage = task.completed_at ? done : first;
  const stageChanged = !before || before.stage !== task.stage || before.project_id !== task.project_id;
  const doneChanged = before && Boolean(before.completed_at) !== Boolean(task.completed_at);
  if (doneChanged && !stageChanged) task.stage = task.completed_at ? done : (before.stage === done ? first : before.stage || first);
  else if (stageChanged) {
    if (task.stage === done && !task.completed_at) task.completed_at = nowIso();
    else if (task.stage !== done && task.completed_at) task.completed_at = null;
  }
}
function demoRequestTimes(row, before) {
  if (before) { row.opened_at = before.opened_at; row.first_response_at = before.first_response_at; row.resolved_at = before.resolved_at; }
  if (!row.first_response_at && (row.status !== "open" || (row.updates || []).some((u) => u.kind === "reply"))) row.first_response_at = nowIso();
  if (row.status === "resolved" && !row.resolved_at) row.resolved_at = nowIso();
  if (row.status !== "resolved") row.resolved_at = null;
}
function demoAct(rule, targetTable, target, runKey, info) {
  const runs = table("automation_runs");
  if (runs.some((r) => r.automation_id === rule.id && r.target_id === target.id && r.run_key === runKey)) return false;
  const members = table("workspace_members").filter((m) => m.workspace_id === rule.workspace_id && m.status === "active");
  let summary;
  if (rule.action === "create_task") {
    const cfg = rule.action_config || {};
    const owner = cfg.assign === "member" && cfg.member_id ? cfg.member_id : info.owner || rule.created_by;
    const title = String(cfg.title || "Follow up with {name}").replace("{name}", info.label || "this record").slice(0, 200);
    const due = new Date(); due.setDate(due.getDate() + Math.min(Math.max(Number(cfg.due_in_days ?? 1), 0), 365));
    table("tasks").push({ id: newId(), workspace_id: rule.workspace_id, lead_id: info.lead || null, project_id: null, stage: null, position: 0, title, detail: `Created by the automation “${rule.name}”.`, priority: ["urgent", "high", "medium", "low"].includes(cfg.priority) ? cfg.priority : "medium", due_date: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`, due_time: null, owner_id: members.some((m) => m.user_id === owner) ? owner : null, completed_at: null, created_by: rule.created_by, created_at: nowIso(), updated_at: nowIso() });
    summary = `Created task: ${title}`;
    setTimeout(() => notifyChange("tasks", "INSERT"), 0);
  } else {
    const to = members.filter((m) => rule.action === "notify_team" || (rule.action === "notify_admins" ? ["owner", "admin"].includes(m.role) : m.user_id === (info.owner || rule.created_by)));
    to.forEach((m) => table("notifications").push({ id: newId(), workspace_id: rule.workspace_id, user_id: m.user_id, type: "automation", title: rule.name, detail: info.detail, href: info.href, payload: { automation_id: rule.id }, read_at: null, created_at: nowIso() }));
    summary = `${rule.action === "notify_owner" ? "Reminded the owner" : rule.action === "notify_admins" ? "Told the admins" : "Told the team"}: ${info.detail}`;
    setTimeout(() => notifyChange("notifications", "INSERT"), 0);
  }
  runs.unshift({ id: newId(), workspace_id: rule.workspace_id, automation_id: rule.id, target_table: targetTable, target_id: target.id, run_key: runKey, summary: summary.slice(0, 300), ran_at: nowIso() });
  rule.run_count = (rule.run_count || 0) + 1; rule.last_run_at = nowIso();
  setTimeout(() => { notifyChange("automation_runs", "INSERT"); notifyChange("automations", "UPDATE"); }, 0);
  return true;
}
function demoAutomations(kind, row, before) {
  const rules = table("automations").filter((a) => a.workspace_id === row.workspace_id && a.enabled);
  if (kind === "request_opened") {
    rules.filter((a) => a.trigger === "request_opened").forEach((a) => demoAct(a, "support_requests", row, "opened", { lead: row.lead_id, owner: row.owner_id, label: row.subject, href: `/support?open=${row.id}`, detail: `New support request: ${row.subject}` }));
    return;
  }
  if (kind === "lead_stage" && before && before.stage_id !== row.stage_id) {
    const stage = table("pipeline_stages").find((s) => s.id === row.stage_id);
    const old = table("pipeline_stages").find((s) => s.id === before.stage_id);
    rules.forEach((a) => {
      const won = a.trigger === "lead_won" && stage?.terminal_type === "won" && old?.terminal_type !== "won";
      const moved = a.trigger === "stage_changed" && (!a.conditions?.stage_id || a.conditions.stage_id === row.stage_id);
      if (won || moved) demoAct(a, "leads", row, `${a.trigger}:${row.stage_id}:${Date.now()}`, { lead: row.id, owner: row.owner_id, label: row.business_name, href: `/leads?open=${row.id}`, detail: `${row.business_name}${won ? " was won" : ` moved to ${stage?.name || "a new stage"}`}` });
    });
  }
}
function demoTimeAutomations(ws) {
  const today = new Date(); const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const daysAgo = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return key(d); };
  let n = 0;
  table("automations").filter((a) => a.workspace_id === ws && a.enabled).forEach((a) => {
    const days = Math.min(Math.max(Number(a.conditions?.days ?? 1), 0), 60);
    if (a.trigger === "follow_up_overdue") table("leads").filter((l) => l.workspace_id === ws && l.follow_up_date && l.follow_up_date <= daysAgo(days) && l.follow_up_date > daysAgo(60) && !l.archived && l.record_type === "lead")
      .forEach((l) => { if (demoAct(a, "leads", l, `follow_up:${l.follow_up_date}`, { lead: l.id, owner: l.owner_id, label: l.business_name, href: `/leads?open=${l.id}`, detail: `Follow-up with ${l.business_name} was due ${l.follow_up_date}` })) n += 1; });
    if (a.trigger === "task_overdue") table("tasks").filter((t) => t.workspace_id === ws && !t.completed_at && t.due_date && t.due_date <= daysAgo(days) && t.due_date > daysAgo(60))
      .forEach((t) => { if (demoAct(a, "tasks", t, `due:${t.due_date}`, { lead: t.lead_id, owner: t.owner_id, label: t.title, href: "/tasks", detail: `Overdue task: ${t.title}` })) n += 1; });
    if (a.trigger === "request_no_reply") table("support_requests").filter((q) => q.workspace_id === ws && !q.first_response_at && q.status !== "resolved" && Date.now() - new Date(q.opened_at) >= Math.min(Math.max(Number(a.conditions?.hours ?? 24), 1), 720) * 3600000)
      .forEach((q) => { if (demoAct(a, "support_requests", q, "no_reply", { lead: q.lead_id, owner: q.owner_id, label: q.subject, href: `/support?open=${q.id}`, detail: `No reply yet: ${q.subject}` })) n += 1; });
  });
  if (n) saveDb();
  return n;
}

function afterUpdate(tableName, row, before) {
  if (tableName === "tasks") demoPlaceTask(row, before);
  if (tableName === "support_requests") demoRequestTimes(row, before);
  if (tableName === "automations") { row.run_count = before.run_count; row.last_run_at = before.last_run_at; }
  if (tableName === "leads") demoAutomations("lead_stage", row, before);
  if (tableName === "projects" && JSON.stringify(before.stages) !== JSON.stringify(row.stages)) {
    table("tasks").filter((t) => t.project_id === row.id && !row.stages.some((s) => s.id === t.stage)).forEach((t) => { const b = clone(t); t.stage = null; demoPlaceTask(t, b); });
    setTimeout(() => notifyChange("tasks", "UPDATE"), 0);
  }
}

class Query {
  constructor(tableName) {
    this.tableName = tableName;
    this.filters = [];
    this.orders = [];
    this.action = "select";
    this.columns = "*";
    this.returning = false;
    this.mode = "many";
    this.limitCount = null;
    this.rangeFrom = null;
    this.countMode = null;
    this.head = false;
  }
  select(columns = "*", options = {}) {
    if (this.action === "select") this.columns = columns;
    else { this.returning = true; this.returnColumns = columns; }
    this.countMode = options.count || null; this.head = Boolean(options.head);
    return this;
  }
  insert(values) { this.action = "insert"; this.payload = Array.isArray(values) ? values : [values]; return this; }
  upsert(values, options = {}) { this.action = "upsert"; this.payload = Array.isArray(values) ? values : [values]; this.onConflict = options.onConflict; return this; }
  update(values) { this.action = "update"; this.payload = values; return this; }
  delete() { this.action = "delete"; return this; }
  // filters
  eq(column, value) { this.filters.push((r) => String(r[column]) === String(value) && r[column] !== null && r[column] !== undefined); return this; }
  neq(column, value) { this.filters.push((r) => String(r[column]) !== String(value)); return this; }
  gt(column, value) { this.filters.push((r) => r[column] > value); return this; }
  gte(column, value) { this.filters.push((r) => r[column] >= value); return this; }
  lt(column, value) { this.filters.push((r) => r[column] < value); return this; }
  lte(column, value) { this.filters.push((r) => r[column] <= value); return this; }
  in(column, values) { const set = new Set((values || []).map(String)); this.filters.push((r) => set.has(String(r[column]))); return this; }
  is(column, value) { this.filters.push((r) => (value === null ? r[column] === null || r[column] === undefined : r[column] === value)); return this; }
  like(column, pattern) { const re = likeToRegex(pattern, ""); this.filters.push((r) => re.test(String(r[column] ?? ""))); return this; }
  ilike(column, pattern) { const re = likeToRegex(pattern, "i"); this.filters.push((r) => re.test(String(r[column] ?? ""))); return this; }
  match(object) { Object.entries(object || {}).forEach(([k, v]) => this.eq(k, v)); return this; }
  not(column, operator, value) { const inner = new Query(this.tableName); inner[operator]?.(column, value); const test = inner.filters[0] || (() => false); this.filters.push((r) => !test(r)); return this; }
  filter(column, operator, value) { this[operator]?.(column, value); return this; }
  contains() { return this; }
  or() { return this; } // not used by Flowbase; ignored in demo mode
  textSearch() { return this; }
  // shaping
  order(column, options = {}) { this.orders.push({ column, ascending: options.ascending !== false, nullsFirst: Boolean(options.nullsFirst) }); return this; }
  limit(count) { this.limitCount = count; return this; }
  range(from, to) { this.rangeFrom = from; this.limitCount = to - from + 1; return this; }
  single() { this.mode = "single"; return this; }
  maybeSingle() { this.mode = "maybeSingle"; return this; }
  abortSignal() { return this; }
  returns() { return this; }

  matches(row) { return this.filters.every((test) => test(row)); }

  run() {
    const rows = table(this.tableName);
    let result = [];
    let changed = null;
    if (this.action === "select") {
      result = rows.filter((r) => this.matches(r));
    } else if (this.action === "insert") {
      result = this.payload.map((value) => applyDefaults(this.tableName, clone(value)));
      rows.push(...result); result.forEach((row) => afterInsert(this.tableName, row)); changed = "INSERT";
    } else if (this.action === "upsert") {
      const keys = (this.onConflict || (this.tableName === "workspace_members" ? "workspace_id,user_id" : "id")).split(",").map((k) => k.trim());
      result = this.payload.map((value) => {
        const existing = rows.find((r) => keys.every((k) => String(r[k]) === String(value[k])));
        if (existing) { const before = clone(existing); Object.assign(existing, clone(value), existing.updated_at !== undefined ? { updated_at: nowIso() } : {}); afterUpdate(this.tableName, existing, before); return existing; }
        const row = applyDefaults(this.tableName, clone(value)); rows.push(row); afterInsert(this.tableName, row); return row;
      });
      changed = "UPDATE";
    } else if (this.action === "update") {
      result = rows.filter((r) => this.matches(r));
      result.forEach((r) => { const before = clone(r); Object.assign(r, clone(this.payload), r.updated_at !== undefined ? { updated_at: nowIso() } : {}); afterUpdate(this.tableName, r, before); });
      changed = "UPDATE";
    } else if (this.action === "delete") {
      result = rows.filter((r) => this.matches(r));
      const removed = new Set(result);
      tables()[this.tableName] = rows.filter((r) => !removed.has(r));
      if (this.tableName === "payments") {
        const ids = new Set(result.map((r) => r.id));
        tables().lead_activities = table("lead_activities").filter((a) => !ids.has(a.payment_id));
      }
      if (this.tableName === "projects") {
        const ids = new Set(result.map((r) => r.id));
        tables().tasks = table("tasks").filter((t) => !ids.has(t.project_id));
        setTimeout(() => notifyChange("tasks", "DELETE"), 0);
      }
      changed = "DELETE";
    }
    if (changed) { saveDb(); notifyChange(this.tableName, changed); }

    const wantsRows = this.action === "select" || this.returning;
    if (!wantsRows) return { data: null, error: null, count: null, status: 204 };
    let out = [...result];
    for (const { column, ascending, nullsFirst } of [...this.orders].reverse()) {
      out.sort((a, b) => {
        const an = a[column] === null || a[column] === undefined; const bn = b[column] === null || b[column] === undefined;
        if (an || bn) return an && bn ? 0 : (an ? (nullsFirst ? -1 : 1) : (nullsFirst ? 1 : -1));
        return ascending ? compare(a[column], b[column]) : compare(b[column], a[column]);
      });
    }
    const total = out.length;
    if (this.rangeFrom !== null) out = out.slice(this.rangeFrom);
    if (this.limitCount !== null) out = out.slice(0, this.limitCount);
    const columns = this.action === "select" ? this.columns : this.returnColumns;
    out = out.map((row) => project(this.tableName, row, columns));
    const count = this.countMode ? total : null;
    if (this.head) return { data: null, error: null, count, status: 200 };
    if (this.mode === "single") {
      if (out.length !== 1) return { data: null, error: { message: `Demo mode: expected 1 row from ${this.tableName}, found ${out.length}.`, code: "PGRST116" }, count, status: 406 };
      return { data: out[0], error: null, count, status: 200 };
    }
    if (this.mode === "maybeSingle") return { data: out[0] ?? null, error: null, count, status: 200 };
    return { data: out, error: null, count, status: 200 };
  }

  then(resolve, reject) {
    let outcome;
    try { outcome = this.run(); } catch (error) { outcome = { data: null, error: { message: error.message } }; }
    return Promise.resolve(outcome).then(resolve, reject);
  }
  catch(reject) { return this.then(undefined, reject); }
  finally(callback) { return this.then((v) => { callback?.(); return v; }, (e) => { callback?.(); throw e; }); }
}

// ─── Plans (stand-in for workspace_billing) ──────────────────────────────────
function demoPlanRow(ws) {
  let row = table("workspace_plans").find((r) => r.workspace_id === ws);
  if (!row) { row = { workspace_id: ws, plan_code: "solo", extra_people: 0, paid_until: null, requested_plan: null, requested_at: null, requested_cycle: null, on_trial: false, trial_used: false }; table("workspace_plans").push(row); }
  return row;
}
function demoBilling(ws) {
  const row = demoPlanRow(ws);
  const ended = row.plan_code !== "solo" && row.paid_until && new Date(row.paid_until).getTime() < Date.now() - (row.on_trial ? 0 : 7 * 864e5);
  const effective = ended ? "solo" : row.plan_code;
  const plan = DEMO_PLANS.find((p) => p.code === effective) || DEMO_PLANS[0];
  const people = table("workspace_members").filter((m) => m.workspace_id === ws && m.status === "active").length
    + table("invitations").filter((i) => i.workspace_id === ws && !i.accepted_at && new Date(i.expires_at) > new Date()).length;
  const clients = table("leads").filter((l) => l.workspace_id === ws && ["client", "business"].includes(l.record_type) && !l.archived).length;
  return {
    plan: row.plan_code, effective_plan: effective, extra_people: row.extra_people || 0, paid_until: row.paid_until,
    requested_plan: row.requested_plan, requested_at: row.requested_at, requested_cycle: row.requested_cycle || null,
    on_trial: !!row.on_trial, trial_used: !!row.trial_used, enforced: false, payment_details: null, contact: "plugnetwebenterprise@gmail.com",
    people_used: people, people_allowed: plan.max_people == null ? null : Math.min(plan.max_people, (plan.included_people || 1) + (row.extra_people || 0)),
    clients_used: clients, clients_allowed: plan.max_clients, plans: DEMO_PLANS,
  };
}

// ─── Database functions (stand-in for supabase.rpc(...)) ─────────────────────
function rpc(name, args = {}) {
  const ok = (data) => Promise.resolve({ data, error: null });
  const fail = (message) => Promise.resolve({ data: null, error: { message } });
  const userId = currentUserId();
  switch (name) {
    case "create_workspace": {
      const id = newId();
      table("workspaces").push({ id, name: args.p_name || "My workspace", currency: args.p_currency || "USD", timezone: args.p_timezone || "UTC", created_by: userId, created_at: nowIso(), updated_at: nowIso() });
      table("workspace_members").push({ workspace_id: id, user_id: userId, role: "owner", status: "active", job_title: null, created_at: nowIso() });
      ["New", "Contacted", "Qualified", "Proposal", "Won"].forEach((stage, i) => table("pipeline_stages").push({ id: newId(), workspace_id: id, name: stage, position: i + 1, terminal_type: stage === "Won" ? "won" : "open", created_at: nowIso() }));
      const profile = table("profiles").find((p) => p.id === userId); if (profile) profile.last_workspace_id = id;
      saveDb(); return ok(id);
    }
    case "apply_workspace_default_currency": {
      const ws = table("workspaces").find((w) => w.id === args.p_workspace);
      if (ws) ws.currency = args.p_currency;
      table("payments").filter((p) => p.workspace_id === args.p_workspace).forEach((p) => { p.currency = args.p_currency; });
      saveDb(); notifyChange("payments", "UPDATE"); return ok(null);
    }
    case "create_invitation": {
      table("invitations").push({ id: newId(), workspace_id: args.p_workspace, email: args.p_email, role: args.p_role || "member", token_hash: "demo", invited_by: userId, expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), accepted_at: null, created_at: nowIso() });
      saveDb(); notifyChange("invitations", "INSERT"); return ok("demo-invite-token");
    }
    case "accept_invitation": return ok(WORKSPACE_ID);
    case "set_member_edit_access": {
      const me = table("workspace_members").find((m) => m.workspace_id === args.p_workspace && m.user_id === userId);
      if (!me || !["owner", "admin"].includes(me.role)) return fail("Only workspace owners and admins can change edit access.");
      const row = table("workspace_members").find((m) => m.workspace_id === args.p_workspace && m.user_id === args.p_user);
      if (row && row.role === "member") row.can_edit = Boolean(args.p_allowed);
      saveDb(); notifyChange("workspace_members", "UPDATE"); return ok(null);
    }
    case "request_edit_access": {
      const admins = table("workspace_members").filter((m) => m.workspace_id === args.p_workspace && m.status === "active" && ["owner", "admin"].includes(m.role) && m.user_id !== userId);
      for (const admin of admins) table("notifications").push({ id: newId(), workspace_id: args.p_workspace, user_id: admin.user_id, type: "edit_request", title: "A teammate is asking for edit access", detail: args.p_detail || null, href: "/team", payload: { requester: userId }, read_at: null, created_at: nowIso() });
      saveDb(); return ok(admins.length || 1);
    }
    case "workspace_billing": return ok(demoBilling(args.ws));
    case "plan_allows": return ok(true);
    case "request_plan": {
      const me = table("workspace_members").find((m) => m.workspace_id === args.ws && m.user_id === userId);
      if (me?.role !== "owner") return fail("Only the workspace owner can change the plan");
      const row = demoPlanRow(args.ws);
      if (args.p_plan === "solo") {
        const b = demoBilling(args.ws);
        if (b.people_used > 1) return fail("Solo is for one person. Remove other team members and pending invites first.");
        if (b.clients_used > 100) return fail("Solo allows 100 clients and businesses. Archive some first.");
        Object.assign(row, { plan_code: "solo", paid_until: null, extra_people: 0, on_trial: false, requested_plan: null, requested_at: null, requested_cycle: null });
      } else Object.assign(row, { requested_plan: args.p_plan, requested_at: nowIso() });
      saveDb(); return ok(demoBilling(args.ws));
    }
    case "request_plan_cycle": {
      if (!["monthly", "yearly"].includes(args.p_cycle || "monthly")) return fail("Choose monthly or yearly");
      const res = rpc("request_plan", { ws: args.ws, p_plan: args.p_plan });
      return res.then((r) => {
        if (r.error) return r;
        demoPlanRow(args.ws).requested_cycle = ["solo", "enterprise"].includes(args.p_plan) ? null : (args.p_cycle || "monthly");
        saveDb(); return { data: demoBilling(args.ws), error: null };
      });
    }
    case "start_plan_trial": {
      const me = table("workspace_members").find((m) => m.workspace_id === args.ws && m.user_id === userId);
      if (me?.role !== "owner") return fail("Only the workspace owner can change the plan");
      const target = DEMO_PLANS.find((p) => p.code === args.p_plan);
      if (!target?.trial_days) return fail("This plan has no free trial");
      const row = demoPlanRow(args.ws);
      if (row.trial_used) return fail("This workspace has already used its free trial");
      if (demoBilling(args.ws).effective_plan !== "solo") return fail("Trials are for workspaces on Solo");
      Object.assign(row, { plan_code: target.code, paid_until: new Date(Date.now() + target.trial_days * 864e5).toISOString(), on_trial: true, trial_used: true, extra_people: 0, requested_plan: null, requested_at: null, requested_cycle: null });
      saveDb(); return ok(demoBilling(args.ws));
    }
    case "cancel_plan_request": {
      const me = table("workspace_members").find((m) => m.workspace_id === args.ws && m.user_id === userId);
      if (me?.role !== "owner") return fail("Only the workspace owner can change the plan");
      Object.assign(demoPlanRow(args.ws), { requested_plan: null, requested_at: null, requested_cycle: null }); saveDb(); return ok(demoBilling(args.ws));
    }
    case "import_legacy_notifications": return ok(0);
    case "run_my_automations": return ok(demoTimeAutomations(args.ws));
    case "dashboard_summary": return ok({});
    default: return fail(`Demo mode: the database function "${name}" is not available.`);
  }
}

// ─── Login (stand-in for supabase.auth) ──────────────────────────────────────
function readAuthCookie(cookieSource) {
  if (isLiveDemo(cookieSource || undefined)) return "in"; // live-demo visitors are always signed in as the sample user
  if (cookieSource) return cookieSource(DEMO_AUTH_COOKIE);
  if (!isBrowser) return undefined;
  return readCookie(DEMO_AUTH_COOKIE);
}
function setAuthCookie(value) {
  if (isBrowser) document.cookie = `${DEMO_AUTH_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
}
let cookieReader = null;
function currentUserId() { return readAuthCookie(cookieReader) === "out" ? null : DEMO_USER_ID; }
function currentUser() {
  const id = currentUserId();
  if (!id) return null;
  const profile = table("profiles").find((p) => p.id === id) || {};
  return {
    id, aud: "authenticated", role: "authenticated", email: profile.email || DEMO_EMAIL, email_confirmed_at: profile.created_at,
    app_metadata: { provider: "email" }, user_metadata: { first_name: profile.first_name, last_name: profile.last_name },
    created_at: profile.created_at || nowIso(),
  };
}
function currentSession() {
  const user = currentUser();
  return user ? { access_token: "demo-access-token", refresh_token: "demo-refresh-token", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user } : null;
}
const authListeners = new Set();
function emitAuth(event) { const session = currentSession(); authListeners.forEach((cb) => setTimeout(() => cb(event, session), 0)); }
const mfaFactors = [];

const auth = {
  getUser: async () => ({ data: { user: currentUser() }, error: null }),
  getSession: async () => ({ data: { session: currentSession() }, error: null }),
  onAuthStateChange(callback) {
    authListeners.add(callback);
    setTimeout(() => callback("INITIAL_SESSION", currentSession()), 0);
    return { data: { subscription: { id: newId(), unsubscribe: () => authListeners.delete(callback) } } };
  },
  async signInWithPassword() { setAuthCookie("in"); emitAuth("SIGNED_IN"); return { data: { user: currentUser(), session: currentSession() }, error: null }; },
  async signUp() { setAuthCookie("in"); emitAuth("SIGNED_IN"); return { data: { user: currentUser(), session: currentSession() }, error: null }; },
  async signInWithOAuth() { setAuthCookie("in"); if (isBrowser) window.location.assign("/dashboard"); return { data: { provider: "google", url: "/dashboard" }, error: null }; },
  async signInWithOtp() { setAuthCookie("in"); emitAuth("SIGNED_IN"); return { data: {}, error: null }; },
  async signOut() { setAuthCookie("out"); emitAuth("SIGNED_OUT"); return { error: null }; },
  async exchangeCodeForSession() { return { data: { session: currentSession() }, error: null }; },
  async updateUser(attributes = {}) { if (attributes.data) Object.assign(table("profiles").find((p) => p.id === currentUserId()) || {}, attributes.data); saveDb(); return { data: { user: currentUser() }, error: null }; },
  async resetPasswordForEmail() { return { data: {}, error: null }; },
  async refreshSession() { return { data: { session: currentSession(), user: currentUser() }, error: null }; },
  mfa: {
    async listFactors() { return { data: { all: mfaFactors, totp: mfaFactors }, error: null }; },
    async enroll() {
      const factor = { id: newId(), factor_type: "totp", status: "unverified", friendly_name: "Flowbase" };
      mfaFactors.push(factor);
      const qr = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#fff"/><text x="80" y="86" font-size="14" text-anchor="middle" font-family="sans-serif">Demo QR</text></svg>');
      return { data: { id: factor.id, type: "totp", totp: { qr_code: qr, secret: "DEMOSECRET123456", uri: "otpauth://totp/Flowbase:demo" } }, error: null };
    },
    async challengeAndVerify({ factorId }) { const f = mfaFactors.find((x) => x.id === factorId); if (f) f.status = "verified"; return { data: {}, error: null }; },
    async unenroll({ factorId }) { const i = mfaFactors.findIndex((x) => x.id === factorId); if (i >= 0) mfaFactors.splice(i, 1); return { data: {}, error: null }; },
    async getAuthenticatorAssuranceLevel() { return { data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }; },
  },
};

// ─── File storage (stand-in for supabase.storage) ────────────────────────────
const PLACEHOLDER = "/avatar.svg";
function readAsDataUrl(file) {
  return new Promise((resolve) => {
    if (!isBrowser || !file || typeof FileReader === "undefined") return resolve("");
    if (file.size > 1_500_000) return resolve(URL.createObjectURL(file)); // too big to keep; works until reload
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}
function bucket(name) {
  const key = (path) => `${name}/${path}`;
  return {
    async upload(path, file) { loadDb(); storageObjects[key(path)] = await readAsDataUrl(file); saveDb(); return { data: { path }, error: null }; },
    async update(path, file) { return this.upload(path, file); },
    async createSignedUrl(path) { loadDb(); return { data: { signedUrl: storageObjects[key(path)] || PLACEHOLDER }, error: null }; },
    async createSignedUrls(paths) { loadDb(); return { data: paths.map((p) => ({ path: p, signedUrl: storageObjects[key(p)] || PLACEHOLDER })), error: null }; },
    getPublicUrl(path) { return { data: { publicUrl: storageObjects[key(path)] || PLACEHOLDER } }; },
    async download(path) { return { data: storageObjects[key(path)] ? await (await fetch(storageObjects[key(path)])).blob() : null, error: null }; },
    async remove(paths) { loadDb(); paths.forEach((p) => delete storageObjects[key(p)]); saveDb(); return { data: paths.map((p) => ({ name: p })), error: null }; },
    async list() { return { data: [], error: null }; },
  };
}

// ─── Campaigns: pretend to send (nothing leaves the browser) ─────────────────
async function demoSendCampaign({ campaignId }) {
  loadDb();
  const campaign = table("campaigns").find((c) => c.id === campaignId);
  if (!campaign) return { error: "Campaign not found." };
  if (["sent", "failed", "cancelled"].includes(campaign.status)) return { ok: true, done: true, status: campaign.status };
  const stageById = new Map(table("pipeline_stages").map((stage) => [stage.id, stage]));
  const people = table("leads").filter((lead) => lead.workspace_id === campaign.workspace_id).map((lead) => personFromRow(lead, stageById));
  const { recipients, skipped } = buildAudience(people, campaign.audience, campaign.channel);
  if (!recipients.length) return { error: `No one in this audience has a usable ${CHANNELS[campaign.channel].addressLabel}.` };
  const now = nowIso();
  recipients.forEach((r) => {
    table("campaign_recipients").push({ id: newId(), workspace_id: campaign.workspace_id, campaign_id: campaign.id, lead_id: r.leadId, name: r.contact || r.name, address: r.address, status: "sent", error: null, provider_id: "demo", sent_at: now, created_at: now });
    table("lead_activities").push({ id: newId(), workspace_id: campaign.workspace_id, lead_id: r.leadId, payment_id: null, type: "system", title: `${CHANNELS[campaign.channel].label} campaign: ${campaign.name}`, note: campaign.channel === "email" ? campaign.subject : campaign.body?.slice(0, 300) || null, created_by: currentUserId(), created_at: now });
  });
  Object.assign(campaign, { status: "sent", started_at: now, finished_at: now, total_count: recipients.length, sent_count: recipients.length, failed_count: 0, skipped_count: skipped.noAddress + skipped.optedOut + skipped.duplicate, sent_by: currentUserId(), updated_at: now });
  saveDb(); notifyChange("campaigns", "UPDATE"); notifyChange("lead_activities", "INSERT");
  return { ok: true, done: true, sent: recipients.length, failed: 0, pending: 0, total: recipients.length, status: "sent", demo: true };
}

// ─── Browser-only extras: invitations endpoint + console helpers ─────────────
let extrasInstalled = false;
function installBrowserExtras() {
  if (!isBrowser || extrasInstalled) return;
  extrasInstalled = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (!isDemoActive()) return originalFetch(input, init); // the demo was ended on this page
    const url = typeof input === "string" ? input : input?.url || "";
    const path = url.startsWith("http") ? new URL(url).pathname : url.split("?")[0];
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path === "/api/invitations/send") {
      const body = JSON.parse(init?.body || "{}");
      await rpc("create_invitation", { p_workspace: body.workspaceId, p_email: body.email, p_role: body.role });
      return json({ sent: true, demo: true });
    }
    if (path === "/api/campaigns/channels") {
      const demoChannel = { ready: true, missing: [], demo: true };
      return json({ email: { ...demoChannel, provider: "Resend" }, sms: { ...demoChannel, provider: "Termii" }, whatsapp: { ...demoChannel, provider: "WhatsApp Cloud API" }, scheduler: true, demo: true });
    }
    if (path === "/api/campaigns/send") return json(await demoSendCampaign(JSON.parse(init?.body || "{}")));
    if (path === "/api/reports/preview") {
      const { workspaceId, schedule = {} } = JSON.parse(init?.body || "{}");
      const db = createDemoClient();
      const { data: ws } = await db.from("workspaces").select("timezone").eq("id", workspaceId).maybeSingle();
      const report = await buildReport(db, workspaceId, reportPeriod(schedule.frequency, ws?.timezone || "UTC", new Date()), schedule.include || {});
      const email = renderReportEmail(report, { origin: window.location.origin, scheduleText: describeSchedule(schedule) });
      return json({ subject: email.subject, html: email.html, demo: true });
    }
    if (path === "/api/reports/send-test") return json({ ok: true, to: "you (demo: nothing is really sent)", demo: true });
    if (path === "/api/whatsapp/send") {
      loadDb();
      const { leadId, template } = JSON.parse(init?.body || "{}");
      const lead = table("leads").find((row) => row.id === leadId);
      if (!lead) return json({ error: "Record not found." });
      const to = String(lead.phone || "").replace(/\D/g, "").replace(/^0/, "234");
      const row = { id: newId(), workspace_id: lead.workspace_id, lead_id: lead.id, payment_id: null, type: "system", title: "WhatsApp sent from Flowbase", note: `Template ${template} to +${to}`, created_by: currentUserId(), created_at: nowIso() };
      table("lead_activities").push(row); saveDb(); notifyChange("lead_activities", "INSERT");
      return json({ ok: true, activityId: row.id, createdAt: row.created_at, to, demo: true });
    }
    if (path === "/api/integrations/status") return json({ providers: [] });
    if (path === "/api/integrations/sync" || path === "/api/integrations/disconnect") return json({ error: "Calendar sync is not available in demo mode." }, 503);
    if (path.startsWith("/api/")) return json({ error: "This is not available in the live demo." }, 403);
    return originalFetch(input, init);
  };
  window.flowbaseDemo = {
    reset() { resetting = true; window.localStorage.removeItem(DB_KEY); Object.keys(window.localStorage).filter((k) => k.startsWith("flowbase:")).forEach((k) => window.localStorage.removeItem(k)); setAuthCookie("in"); window.location.reload(); },
    empty() { resetting = true; window.localStorage.setItem(DB_KEY, JSON.stringify({ tables: buildSeed(true), files: {} })); Object.keys(window.localStorage).filter((k) => k.startsWith("flowbase:")).forEach((k) => window.localStorage.removeItem(k)); setAuthCookie("in"); window.location.reload(); },
    data: () => tables(),
    // Try the app as another role: flowbaseDemo.actAs("member"), ("member", true) for a member with edit access, ("viewer"), ("owner")
    actAs(role = "owner", canEdit = false) {
      const row = table("workspace_members").find((m) => m.user_id === DEMO_USER_ID && m.workspace_id === WORKSPACE_ID);
      if (row) { row.role = role; row.can_edit = Boolean(canEdit); saveDb(); }
      window.location.reload();
    },
  };
  if (DEMO_MODE) console.info("%cFlowbase demo mode%c — no Supabase connection. Sample data lives in this browser. Use flowbaseDemo.reset() or flowbaseDemo.empty().", "background:#6d5bd0;color:#fff;padding:2px 6px;border-radius:4px", "");
}

// ─── The client ──────────────────────────────────────────────────────────────
let browserClient = null;
export function createDemoClient({ getCookie } = {}) {
  if (isBrowser && browserClient) return browserClient;
  if (getCookie) cookieReader = getCookie; // server side: read the login cookie from the request
  loadDb();
  const client = {
    from: (name) => new Query(name),
    rpc: (name, args) => rpc(name, args),
    auth,
    storage: { from: bucket },
    channel(name) {
      const ch = { name, listeners: [], on(type, filter, callback) { ch.listeners.push({ table: filter?.table, event: filter?.event, callback }); return ch; }, subscribe(cb) { channels.add(ch); cb?.("SUBSCRIBED"); return ch; }, unsubscribe() { channels.delete(ch); return Promise.resolve("ok"); }, send() { return Promise.resolve("ok"); } };
      return ch;
    },
    removeChannel(ch) { if (ch) channels.delete(ch); return Promise.resolve("ok"); },
    removeAllChannels() { channels.clear(); return Promise.resolve([]); },
    getChannels: () => [...channels],
  };
  if (isBrowser) { installBrowserExtras(); browserClient = client; }
  return client;
}

// Install the browser helpers as soon as this file loads, so pages that call the API
// before anything else (e.g. Settings → calendar status) are covered too.
if (isBrowser && isDemoActive()) installBrowserExtras();

// ─── Public live demo: start and leave ───────────────────────────────────────
function clearAppCaches() {
  if (!isBrowser) return;
  try {
    Object.keys(window.localStorage)
      .filter((key) => (key.startsWith("flowbase:") && !key.startsWith("flowbase:account-backup:")) || key === `flowbase:account-backup:${DEMO_USER_ID}`)
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {}
}

/**
 * Start (or resume) the live demo in this browser. With options from the website form
 * (business, currency, role) it starts fresh; without, it resumes a demo started in the last 24 hours.
 */
export function startLiveDemo(options = {}) {
  if (!isBrowser) return;
  const picked = Object.fromEntries(Object.entries(options).filter(([, value]) => value));
  let existing = null;
  try { existing = JSON.parse(window.localStorage.getItem(DB_KEY) || "null"); } catch {}
  const fresh = Object.keys(picked).length > 0 || !existing?.startedAt || Date.now() - existing.startedAt > LIVE_DEMO_HOURS * 3600 * 1000;
  // If someone was signed in to a real account here, keep their cached data safe for when they come back.
  const owner = window.localStorage.getItem("flowbase:cache-owner");
  if (owner && owner !== DEMO_USER_ID) {
    try {
      const keep = {};
      for (const key of ["flowbase:tasks:v2", "flowbase:calendar:v2", "flowbase:inbox:v1", "flowbase:payments:v1", "flowbase:client-activity:v1", "flowbase:analysis-history:v1", "flowbase:settings"]) {
        const value = window.localStorage.getItem(key);
        if (value !== null) keep[key] = value;
      }
      if (Object.keys(keep).length) window.localStorage.setItem(`flowbase:account-backup:${owner}`, JSON.stringify(keep));
    } catch {}
  }
  if (fresh || (owner && owner !== DEMO_USER_ID)) clearAppCaches();
  document.cookie = `${LIVE_DEMO_COOKIE}=1; path=/; max-age=${LIVE_DEMO_HOURS * 3600}; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`;
  if (fresh) {
    window.localStorage.setItem(OPTIONS_KEY, JSON.stringify(picked));
    window.localStorage.removeItem(DB_KEY);
    browserDb = null;
  }
  window.localStorage.setItem("flowbase:cache-owner", DEMO_USER_ID);
}

/** End the live demo in this browser: forget the sample data and stop using the stand-in. */
export function endLiveDemo() {
  if (!isBrowser) return;
  document.cookie = `${LIVE_DEMO_COOKIE}=; path=/; max-age=0; samesite=lax`;
  clearAppCaches();
  try { window.localStorage.removeItem(DB_KEY); window.localStorage.removeItem(OPTIONS_KEY); } catch {}
  browserDb = null;
  browserClient = null;
}

/** Leave the live demo and go to another page (the website by default). */
export function exitLiveDemo(next = "/") {
  if (!isBrowser) return;
  endLiveDemo();
  window.location.assign(next);
}
