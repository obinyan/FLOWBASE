import { serviceClient } from "@/lib/providerOAuth";
import { checkUnsubscribeToken } from "@/lib/campaignSender";

export const dynamic = "force-dynamic";

const page = (title, text, form = "") => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>`
  + `<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111827">`
  + `<main style="max-width:420px;margin:24px;padding:28px;background:#fff;border-radius:12px;text-align:center;box-shadow:0 6px 24px rgba(17,24,39,.08)">`
  + `<h1 style="font-size:20px;margin:0 0 10px">${title}</h1><p style="margin:0 0 18px;line-height:1.5;color:#4b5563">${text}</p>${form}</main></body></html>`,
  { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
);

function params(request, formData) {
  const url = new URL(request.url);
  return { r: formData?.get("r") || url.searchParams.get("r") || "", t: formData?.get("t") || url.searchParams.get("t") || "" };
}

// Opening the link shows a button, so email scanners that open links don't unsubscribe people by accident.
export async function GET(request) {
  const { r, t } = params(request);
  if (!/^[0-9a-f-]{36}$/i.test(r) || !checkUnsubscribeToken(r, t)) return page("Link not valid", "This unsubscribe link is not valid. If you keep getting emails you don't want, reply to one of them and ask to be removed.");
  const form = `<form method="post"><input type="hidden" name="r" value="${r}"><input type="hidden" name="t" value="${t}"><button type="submit" style="border:0;border-radius:8px;padding:12px 20px;background:#6d5bd0;color:#fff;font-size:15px;cursor:pointer">Unsubscribe</button></form>`;
  return page("Stop these emails?", "You will no longer get campaign emails from this sender.", form);
}

// The button above, and one-click unsubscribe from mail apps (List-Unsubscribe-Post).
export async function POST(request) {
  let formData = null;
  try { formData = await request.formData(); } catch {}
  const { r, t } = params(request, formData);
  if (!/^[0-9a-f-]{36}$/i.test(r) || !checkUnsubscribeToken(r, t)) return page("Link not valid", "This unsubscribe link is not valid.");
  try {
    const db = serviceClient();
    const { data: recipient } = await db.from("campaign_recipients").select("lead_id").eq("id", r).maybeSingle();
    if (recipient?.lead_id) await db.from("leads").update({ marketing_opt_out: true, opted_out_at: new Date().toISOString() }).eq("id", recipient.lead_id);
    return page("You're unsubscribed", "You won't get any more campaign emails from this sender.");
  } catch {
    return page("Something went wrong", "We couldn't update your preference just now. Please try again later.");
  }
}
