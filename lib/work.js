// Work management: projects, support requests and automations.
// Like tasks, each list is kept in this browser (localStorage) and lib/backendSync.js copies every change
// to Supabase and brings in changes made by the rest of the team.

export const PROJECTS_KEY = "flowbase:projects:v1";
export const PROJECTS_EVENT = "flowbase:projects-updated";
export const SUPPORT_KEY = "flowbase:support:v1";
export const SUPPORT_EVENT = "flowbase:support-updated";
export const AUTOMATIONS_KEY = "flowbase:automations:v1";
export const AUTOMATIONS_EVENT = "flowbase:automations-updated";
export const AUTOMATION_RUNS_KEY = "flowbase:automation-runs:v1";

const read = (key) => {
  if (typeof window === "undefined") return [];
  try { const items = JSON.parse(window.localStorage.getItem(key) || "[]"); return Array.isArray(items) ? items : []; } catch { return []; }
};
const write = (key, eventName, items) => {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(key, JSON.stringify(items)); } catch {}
  window.dispatchEvent(new Event(eventName));
};

export const readProjects = () => read(PROJECTS_KEY);
export const writeProjects = (items) => write(PROJECTS_KEY, PROJECTS_EVENT, items);
export const readRequests = () => read(SUPPORT_KEY);
export const writeRequests = (items) => write(SUPPORT_KEY, SUPPORT_EVENT, items);
export const readAutomations = () => read(AUTOMATIONS_KEY);
export const writeAutomations = (items) => write(AUTOMATIONS_KEY, AUTOMATIONS_EVENT, items);
export const readAutomationRuns = () => read(AUTOMATION_RUNS_KEY);

// ---------------------------------------------------------------- projects
export const DEFAULT_STAGES = [
  { id: "todo", name: "To do" },
  { id: "doing", name: "In progress" },
  { id: "review", name: "Review" },
  { id: "done", name: "Done", done: true },
];
export const PROJECT_STATUSES = [
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" },
  { value: "done", label: "Finished" },
  { value: "archived", label: "Archived" },
];
export const statusLabel = (value) => PROJECT_STATUSES.find((s) => s.value === value)?.label || "Active";
export const doneStage = (project) => (project?.stages || []).find((s) => s.done) || project?.stages?.at(-1);
export const firstStage = (project) => project?.stages?.[0];
export const newStageId = () => `s${Math.random().toString(36).slice(2, 8)}`;

/** Keep a task's stage and completed state in step (the database does the same). */
export function placeTask(task, project, stageId) {
  const done = doneStage(project)?.id;
  const stage = (project?.stages || []).some((s) => s.id === stageId) ? stageId : firstStage(project)?.id;
  const completed = stage === done;
  return { ...task, projectId: project.id, stage, completed, completedAt: completed ? task.completedAt || new Date().toISOString() : null };
}

export function projectProgress(project, tasks) {
  const mine = tasks.filter((t) => t.projectId === project.id);
  const done = mine.filter((t) => t.completed).length;
  return { total: mine.length, done, percent: mine.length ? Math.round((done / mine.length) * 100) : 0 };
}

// ---------------------------------------------------------------- support
export const CHANNELS = [
  { value: "whatsapp", label: "WhatsApp" }, { value: "phone", label: "Phone call" }, { value: "email", label: "Email" },
  { value: "sms", label: "SMS" }, { value: "in_person", label: "In person" }, { value: "website", label: "Website" }, { value: "other", label: "Other" },
];
export const REQUEST_STATUSES = [
  { value: "open", label: "Open" }, { value: "in_progress", label: "In progress" },
  { value: "waiting", label: "Waiting on client" }, { value: "resolved", label: "Resolved" },
];
export const REQUEST_PRIORITIES = [
  { value: "urgent", label: "Urgent" }, { value: "high", label: "High" }, { value: "normal", label: "Normal" }, { value: "low", label: "Low" },
];
export const channelLabel = (v) => CHANNELS.find((c) => c.value === v)?.label || "Other";
export const requestStatusLabel = (v) => REQUEST_STATUSES.find((s) => s.value === v)?.label || "Open";

