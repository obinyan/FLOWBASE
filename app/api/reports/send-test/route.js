import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { channelStatus } from "@/lib/campaignSender";
import { sendReport } from "@/lib/reportSender";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Send the report once, now, to the owner or admin who asked (only to them).
export async function POST(request) {
  try {
    const { workspaceId, schedule = {} } = await request.json();
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const { data: membership } = await supabase.from("workspace_members").select("role, status").eq("workspace_id", workspaceId).eq("user_id", user.id).maybeSingle();
    if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) return NextResponse.json({ error: "Only owners and admins can send test reports." }, { status: 403 });
    if (!channelStatus().email.ready) return NextResponse.json({ error: "Email sending isn't connected yet (RESEND_API_KEY missing in Vercel). The preview shows exactly what will be sent." }, { status: 503 });
    const result = await sendReport(supabase, workspaceId, { frequency: schedule.frequency === "monthly" ? "monthly" : "weekly", include: schedule.include || {} }, [user.email], { request, test: true });
    if (result.error) return NextResponse.json({ error: result.error }, { status: 502 });
    return NextResponse.json({ ok: true, to: user.email });
  } catch (error) {
    return NextResponse.json({ error: error.message || "The test report could not be sent." }, { status: 500 });
  }
}
