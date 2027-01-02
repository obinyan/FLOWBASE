// Supabase-backed version of lib/leads.js.
//
// The rest of the app keeps calling readLeads() / writeLeads() / createLead() exactly as before.
// Behind the scenes:
//   * readLeads()  returns an in-memory copy (instantly), kept fresh from Supabase.
//   * writeLeads() updates the screen immediately, then saves only what changed to Supabase.
//   * If a save is refused (no permission...) the screen reverts to the server's copy
//     and a "flowbase:sync-error" event is fired so you can show a message.
//   * Offline (or the connection drops mid-save) the change stays on this device and is saved
//     when the connection is back (lib/offlineOutbox.js).
import { createClient } from "@/lib/supabase/client";
import { ensureWorkspace } from "@/lib/workspace";
import { chooseAction } from "@/components/ConfirmDialog";
import { hasPending, isNetworkError, isOffline, keepOffline, registerFlusher, flushOutbox } from "@/lib/offlineOutbox";

export const LEADS_KEY = "flowbase:leads:v2";
export const LEADS_EVENT = "flowbase:leads-updated";
const ARCHIVED_IDS_KEY = "flowbase:archived-lead-ids:v1";
export const ADD_LEAD_EVENT = "flowbase:open-add-lead";
export const EDIT_LEAD_EVENT = "flowbase:open-edit-lead";

/** Open the lead form pre-filled with an existing lead or client so it can be edited. */
export function openLeadEditor(lead) {
  if (typeof window === "undefined" || !lead) return;
  window.dispatchEvent(new CustomEvent(EDIT_LEAD_EVENT, { detail: lead }));
}
export const SYNC_ERROR_EVENT = "flowbase:sync-error";

/** What a record is: "lead" (still being won), "client" (a person you work for) or "business" (a company you work for). */
export function kindOf(record) {
  if (!record) return "lead";
  if (record.recordType === "business") return "business";
  if (record.recordType === "client" || record.stage === "Won") return "client";
  return "lead";
}
export const isLeadRecord = (record) => kindOf(record) === "lead";
export const isClientRecord = (record) => kindOf(record) === "client";
export const isBusinessRecord = (record) => kindOf(record) === "business";
export const KIND_LABEL = { lead: "Lead", client: "Client", business: "Business" };

