import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { serviceClient } from "@/lib/providerOAuth";
import { sendNextBatch, startCampaign } from "@/lib/campaignSender";
import { runDueReports } from "@/lib/reportSender";
import { runReminders, sendPendingPushes } from "@/lib/pushSender";
import { runBillingAlerts } from "@/lib/billingAlerts";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Sends scheduled campaigns that are due, finishes any left half-sent, sends scheduled report emails,
// runs time-based automations, creates reminders, and pushes new notifications to people's phones and computers.
// Called every 30 minutes by the GitHub workflow "campaigns.yml", with the CRON_SECRET.
function authorised(request) {
  const secret = (process.env.CRON_SECRET || "").trim();
  const header = request.headers.get("authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!secret || !given || given.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

async function run(request) {
  if (!authorised(request)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  const db = serviceClient();
  const startedAt = Date.now();
  const timeLeft = () => Date.now() - startedAt < 45000;
  const report = { started: [], finished: [], errors: [] };

  const { data: due } = await db.from("campaigns").select("id").eq("status", "scheduled").lte("scheduled_at", new Date().toISOString()).order("scheduled_at").limit(20);
  for (const campaign of due || []) {
    if (!timeLeft()) break;
    const result = await startCampaign(db, campaign.id, { request });
    if (result.error) report.errors.push({ id: campaign.id, error: result.error });
    else report.started.push(campaign.id);
  }

  const { data: sending } = await db.from("campaigns").select("id").eq("status", "sending").order("started_at").limit(20);
  for (const campaign of sending || []) {
    let progress = { done: false };
    while (!progress.done && !progress.error && !progress.preparing && timeLeft()) {
      progress = await sendNextBatch(db, campaign.id, { request });
    }
    if (progress.error) report.errors.push({ id: campaign.id, error: progress.error });
    else if (progress.done) report.finished.push(campaign.id);
  }
  try {
    report.reports = await runDueReports(db, { request, timeLeft });
  } catch (error) {
    report.errors.push({ reports: true, error: error.message });
  }
  // Automations about time: overdue follow-ups and tasks, unanswered support requests (202612190001_work_management.sql).
  try {
    const { data, error } = await db.rpc("run_due_automations");
    if (error && !/run_due_automations|does not exist|schema cache/i.test(error.message || "")) report.errors.push({ automations: true, error: error.message });
    else report.automations = data || 0;
  } catch (error) {
    report.errors.push({ automations: true, error: error.message });
  }
  // Reminders (morning summary, task due now, event starting soon) and push to devices (202612300001_push_reminders.sql).
  try {
    report.reminders = await runReminders(db, { timeLeft });
    if (report.reminders.error && /run_due_reminders|does not exist|schema cache/i.test(report.reminders.error)) delete report.reminders.error;
  } catch (error) {
    report.errors.push({ reminders: true, error: error.message });
  }
  // Trial and renewal alerts for owners, and the email to PlugNet (202612300002_billing_alerts.sql).
  try {
    report.billing = await runBillingAlerts(db);
    if (report.billing.created) await sendPendingPushes(db, { timeLeft });
  } catch (error) {
    report.errors.push({ billing: true, error: error.message });
  }
  return NextResponse.json(report);
}

export const POST = run;
export const GET = run;
