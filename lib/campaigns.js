// Campaign helpers shared by the browser (preview, counts) and the server (sending).
// No secrets and no server-only imports here.

export const CHANNELS = {
  email: { label: "Email", provider: "Resend", addressLabel: "email address" },
  sms: { label: "SMS", provider: "Termii", addressLabel: "phone number" },
  whatsapp: { label: "WhatsApp", provider: "WhatsApp Cloud API", addressLabel: "phone number" },
};

export const STATUS_LABEL = {
  draft: "Draft", scheduled: "Scheduled", sending: "Sending", sent: "Sent", failed: "Failed", cancelled: "Cancelled",
};

export const KINDS = [
  { value: "lead", label: "Leads" },
  { value: "client", label: "Clients" },
  { value: "business", label: "Businesses" },
];

export const MERGE_FIELDS = [
  { token: "{{first_name}}", label: "First name", hint: "Contact's first name, or \"there\"" },
  { token: "{{contact_name}}", label: "Contact name", hint: "Contact's full name" },
  { token: "{{name}}", label: "Record name", hint: "The lead, client or business name" },
];

export const BATCH_SIZE = 25;

const clean = (value) => String(value ?? "").trim();

export function firstNameOf(contact) {
  const name = clean(contact);
  if (!name || name === "New contact") return "";
  const parts = name.replace(/^(mr|mrs|ms|miss|dr|prof|chief|engr|barr)\.?\s+/i, "").split(/\s+/);
  return parts[0] || "";
}

/** Fill {{first_name}}, {{contact_name}} and {{name}} for one person. */
export function personalise(text, person = {}) {
  const first = firstNameOf(person.contact) || "there";
  const contact = clean(person.contact) && person.contact !== "New contact" ? clean(person.contact) : clean(person.name) || "there";
  return String(text || "")
    .replace(/\{\{\s*first_name\s*\}\}/gi, first)
    .replace(/\{\{\s*contact_name\s*\}\}/gi, contact)
    .replace(/\{\{\s*name\s*\}\}/gi, clean(person.name) || contact);
}

export const isEmail = (value) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/.test(clean(value));

/**
 * Phone number in international form, digits only (e.g. 2348031234567), or "" if it can't be used.
 * Local Nigerian numbers (0803…, 803…) get 234 in front.
 */
export function normalisePhone(value) {
  let raw = clean(value);
  if (!raw) return "";
  const plus = raw.startsWith("+");
  let digits = raw.replace(/\D/g, "");
  if (!plus && digits.startsWith("00")) digits = digits.slice(2);
  else if (!plus && digits.length === 11 && digits.startsWith("0")) digits = `234${digits.slice(1)}`;
  else if (!plus && digits.length === 10 && /^[789]/.test(digits)) digits = `234${digits}`;
  // Nigerian numbers are 234 + 10 digits; "+234 0803…" (an extra 0) is a common typo.
  if (digits.startsWith("2340") && digits.length === 14) digits = `234${digits.slice(4)}`;
  if (digits.startsWith("234") && digits.length !== 13) return "";
  if (digits.length < 10 || digits.length > 15) return "";
  return digits;
}

/** SMS length: how many texts a message takes (160 characters each, 153 when split; 70/67 with emoji or special characters). */
export function smsParts(text) {
  const value = String(text || "");
  if (!value) return { chars: 0, parts: 0, unicode: false };
  const unicode = /[^\x0A\x0D\x20-\x7E£¥èéùìòÇØøÅå_ÆæßÉ¡ÄÖÑÜ§¿äöñüà€]/.test(value);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const chars = value.length;
  return { chars, parts: chars <= single ? 1 : Math.ceil(chars / multi), unicode };
}

/** Lead row from the database → the small shape the audience rules use. */
export function personFromRow(row, stageById = new Map()) {
  const stage = stageById.get(row.stage_id) || {};
  const won = stage.terminal_type === "won";
  const kind = row.record_type === "business" ? "business" : row.record_type === "client" || won ? "client" : "lead";
  return {
    id: row.id, kind, name: row.business_name || "", contact: row.contact_name || "",
    email: row.email || "", phone: row.phone || "", stage: stage.name || "", source: row.source || "",
    archived: Boolean(row.archived), optOut: Boolean(row.marketing_opt_out), priority: Boolean(row.priority),
  };
}

/** Lead as the app keeps it in the browser → the same small shape. */
export function personFromUi(lead) {
  const kind = lead.recordType === "business" ? "business" : lead.recordType === "client" || lead.stage === "Won" ? "client" : "lead";
  return {
    id: lead.id, kind, name: lead.name || "", contact: lead.contactName || (lead.contact !== "New contact" ? lead.contact : "") || "",
    email: lead.email || "", phone: lead.phone || "", stage: lead.stage || "", source: lead.source || "",
    archived: Boolean(lead.archived), optOut: Boolean(lead.marketingOptOut), priority: Boolean(lead.priority),
  };
}

