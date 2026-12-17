import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/campaignSender";
import { buildReport, renderReportEmail } from "@/lib/reportEmail";
import { describeSchedule, reportPeriod } from "@/lib/reportSchedule";

export const dynamic = "force-dynamic";

// The scheduled report email as it would look right now, for the preview on the Reports page.
export async function POST(request) {
  try {
    const { workspaceId, schedule = {} } = await request.json();
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const { data: workspace } = await supabase.from("workspaces").select("id, timezone").eq("id", workspaceId).maybeSingle();
    if (!workspace) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
    const period = reportPeriod(schedule.frequency, workspace.timezone || "UTC", new Date());
    const report = await buildReport(supabase, workspace.id, period, schedule.include || {});
    const email = renderReportEmail(report, { origin: siteOrigin(request), scheduleText: describeSchedule(schedule) });
    return NextResponse.json({ subject: email.subject, html: email.html });
  } catch (error) {
    return NextResponse.json({ error: error.message || "The preview could not be made." }, { status: 500 });
  }
}
