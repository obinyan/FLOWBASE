import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { channelStatus, sendWhatsAppTemplate } from "@/lib/campaignSender";
import { firstNameOf, normalisePhone } from "@/lib/campaigns";

export const dynamic = "force-dynamic";

// Send one approved WhatsApp template to a lead, client or business from its record,
// through the business's WhatsApp number (WhatsApp Cloud API). Anyone who can add records may send.
export async function POST(request) {
  try {
    const { leadId, template, language, useFirstName } = await request.json();
    const name = String(template || "").trim();
    if (!leadId || !name) return NextResponse.json({ error: "Choose the record and the template." }, { status: 400 });
    if (!/^[a-z0-9_]{1,512}$/.test(name)) return NextResponse.json({ error: "Template names use lowercase letters, numbers and underscores only." }, { status: 400 });

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

    const { data: lead } = await supabase.from("leads").select("id, workspace_id, business_name, contact_name, phone").eq("id", leadId).maybeSingle();
    if (!lead) return NextResponse.json({ error: "Record not found." }, { status: 404 });
    const { data: membership } = await supabase.from("workspace_members").select("role, status")
      .eq("workspace_id", lead.workspace_id).eq("user_id", user.id).maybeSingle();
    if (membership?.status !== "active" || membership.role === "viewer") return NextResponse.json({ error: "Viewers can't send messages." }, { status: 403 });

    const { data: allowed } = await supabase.rpc("plan_allows", { ws: lead.workspace_id, feature: "whatsapp_send" });
    if (allowed === false) return NextResponse.json({ error: "Sending from Flowbase comes with the Business plan. Use \"Open in WhatsApp\", or upgrade in Settings → Plan & billing." }, { status: 402 });

    if (!channelStatus().whatsapp.ready) return NextResponse.json({ error: "WhatsApp sending isn't connected yet. Use \"Open in WhatsApp\" for now." }, { status: 503 });
    const to = normalisePhone(lead.phone);
    if (!to) return NextResponse.json({ error: "This record has no usable phone number." }, { status: 400 });

    const result = await sendWhatsAppTemplate({ to, template: name, language: String(language || "en").slice(0, 12), firstName: useFirstName ? firstNameOf(lead.contact_name) || "there" : null });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 });

    const { data: activity } = await supabase.from("lead_activities").insert({
      workspace_id: lead.workspace_id, lead_id: lead.id, type: "system",
      title: "WhatsApp sent from Flowbase", note: `Template ${name} to +${to}`, created_by: user.id,
    }).select("id, created_at").maybeSingle();
    return NextResponse.json({ ok: true, activityId: activity?.id || null, createdAt: activity?.created_at || null, to });
  } catch (error) {
    return NextResponse.json({ error: error.message || "The message could not be sent." }, { status: 500 });
  }
}
