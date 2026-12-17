// SERVER ONLY. Sends scheduled report emails.
import { channelStatus, sendEmailBatch, siteOrigin } from "@/lib/campaignSender";
import { buildReport, renderReportEmail } from "@/lib/reportEmail";
import { describeSchedule, nextRunAt, reportPeriod, scheduleFromRow } from "@/lib/reportSchedule";

/** Email addresses of the chosen members who are active and haven't turned scheduled reports off. */
export async function reportRecipients(db, workspaceId, memberIds) {
  if (!memberIds?.length) return [];
  const { data: members } = await db.from("workspace_members").select("user_id, status").eq("workspace_id", workspaceId).in("user_id", memberIds);
  const active = (members || []).filter((m) => m.status === "active").map((m) => m.user_id);
  if (!active.length) return [];
  const { data: profiles } = await db.from("profiles").select("id, email, weekly_digest").in("id", active);
  return (profiles || []).filter((p) => p.email && p.weekly_digest !== false).map((p) => p.email);
}

/** Build and send one workspace's report to a list of addresses. */
export async function sendReport(db, workspaceId, schedule, emails, { request, at = new Date(), test = false } = {}) {
  const { data: workspace } = await db.from("workspaces").select("name, timezone").eq("id", workspaceId).maybeSingle();
  const period = reportPeriod(schedule.frequency, workspace?.timezone || "UTC", at);
  const report = await buildReport(db, workspaceId, period, schedule.include);
  const email = renderReportEmail(report, { origin: siteOrigin(request), scheduleText: test ? "This is a test of your workspace's scheduled report." : `${describeSchedule(schedule)}, set by an owner or admin of ${report.workspace.name}.` });
  const results = await sendEmailBatch(emails.map((to) => ({ to, subject: test ? `[Test] ${email.subject}` : email.subject, html: email.html, text: email.text })), report.workspace.name);
  const failed = results.filter((r) => !r.ok);
  return { sent: results.length - failed.length, failed: failed.length, error: failed[0]?.error || null };
}

/** Called by the scheduler: send every report that is due. */
export async function runDueReports(db, { request, timeLeft = () => true } = {}) {
  const report = { sent: [], skipped: [], errors: [] };
  const now = new Date();
  const { data: due } = await db.from("report_schedules").select("*").eq("enabled", true).lte("next_run_at", now.toISOString()).limit(50);
  for (const row of due || []) {
    if (!timeLeft()) break;
    const schedule = scheduleFromRow(row);
    const { data: workspace } = await db.from("workspaces").select("timezone").eq("id", row.workspace_id).maybeSingle();
    const next = nextRunAt(schedule, workspace?.timezone || "UTC", now);
    // Claim this run first, so two schedulers never send the same report twice.
    const { data: claimed } = await db.from("report_schedules").update({ next_run_at: next?.toISOString() || null })
      .eq("workspace_id", row.workspace_id).eq("enabled", true).lte("next_run_at", now.toISOString()).select("workspace_id");
    if (!claimed?.length) continue;
    if (!channelStatus().email.ready) {
      await db.from("report_schedules").update({ last_error: "Email sending is not connected yet (RESEND_API_KEY missing in Vercel)." }).eq("workspace_id", row.workspace_id);
      report.skipped.push(row.workspace_id); continue;
    }
    try {
      const emails = await reportRecipients(db, row.workspace_id, schedule.recipients);
      if (!emails.length) {
        await db.from("report_schedules").update({ last_error: "No one to send to: choose team members, and check they haven't turned scheduled reports off." }).eq("workspace_id", row.workspace_id);
        report.skipped.push(row.workspace_id); continue;
      }
      const result = await sendReport(db, row.workspace_id, schedule, emails, { request, at: now });
      await db.from("report_schedules").update({ last_sent_at: result.sent ? now.toISOString() : row.last_sent_at, last_error: result.error }).eq("workspace_id", row.workspace_id);
      if (result.error) report.errors.push({ id: row.workspace_id, error: result.error }); else report.sent.push(row.workspace_id);
    } catch (error) {
      await db.from("report_schedules").update({ last_error: String(error.message || error).slice(0, 300) }).eq("workspace_id", row.workspace_id);
      report.errors.push({ id: row.workspace_id, error: error.message });
    }
  }
  return report;
}
