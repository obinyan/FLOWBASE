import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/providerOAuth";
import { pushReady, pushToUser } from "@/lib/pushSender";

export const dynamic = "force-dynamic";

// "Send a test" in Settings → Notifications: sends one notification to the signed-in person's devices.
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (!pushReady()) return NextResponse.json({ error: "Notifications aren't set up on the server yet." }, { status: 503 });
  const payload = JSON.stringify({ title: "Flowbase notifications are on", body: "You'll get reminders and updates here, even when Flowbase is closed.", url: "/settings", tag: "flowbase-test" });
  const result = await pushToUser(serviceClient(), user.id, payload);
  if (!result.sent) return NextResponse.json({ error: "No device on this account could be reached. Turn notifications off and on again on this device." }, { status: 404 });
  return NextResponse.json({ sent: result.sent });
}