/** When a lead is won, ask whether it becomes a client or a business. Resolves "client", "business" or false. */
export function askWonAs(lead) {
  return chooseAction({
    title: `Mark ${lead?.name || "this lead"} as Won?`,
    message: "Add it as a client (a person you work for) or as a business (a company you work for). It moves to Workspace under that tab.",
    choices: [{ value: "client", label: "Won as client" }, { value: "business", label: "Won as business" }],
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value) => typeof value === "string" && UUID.test(value);
const shortDate = (value) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const clean = (value) => {
  const text = typeof value === "string" ? value.trim() : value;
  return text ? text : null;
};

// ---------------------------------------------------------------- local state
let cache = null;                       // array of leads in the UI's shape
let lookupsFor = null;                  // workspace id the lookups below were loaded for
let stages = { byName: new Map(), byId: new Map() };
let members = { me: null, byName: new Map(), byId: new Map() };
let queue = Promise.resolve();          // saves run one after another, in order
let pending = 0;                        // how many saves are still in flight
let refreshTimer = null;

function persist() {
  try { window.localStorage.setItem(LEADS_KEY, JSON.stringify(cache || [])); } catch {}
  window.dispatchEvent(new Event(LEADS_EVENT));
}

export function resetLeads() {
  cache = [];
  lookupsFor = null;
  stages = { byName: new Map(), byId: new Map() };
  members = { me: null, byName: new Map(), byId: new Map() };
}

// ---------------------------------------------------------------- UI <-> database mapping
function ownerLabel(ownerId) {
  if (!ownerId) return "Unassigned";
  if (ownerId === members.me) return "You";
  return members.byId.get(ownerId) || "Teammate";
}

function resolveOwnerId(name) {
  if (!name || name === "You") return members.me;
  return members.byName.get(String(name).trim().toLowerCase()) || null;
}

function toUi(row) {
  const name = row.business_name || "";
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return {
    id: row.id,
    name, businessName: name,
    contact: row.contact_name || "New contact", contactName: row.contact_name || "",
    initials,
    value: (Number(row.value_minor) || 0) / 100,
    stage: stages.byId.get(row.stage_id) || "New",
    source: row.source || "Other", sourceDetail: row.source_detail || "",
    owner: ownerLabel(row.owner_id),
    date: shortDate(row.created_at), createdAt: row.created_at, updatedAt: row.updated_at || row.created_at,
    followUp: row.follow_up_date ? shortDate(`${row.follow_up_date}T12:00:00`) : "Not scheduled",
    followUpDate: row.follow_up_date || "",
    priority: Boolean(row.priority),
    recordType: row.record_type === "client" || row.record_type === "business" ? row.record_type : undefined,
    parentId: row.parent_id || "",
    archived: Boolean(row.archived),
    email: row.email || "", phone: row.phone || "", website: row.website || "",
    instagram: row.instagram || "", tiktok: row.tiktok || "", linkedin: row.linkedin || "", facebook: row.facebook || "",
    address: row.address || "", industry: row.industry || "", about: row.about || "", notes: row.notes || "",
    service: row.service || "",
    marketingOptOut: Boolean(row.marketing_opt_out),
  };
}

function toRow(lead) {
  const row = {
    record_type: lead.recordType === "client" || lead.recordType === "business" ? lead.recordType : "lead",
    parent_id: lead.recordType === "business" && isUuid(lead.parentId) ? lead.parentId : null,
    marketing_opt_out: Boolean(lead.marketingOptOut),
    business_name: (lead.name || lead.businessName || "").trim() || "Untitled",
    contact_name: clean(lead.contactName) ?? (lead.contact && lead.contact !== "New contact" ? lead.contact : null),
    email: clean(lead.email), phone: clean(lead.phone), website: clean(lead.website),
    instagram: clean(lead.instagram), tiktok: clean(lead.tiktok),
    linkedin: clean(lead.linkedin), facebook: clean(lead.facebook),
    address: clean(lead.address), industry: clean(lead.industry),
    about: clean(lead.about), notes: clean(lead.notes), service: clean(lead.service),
    source: clean(lead.source), source_detail: clean(lead.sourceDetail),
    owner_id: resolveOwnerId(lead.owner),
    value_minor: Math.round((Number(lead.value) || 0) * 100),
    follow_up_date: lead.followUpDate || null,
    priority: Boolean(lead.priority),
    archived: Boolean(lead.archived),
  };
  const stageId = stages.byName.get(lead.stage);
  if (stageId) row.stage_id = stageId;     // if unknown, leave it alone (database picks the first stage on insert)
  return row;
}

// ---------------------------------------------------------------- reading
export function readLeads() {
  if (typeof window === "undefined") return [];
  if (cache === null) {
    try {
      const stored = JSON.parse(window.localStorage.getItem(LEADS_KEY) || "[]");
      cache = Array.isArray(stored) ? stored : [];
    } catch { cache = []; }
  }
  let archived = [];
  try { archived = JSON.parse(window.localStorage.getItem(ARCHIVED_IDS_KEY) || "[]"); } catch {}
  const archivedSet = new Set(archived.map(String));
  return cache.map((lead) => ({ ...lead, archived: Boolean(lead.archived) || archivedSet.has(String(lead.id)) }));
}

async function loadLookups(supabase, workspaceId) {
  if (lookupsFor === workspaceId) return;
  const [stageResult, memberResult, userResult] = await Promise.all([
    supabase.from("pipeline_stages").select("id,name").eq("workspace_id", workspaceId),
    supabase.from("workspace_members").select("user_id, profiles(first_name,last_name,email)").eq("workspace_id", workspaceId),
    supabase.auth.getUser(),
  ]);
  if (stageResult.error) throw stageResult.error;
  if (memberResult.error) throw memberResult.error;

  stages = { byName: new Map(), byId: new Map() };
  (stageResult.data || []).forEach((s) => { stages.byName.set(s.name, s.id); stages.byId.set(s.id, s.name); });

  members = { me: userResult.data?.user?.id || null, byName: new Map(), byId: new Map() };
  (memberResult.data || []).forEach((m) => {
    const first = (m.profiles?.first_name || "").trim();
    const last = (m.profiles?.last_name || "").trim();
    const label = first || (m.profiles?.email || "").split("@")[0] || "Teammate";
    members.byId.set(m.user_id, label);
    members.byName.set(label.toLowerCase(), m.user_id);
    if (first && last) members.byName.set(`${first} ${last}`.toLowerCase(), m.user_id);
  });
  lookupsFor = workspaceId;
}

// Pull the latest leads from Supabase into the screen.
export async function refreshLeads() {
  if (typeof window === "undefined" || pending > 0) return;   // never overwrite edits that are still saving
  if (hasPending("leads")) {                                  // changes made offline go up first
    await flushOutbox();
    if (hasPending("leads")) return;
  }
  const supabase = createClient();
  const workspaceId = await ensureWorkspace();
  if (!workspaceId) return;
  try {
    await loadLookups(supabase, workspaceId);
    const { data, error } = await supabase
      .from("leads").select("*").eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    let legacyArchived = [];
    try { legacyArchived = JSON.parse(window.localStorage.getItem(ARCHIVED_IDS_KEY) || "[]").map(String); } catch {}
    const rows = data || [];
    const archivedToMigrate = rows.filter((row) => !row.archived && legacyArchived.includes(String(row.id)));
    if (archivedToMigrate.length) {
      const { error: archiveError } = await supabase.from("leads").update({ archived: true }).eq("workspace_id", workspaceId).in("id", archivedToMigrate.map((row) => row.id));
      if (!archiveError) archivedToMigrate.forEach((row) => { row.archived = true; });
      else reportError(archiveError);
    }
    cache = rows.map(toUi);
    persist();
  } catch (error) {
    if (!isNetworkError(error)) reportError(error);     // offline: keep showing what's on this device
  }
}

export function scheduleRefreshLeads() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refreshLeads, 400);
}

