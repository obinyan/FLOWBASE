// Flowbase plans: what the Billing page shows. The limits themselves live in the
// database (flowbase_plans, in 202612170002_plans.sql) and are applied there.

export const naira = (kobo) => `₦${Math.round(Number(kobo || 0) / 100).toLocaleString("en-NG")}`;

const ROLE_TEXT = { none: "Owner only", basic: "Owner and members", full: "Owner, admin, member, viewer" };
const CHANNEL_TEXT = (channels = []) => {
  if (!channels.length) return false;
  const names = channels.map((c) => ({ email: "Email", sms: "SMS", whatsapp: "WhatsApp" }[c] || c));
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
};

export const PLAN_ROWS = [
  { label: "People", value: (p) => p.max_people == null ? "Unlimited" : p.max_people === 1 ? "1" : `${p.included_people} included, up to ${p.max_people}` },
  { label: "Extra person", value: (p) => p.extra_person_kobo ? `${naira(p.extra_person_kobo)}/month` : p.code === "solo" ? false : p.code === "enterprise" ? "Agreed" : false },
  { label: "Clients and businesses", value: (p) => p.max_clients == null ? "Unlimited" : `Up to ${p.max_clients}` },
  { label: "Leads, activity log, tasks", value: () => true },
  { label: "Reports and exports", value: (p) => p.code === "solo" ? "Basic" : true },
  { label: "Assigning and team board", value: (p) => !!p.features?.assign },
  { label: "Roles", value: (p) => ROLE_TEXT[p.features?.roles] || false },
  { label: "Campaigns", value: (p) => CHANNEL_TEXT(p.features?.campaign_channels) },
  { label: "WhatsApp from Flowbase", value: (p) => p.features?.whatsapp_send ? true : "Open in WhatsApp" },
  { label: "Scheduled report emails", value: (p) => !!p.features?.scheduled_reports },
  { label: "Plug AI messages a day", value: (p) => p.features?.plug_ai_daily == null ? (p.code === "enterprise" ? "Agreed" : false) : String(p.features.plug_ai_daily) },
  { label: "Plug AI top-ups", value: (p) => !!p.features?.plug_ai_topups },
  { label: "Free trial", value: (p) => p.trial_days ? `${p.trial_days} days` : false },
  { label: "Support", value: (p) => p.features?.support || "" },
];

export function planPriceText(plan, extraPeople = 0) {
  if (!plan) return "";
  if (plan.price_kobo === null) return "Price agreed with PlugNet";
  if (!plan.price_kobo) return "Free · 1 person";
  const extra = extraPeople > 0 ? ` + ${extraPeople} extra ${extraPeople === 1 ? "person" : "people"} (${naira(extraPeople * plan.extra_person_kobo)})` : "";
  return `${naira(plan.price_kobo)}/month for ${plan.included_people} people${extra}`;
}

/** The price shown at the top of a plan's column: monthly or yearly. */
export function planHeadPrice(plan, cycle = "monthly") {
  if (!plan) return "";
  if (plan.price_kobo === null) return "Agreed per customer";
  if (!plan.price_kobo) return "Free";
  if (cycle === "yearly" && plan.yearly_price_kobo) return `${naira(plan.yearly_price_kobo)}/year`;
  return `${naira(plan.price_kobo)}/month`;
}

/** Months saved by paying yearly (12 months for the price of 10 = 2). */
export function yearlySavingMonths(plans = []) {
  const p = plans.find((x) => x.price_kobo && x.yearly_price_kobo);
  return p ? Math.round(12 - p.yearly_price_kobo / p.price_kobo) : 0;
}

export function usagePercent(used, allowed) {
  if (allowed == null || allowed <= 0) return 0;
  return Math.round((Number(used || 0) / allowed) * 100);
}

// Same rows as the database seed, for demo mode.
export const DEMO_PLANS = [
  { code: "solo", name: "Solo", price_kobo: 0, yearly_price_kobo: null, trial_days: 0, included_people: 1, extra_person_kobo: null, max_people: 1, max_clients: 100, sort_order: 1, features: { assign: false, team_board: false, roles: "none", scheduled_reports: false, campaign_channels: [], whatsapp_send: false, support: "Help centre", plug_ai_daily: 20, plug_ai_topups: true } },
  { code: "team", name: "Team", price_kobo: 1500000, yearly_price_kobo: 15000000, trial_days: 14, included_people: 5, extra_person_kobo: 200000, max_people: 15, max_clients: null, sort_order: 2, features: { assign: true, team_board: true, roles: "basic", scheduled_reports: false, campaign_channels: ["email"], whatsapp_send: false, support: "Email", plug_ai_daily: 100, plug_ai_topups: true } },
  { code: "business", name: "Business", price_kobo: 4500000, yearly_price_kobo: 45000000, trial_days: 14, included_people: 15, extra_person_kobo: 180000, max_people: 100, max_clients: null, sort_order: 3, features: { assign: true, team_board: true, roles: "full", scheduled_reports: true, campaign_channels: ["email", "sms", "whatsapp"], whatsapp_send: true, support: "Priority, 1 business day", plug_ai_daily: 300, plug_ai_topups: true } },
  { code: "enterprise", name: "Enterprise", price_kobo: null, yearly_price_kobo: null, trial_days: 0, included_people: null, extra_person_kobo: null, max_people: null, max_clients: null, sort_order: 4, features: { assign: true, team_board: true, roles: "full", scheduled_reports: true, campaign_channels: ["email", "sms", "whatsapp"], whatsapp_send: true, support: "Named contact", plug_ai_daily: null, plug_ai_topups: true } },
];
