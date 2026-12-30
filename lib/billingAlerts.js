import { sendEmailBatch } from "@/lib/campaignSender";

// Trial and renewal alerts (202612300002_billing_alerts.sql), run by the 30-minute job.
// Owners get notifications from the database function; PlugNet gets one email listing
// new trials, plan requests and trials about to end, with the SQL line to switch each workspace over.

const naira = (kobo) => (kobo === null || kobo === undefined ? "" : `₦${Math.round(Number(kobo) / 100).toLocaleString("en-NG")}`);
const day = (value) => (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" }) : "");
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function describeEvent(e) {
  const who = [e.owner_name, e.owner_email, e.owner_phone].filter(Boolean).join(" · ");
  const size = `${e.people} ${e.people === 1 ? "person" : "people"}, ${e.leads} ${e.leads === 1 ? "record" : "records"}`;
  if (e.kind === "trial_started") {
    return { title: `${e.workspace_name} started a ${e.plan_name} trial`, lines: [who, `Trial ends ${day(e.paid_until)} · ${size}`, "A good moment to say hello and offer help setting up."] };
  }
  if (e.kind === "trial_ending") {
    return { title: `${e.workspace_name}'s ${e.plan_name} trial ends ${day(e.paid_until)}`, lines: [who, size, "Follow up personally before it ends."] };
  }
  const yearly = e.cycle === "yearly";
  const price = yearly ? `${naira(e.yearly_price_kobo)} a year` : `${naira(e.price_kobo)} a month`;
  return {
    title: `${e.workspace_name} asked for ${e.plan_name} (${yearly ? "yearly" : "monthly"}, ${price})`,
    lines: [who, size, "After the payment arrives, run this in Flowbase's Supabase SQL editor:"],
    sql: `select public.admin_set_workspace_plan('${e.workspace_id}', '${e.plan_code}', ${yearly ? 12 : 1}, 0);`,
  };
}

export async function runBillingAlerts(db) {
  const report = {};
  const { data: created, error } = await db.rpc("run_billing_alerts");
  if (error) {
    if (/run_billing_alerts|does not exist|schema cache/i.test(error.message || "")) return { skipped: "SQL not run yet" };
    return { error: error.message };
  }
  report.created = created || 0;

  const { data: events, error: listError } = await db.rpc("pending_billing_events");
  if (listError) return { ...report, error: listError.message };
  if (!events?.length) return report;
  if (!process.env.RESEND_API_KEY || !(process.env.FLOWBASE_CAMPAIGN_FROM || process.env.FLOWBASE_INVITE_FROM)) return { ...report, waiting: events.length, error: "Email isn't set up (RESEND_API_KEY)." };

  const { data: settings } = await db.from("flowbase_settings").select("contact").maybeSingle();
  const to = settings?.contact || "plugnetwebenterprise@gmail.com";
  const items = events.map(describeEvent);
  const subject = events.length === 1 ? items[0].title : `Flowbase: ${events.length} billing updates`;
  const text = items.map((item) => [item.title, ...item.lines.filter(Boolean), item.sql].filter(Boolean).join("\n")).join("\n\n");
  const html = items.map((item) => `<div style="margin:0 0 20px"><p style="margin:0 0 6px;font-weight:600">${escapeHtml(item.title)}</p>${item.lines.filter(Boolean).map((line) => `<p style="margin:0 0 4px;color:#374151">${escapeHtml(line)}</p>`).join("")}${item.sql ? `<pre style="margin:6px 0 0;padding:10px;background:#f3f4f6;border-radius:6px;font-size:12px;white-space:pre-wrap">${escapeHtml(item.sql)}</pre>` : ""}</div>`).join("");

  const [result] = await sendEmailBatch([{ to, subject, text, html }], "Flowbase");
  if (!result?.ok) return { ...report, waiting: events.length, error: result?.error || "The email wasn't sent." };
  await db.from("billing_events").update({ emailed_at: new Date().toISOString() }).in("id", events.map((e) => e.id));
  report.emailed = events.length;
  return report;
}