// ---------------------------------------------------------------- writing
function reportError(error) {
  console.error("Flowbase leads sync error:", error);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SYNC_ERROR_EVENT, { detail: error?.message || String(error) }));
  }
}

async function pushChanges(previous, next, { replay = false } = {}) {
  const supabase = createClient();
  const workspaceId = await ensureWorkspace();
  if (!workspaceId) throw new Error("You are not signed in.");
  await loadLookups(supabase, workspaceId);

  const before = new Map(previous.map((lead) => [lead.id, lead]));
  const after = new Map(next.map((lead) => [lead.id, lead]));

  for (const id of before.keys()) {
    if (after.has(id) || !isUuid(id)) continue;
    const { data, error } = await supabase.from("leads").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data?.length && !replay) throw new Error("You don't have permission to delete this lead.");
  }

  for (const [id, lead] of after) {
    if (!isUuid(id)) continue;                           // old pre-Supabase records are ignored
    const old = before.get(id);
    if (!old) {
      // after being offline a lead may already have reached the server before the connection dropped
      const row = { id, workspace_id: workspaceId, ...toRow(lead) };
      const { error } = replay ? await supabase.from("leads").upsert(row) : await supabase.from("leads").insert(row);
      if (error) throw error;
    } else if (JSON.stringify(toRow(old)) !== JSON.stringify(toRow(lead))) {
      const { data, error } = await supabase.from("leads").update(toRow(lead)).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("You don't have permission to change this lead.");
    }
  }
}

export function writeLeads(leads) {
  if (typeof window === "undefined") return;
  const previous = readLeads();
  const next = Array.isArray(leads) ? leads : [];
  try { window.localStorage.setItem(ARCHIVED_IDS_KEY, JSON.stringify(next.filter((lead) => lead.archived).map((lead) => String(lead.id)))); } catch {}
  cache = next;
  persist();                                             // screen updates instantly

  if (isOffline() || hasPending("leads")) {              // offline, or earlier offline changes still waiting
    keepOffline("leads", previous);
    if (!isOffline()) void flushOutbox();
    return;
  }
  pending += 1;
  queue = queue
    .then(() => pushChanges(previous, next))
    .catch((error) => {
      if (isOffline() || isNetworkError(error)) keepOffline("leads", previous);   // the connection dropped: keep it here
      else reportError(error);
    })
    .finally(() => {
      pending -= 1;
      if (pending === 0 && !hasPending("leads")) scheduleRefreshLeads();   // re-sync with the server's truth
    });
}

// After being offline: save the difference between the server's last copy and what's on screen now.
if (typeof window !== "undefined") {
  registerFlusher("leads", async (serverCopy) => {
    const run = queue.then(() => pushChanges(Array.isArray(serverCopy) ? serverCopy : [], readLeads(), { replay: true }));
    queue = run.catch(() => {});
    await run;
    scheduleRefreshLeads();
  });
}

// Adds many new leads at once (spreadsheet import): saved in batches instead of one request per lead.
export function importLeads(newLeads, onProgress = () => {}) {
  if (typeof window === "undefined" || !newLeads.length) return Promise.resolve(0);
  if (isOffline()) return Promise.reject(new Error("You're offline. Import the file when you're back online."));
  cache = [...readLeads(), ...newLeads];
  persist();
  pending += 1;
  let saved = 0;
  const job = queue.then(async () => {
    const supabase = createClient();
    const workspaceId = await ensureWorkspace();
    if (!workspaceId) throw new Error("You are not signed in.");
    await loadLookups(supabase, workspaceId);
    for (let start = 0; start < newLeads.length; start += 200) {
      const batch = newLeads.slice(start, start + 200).map((lead) => ({ id: lead.id, workspace_id: workspaceId, ...toRow(lead) }));
      const { error } = await supabase.from("leads").insert(batch);
      if (error) throw error;
      saved += batch.length;
      onProgress(saved);
    }
    return saved;
  });
  queue = job.catch(() => {}).finally(() => {          // the import window shows any error itself
    pending -= 1;
    if (pending === 0) scheduleRefreshLeads();
  });
  return job.catch((error) => { const failure = new Error(error?.message || "The import stopped."); failure.saved = saved; throw failure; });
}

export function createLead(details) {
  const name = (details.businessName || "").trim();
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return {
    ...details,
    id: crypto.randomUUID(),
    name, contact: details.contactName || "New contact", initials,
    value: Number(details.value) || 0, stage: details.stage || "New", source: details.source || "Other",
    owner: details.owner || "You",
    date: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" }), createdAt: new Date().toISOString(),
    followUp: details.followUpDate ? new Date(`${details.followUpDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Not scheduled",
    priority: Boolean(details.priority),
  };
}
