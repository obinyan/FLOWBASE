import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { channelStatus } from "@/lib/campaignSender";

export const dynamic = "force-dynamic";

// Which sending channels are connected. Names of missing settings only, never their values.
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json(channelStatus());
}
