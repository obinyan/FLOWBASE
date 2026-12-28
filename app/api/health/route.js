import { NextResponse } from "next/server";

// Uptime check: https://flowbase.plugnetwebenterprise.com.ng/api/health
// Answers {"status":"ok"} when the site AND the database respond. It reads no data:
// it calls public.health_check(), which only returns 'ok'. UptimeRobot calling this every
// few minutes also keeps the free Supabase project from pausing.
export const dynamic = "force-dynamic";

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const headers = { "Cache-Control": "no-store" };
  if (!url || !key) return NextResponse.json({ status: "ok", database: "not configured" }, { headers });
  const started = Date.now();
  try {
    const response = await fetch(`${url}/rest/v1/rpc/health_check`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || body !== "ok") throw new Error(`database answered ${response.status}`);
    return NextResponse.json({ status: "ok", database: "ok", ms: Date.now() - started }, { headers });
  } catch (error) {
    return NextResponse.json({ status: "down", database: "unreachable", detail: error.message }, { status: 503, headers });
  }
}