export const DEFAULT_AUDIENCE = { kinds: ["lead", "client", "business"], stages: [], sources: [], priorityOnly: false, pick: false, ids: [] };

export function normaliseAudience(audience = {}) {
  const list = (value) => (Array.isArray(value) ? value.map(String).filter(Boolean) : []);
  const kinds = list(audience.kinds).filter((kind) => ["lead", "client", "business"].includes(kind));
  return { kinds: kinds.length ? kinds : [...DEFAULT_AUDIENCE.kinds], stages: list(audience.stages), sources: list(audience.sources), priorityOnly: Boolean(audience.priorityOnly), pick: Boolean(audience.pick) || list(audience.ids).length > 0, ids: list(audience.ids) };
}

/** Does this person match the audience's filters (before checking address and opt-out)? */
export function matchesAudience(person, audience) {
  const a = normaliseAudience(audience);
  if (person.archived) return false;
  if (a.pick) return a.ids.includes(String(person.id));
  if (!a.kinds.includes(person.kind)) return false;
  if (person.kind === "lead" && a.stages.length && !a.stages.includes(person.stage)) return false;
  if (a.sources.length && !a.sources.includes(person.source)) return false;
  if (a.priorityOnly && !person.priority) return false;
  return true;
}

/**
 * Who a campaign goes to.
 * Returns { recipients: [{ leadId, name, contact, address }], skipped: { noAddress, optedOut, duplicate }, matched }.
 */
export function buildAudience(people, audience, channel) {
  const recipients = []; const seen = new Set();
  const skipped = { noAddress: 0, optedOut: 0, duplicate: 0 };
  let matched = 0;
  for (const person of people) {
    if (!matchesAudience(person, audience)) continue;
    matched += 1;
    if (person.optOut) { skipped.optedOut += 1; continue; }
    const address = channel === "email" ? (isEmail(person.email) ? clean(person.email).toLowerCase() : "") : normalisePhone(person.phone);
    if (!address) { skipped.noAddress += 1; continue; }
    if (seen.has(address)) { skipped.duplicate += 1; continue; }
    seen.add(address);
    recipients.push({ leadId: person.id, name: person.name, contact: person.contact, address });
  }
  return { recipients, skipped, matched };
}

export const skippedTotal = (skipped = {}) => (skipped.noAddress || 0) + (skipped.optedOut || 0) + (skipped.duplicate || 0);

/** What's missing before a campaign can be sent. Empty list = ready. */
export function campaignProblems(campaign) {
  const problems = [];
  if (!clean(campaign.name)) problems.push("Give the campaign a name.");
  if (campaign.channel === "email" && !clean(campaign.subject)) problems.push("Add an email subject.");
  if (campaign.channel === "whatsapp") {
    if (!clean(campaign.whatsappTemplate)) problems.push("Add the name of an approved WhatsApp template.");
  } else if (!clean(campaign.body)) problems.push("Write the message.");
  return problems;
}

/** Database row → the shape the screens use. */
export function campaignFromRow(row) {
  return {
    id: row.id, workspaceId: row.workspace_id, name: row.name || "", channel: row.channel || "email",
    subject: row.subject || "", body: row.body || "", whatsappTemplate: row.whatsapp_template || "",
    whatsappLanguage: row.whatsapp_language || "en", whatsappFirstName: row.whatsapp_first_name !== false,
    audience: normaliseAudience(row.audience || {}), status: row.status || "draft", scheduledAt: row.scheduled_at || "",
    startedAt: row.started_at || "", finishedAt: row.finished_at || "",
    total: row.total_count || 0, sent: row.sent_count || 0, failed: row.failed_count || 0, skipped: row.skipped_count || 0,
    lastError: row.last_error || "", createdBy: row.created_by || "", createdAt: row.created_at || "", updatedAt: row.updated_at || "",
  };
}

/** The editable parts of a campaign → database columns. */
export function campaignToRow(campaign) {
  return {
    name: clean(campaign.name).slice(0, 120) || "Untitled campaign",
    channel: campaign.channel || "email",
    subject: campaign.channel === "email" ? clean(campaign.subject).slice(0, 200) || null : null,
    body: String(campaign.body || "").slice(0, 10000),
    whatsapp_template: campaign.channel === "whatsapp" ? clean(campaign.whatsappTemplate) || null : null,
    whatsapp_language: clean(campaign.whatsappLanguage) || "en",
    whatsapp_first_name: campaign.whatsappFirstName !== false,
    audience: normaliseAudience(campaign.audience),
  };
}
