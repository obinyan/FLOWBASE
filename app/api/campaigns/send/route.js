import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendNextBatch, startCampaign } from "@/lib/campaignSender";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Start a campaign, or send its next batch. Owners and admins only.
// The page calls "start" once, then "continue" until done is true.
export async function POST(request) {
  try {
    const { campaignId, action } = await request.json();
    if (!campaignId || !["start", "continue"].includes(action)) return NextResponse.json({ error: "Campaign and action are required." }, { status: 400 });
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sign in to send campaigns." }, { status: 401 });

    const { data: campaign } = await supabase.from("campaigns").select("id, workspace_id").eq("id", campaignId).maybeSingle();
    if (!campaign) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    const { data: membership } = await supabase.from("workspace_members").select("role, status")
      .eq("workspace_id", campaign.workspace_id).eq("user_id", user.id).maybeSingle();
    if (membership?.status !== "active" || !["owner", "admin"].includes(membership?.role)) {
      return NextResponse.json({ error: "Only a workspace owner or admin can send campaigns." }, { status: 403 });
    }

    if (action === "start") {
      const started = await startCampaign(supabase, campaignId, { actorId: user.id, request });
      if (started.error) return NextResponse.json({ error: started.error }, { status: started.status || 400 });
    }
    const progress = await sendNextBatch(supabase, campaignId, { request, actorId: user.id });
    if (progress.error) return NextResponse.json({ error: progress.error }, { status: progress.status || 400 });
    return NextResponse.json(progress);
  } catch (error) {
    return NextResponse.json({ error: error.message || "The campaign could not be sent." }, { status: 500 });
  }
}