/** Response and resolution times, worked out the same way the database does. */
export function withRequestTimes(request) {
  const now = new Date().toISOString();
  const next = { ...request };
  const replied = (next.updates || []).some((u) => u.kind === "reply");
  if (!next.firstResponseAt && (next.status !== "open" || replied)) next.firstResponseAt = now;
  if (next.status === "resolved" && !next.resolvedAt) next.resolvedAt = now;
  if (next.status !== "resolved") next.resolvedAt = null;
  return next;
}

export function duration(fromIso, toIso) {
  if (!fromIso || !toIso) return null;
  const ms = Math.max(0, new Date(toIso) - new Date(fromIso));
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min`;
  const hours = mins / 60;
  if (hours < 48) return `${hours < 10 ? hours.toFixed(1).replace(/\.0$/, "") : Math.round(hours)} h`;
  return `${Math.round(hours / 24)} days`;
}
export const hoursBetween = (fromIso, toIso) => (fromIso && toIso ? Math.max(0, (new Date(toIso) - new Date(fromIso)) / 3600000) : null);

// ---------------------------------------------------------------- automations
export const TRIGGERS = [
  { value: "lead_won", label: "A lead is won", time: false },
  { value: "stage_changed", label: "A lead moves to a stage", time: false },
  { value: "follow_up_overdue", label: "A follow-up is overdue", time: true },
  { value: "task_overdue", label: "A task is overdue", time: true },
  { value: "request_opened", label: "A support request comes in", time: false },
  { value: "request_no_reply", label: "A support request has no reply", time: true },
];
export const ACTIONS = [
  { value: "create_task", label: "Create a task" },
  { value: "notify_owner", label: "Remind the person responsible" },
  { value: "notify_team", label: "Tell the whole team" },
  { value: "notify_admins", label: "Tell the owners and admins" },
];
export const triggerLabel = (v) => TRIGGERS.find((t) => t.value === v)?.label || v;
export const actionLabel = (v) => ACTIONS.find((a) => a.value === v)?.label || v;

/** Starter rules offered on the Automations page. */
export const TEMPLATES = [
  { name: "Kick-off task when a lead is won", trigger: "lead_won", action: "create_task", conditions: {}, config: { title: "Kick-off call with {name}", due_in_days: 1, priority: "high", assign: "record_owner" } },
  { name: "Remind the owner of overdue follow-ups", trigger: "follow_up_overdue", action: "notify_owner", conditions: { days: 1 }, config: {} },
  { name: "Tell the team when a lead changes stage", trigger: "stage_changed", action: "notify_team", conditions: {}, config: {} },
  { name: "Remind people of overdue tasks", trigger: "task_overdue", action: "notify_owner", conditions: { days: 1 }, config: {} },
  { name: "Tell the admins about new support requests", trigger: "request_opened", action: "notify_admins", conditions: {}, config: {} },
  { name: "Chase requests with no reply after a day", trigger: "request_no_reply", action: "notify_owner", conditions: { hours: 24 }, config: {} },
];

/** One plain sentence describing a rule, e.g. "When a lead is won, create a task “Kick-off call with {name}” due in 1 day." */
export function describeRule(rule, stageNames = {}) {
  const c = rule.conditions || {};
  const cfg = rule.config || {};
  let when = triggerLabel(rule.trigger).replace(/^A /, "a ");
  if (rule.trigger === "stage_changed") when = c.stage_id ? `a lead moves to ${stageNames[c.stage_id] || "the chosen stage"}` : "a lead changes stage";
  if (rule.trigger === "follow_up_overdue" || rule.trigger === "task_overdue") when += c.days ? ` by ${c.days} day${c.days === 1 ? "" : "s"}` : "";
  if (rule.trigger === "request_no_reply") when += ` after ${c.hours || 24} hours`;
  let then = actionLabel(rule.action).toLowerCase();
  if (rule.action === "create_task") then = `create a task “${cfg.title || "Follow up with {name}"}” due in ${cfg.due_in_days ?? 1} day${Number(cfg.due_in_days ?? 1) === 1 ? "" : "s"}`;
  return `When ${when}, ${then}.`;
}
