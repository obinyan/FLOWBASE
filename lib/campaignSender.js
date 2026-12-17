// SERVER ONLY. Sends campaigns through Resend (email), Termii (SMS) and the WhatsApp Cloud API.
// Keys come from Vercel environment settings and never reach the browser.
import { createHmac, timingSafeEqual } from "node:crypto";
import { BATCH_SIZE, CHANNELS, buildAudience, campaignProblems, campaignFromRow, personFromRow, personalise, firstNameOf } from "@/lib/campaigns";

const env = (name) => (process.env[name] || "").trim();
const escapeHtml = (value) => String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------- which channels can send
export function channelStatus() {
  const check = (names) => names.filter((name) => !env(name));
  const emailMissing = env("FLOWBASE_CAMPAIGN_FROM") || env("FLOWBASE_INVITE_FROM") ? check(["RESEND_API_KEY"]) : check(["RESEND_API_KEY", "FLOWBASE_CAMPAIGN_FROM"]);
  const smsMissing = check(["TERMII_API_KEY", "TERMII_SENDER_ID"]);
  const whatsappMissing = check(["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"]);
  return {
    email: { ready: emailMissing.length === 0, missing: emailMissing, provider: CHANNELS.email.provider },
    sms: { ready: smsMissing.length === 0, missing: smsMissing, provider: CHANNELS.sms.provider },
    whatsapp: { ready: whatsappMissing.length === 0, missing: whatsappMissing, provider: CHANNELS.whatsapp.provider },
    scheduler: Boolean(env("CRON_SECRET")),
  };
}

// ---------------------------------------------------------------- unsubscribe links
const unsubscribeSecret = () => env("FLOWBASE_UNSUBSCRIBE_SECRET") || env("FLOWBASE_TOKEN_ENCRYPTION_KEY");
export function unsubscribeToken(recipientId) {
  const secret = unsubscribeSecret();
  if (!secret) return "";
  return createHmac("sha256", secret).update(`unsubscribe:${recipientId}`).digest("base64url").slice(0, 32);
}
export function checkUnsubscribeToken(recipientId, token) {
  const expected = unsubscribeToken(recipientId);
  if (!expected || !token || token.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}
export function siteOrigin(request) {
  return env("FLOWBASE_SITE_URL") || (request ? new URL(request.url).origin : "");
}

// ---------------------------------------------------------------- providers
function senderAddress(workspaceName) {
  const configured = env("FLOWBASE_CAMPAIGN_FROM") || env("FLOWBASE_INVITE_FROM");
  const address = (configured.match(/<([^>]+)>/) || [null, configured])[1].trim();
  const label = String(workspaceName || "Flowbase").replace(/[<>"\r\n]/g, "").slice(0, 60);
  return env("FLOWBASE_CAMPAIGN_FROM") && configured.includes("<") ? configured : `${label} <${address}>`;
}

function emailHtml(body, workspaceName, unsubscribeUrl) {
  const paragraphs = escapeHtml(body).split(/\n{2,}/).map((part) => `<p style="margin:0 0 14px">${part.replace(/\n/g, "<br>")}</p>`).join("");
  const footer = unsubscribeUrl
    ? `You are getting this because you are in touch with ${escapeHtml(workspaceName)}. <a href="${unsubscribeUrl}" style="color:#6b7280">Unsubscribe</a>`
    : `Sent by ${escapeHtml(workspaceName)}.`;
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111827"><div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px;padding:24px;font-size:15px;line-height:1.55">${paragraphs}</div><p style="max-width:560px;margin:14px auto 0;font-size:12px;color:#6b7280;text-align:center">${footer}</p></body></html>`;
}

async function sendEmails(batch, ctx) {
  const payload = batch.map((recipient) => {
    const person = { name: recipient.name, contact: recipient.contact };
    const token = unsubscribeToken(recipient.id);
    const unsubscribeUrl = token && ctx.origin ? `${ctx.origin}/api/campaigns/unsubscribe?r=${recipient.id}&t=${token}` : "";
    const text = personalise(ctx.campaign.body, person);
    return {
      from: senderAddress(ctx.workspaceName),
      to: [recipient.address],
      subject: personalise(ctx.campaign.subject, person).slice(0, 200),
      html: emailHtml(text, ctx.workspaceName, unsubscribeUrl),
      text: unsubscribeUrl ? `${text}\n\n—\nUnsubscribe: ${unsubscribeUrl}` : text,
      ...(ctx.replyTo ? { reply_to: ctx.replyTo } : {}),
      ...(unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    };
  });
  const response = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = body.message || body.error?.message || `Resend refused the emails (${response.status}).`;
    return batch.map(() => ({ ok: false, error }));
  }
  const ids = Array.isArray(body.data) ? body.data : [];
  return batch.map((_, index) => ({ ok: true, providerId: ids[index]?.id || null }));
}

/** Send plain emails through Resend (up to 100 per call). messages: [{ to, subject, html, text, replyTo? }] */
export async function sendEmailBatch(messages, workspaceName) {
  if (!messages.length) return [];
  const response = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify(messages.slice(0, 100).map((m) => ({ from: senderAddress(workspaceName), to: [m.to], subject: m.subject, html: m.html, text: m.text, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }))),
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) { const error = body.message || body.error?.message || `Resend refused the emails (${response.status}).`; return messages.map(() => ({ ok: false, error })); }
  return messages.map((_, i) => ({ ok: true, providerId: body.data?.[i]?.id || null }));
}

async function sendSms(recipient, ctx) {
  const base = env("TERMII_BASE_URL") || "https://api.ng.termii.com";
  const response = await fetch(`${base.replace(/\/$/, "")}/api/sms/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: env("TERMII_API_KEY"), to: recipient.address, from: env("TERMII_SENDER_ID"),
      sms: personalise(ctx.campaign.body, recipient), type: "plain", channel: env("TERMII_CHANNEL") || "generic",
    }),
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || (body.code && body.code !== "ok")) return { ok: false, error: body.message || `Termii refused the text (${response.status}).` };
  return { ok: true, providerId: body.message_id || null };
}

/** Send one approved WhatsApp template message. firstName fills the template's {{1}} when given. */
export async function sendWhatsAppTemplate({ to, template, language = "en", firstName = null }) {
  const version = env("WHATSAPP_API_VERSION") || "v21.0";
  const payload = { name: template, language: { code: language || "en" } };
  if (firstName !== null && firstName !== undefined) {
    payload.components = [{ type: "body", parameters: [{ type: "text", text: firstName || "there" }] }];
  }
  const response = await fetch(`https://graph.facebook.com/${version}/${env("WHATSAPP_PHONE_NUMBER_ID")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("WHATSAPP_ACCESS_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: payload }),
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, error: body.error?.error_user_msg || body.error?.message || `WhatsApp refused the message (${response.status}).` };
  return { ok: true, providerId: body.messages?.[0]?.id || null };
}

function sendWhatsApp(recipient, ctx) {
  return sendWhatsAppTemplate({
    to: recipient.address, template: ctx.campaign.whatsappTemplate, language: ctx.campaign.whatsappLanguage,
    firstName: ctx.campaign.whatsappFirstName ? firstNameOf(recipient.contact) || "there" : null,
  });
}

async function deliver(batch, ctx) {
  if (ctx.campaign.channel === "email") return sendEmails(batch, ctx);
  const results = [];
  for (const recipient of batch) {
    try {
      results.push(ctx.campaign.channel === "sms" ? await sendSms(recipient, ctx) : await sendWhatsApp(recipient, ctx));
    } catch (error) {
      results.push({ ok: false, error: error.message || "Could not reach the provider." });
    }
    await sleep(120);
  }
  return results;
}

// ---------------------------------------------------------------- loading
async function loadAll(db, tableName, columns, workspaceId) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(tableName).select(columns).eq("workspace_id", workspaceId).range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function loadCampaign(db, campaignId) {
  const { data, error } = await db.from("campaigns").select("*").eq("id", campaignId).maybeSingle();
  if (error) throw error;
  return data;
}

async function context(db, row, request) {
  const { data: workspace } = await db.from("workspaces").select("name").eq("id", row.workspace_id).maybeSingle();
  let replyTo = "";
  if (row.sent_by) {
    const { data: profile } = await db.from("profiles").select("email").eq("id", row.sent_by).maybeSingle();
    replyTo = profile?.email || "";
  }
  return { campaign: campaignFromRow(row), workspaceName: workspace?.name || "Flowbase", replyTo, origin: siteOrigin(request) };
}

// ---------------------------------------------------------------- start
/** Work out who a campaign goes to and mark it as sending. */
export async function startCampaign(db, campaignId, { actorId, request } = {}) {
  const row = await loadCampaign(db, campaignId);
  if (!row) return { error: "Campaign not found.", status: 404 };
  if (!["draft", "scheduled"].includes(row.status)) return { error: "This campaign has already been sent.", status: 409 };
  const campaign = campaignFromRow(row);
  const problems = campaignProblems(campaign);
  if (problems.length) return { error: problems[0], status: 400 };
  const channels = channelStatus();
  if (!channels[campaign.channel].ready) {
    const error = `${CHANNELS[campaign.channel].label} sending is not connected yet (${channels[campaign.channel].missing.join(", ")} missing in Vercel).`;
    if (row.status === "scheduled") await db.from("campaigns").update({ status: "failed", last_error: error, finished_at: new Date().toISOString() }).eq("id", row.id);
    return { error, status: 503 };
  }

  const [leads, stages] = await Promise.all([
    loadAll(db, "leads", "id, record_type, business_name, contact_name, email, phone, stage_id, source, archived, marketing_opt_out, priority", row.workspace_id),
    loadAll(db, "pipeline_stages", "id, name, terminal_type", row.workspace_id),
  ]);
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  const { recipients, skipped } = buildAudience(leads.map((lead) => personFromRow(lead, stageById)), campaign.audience, campaign.channel);
  const skippedCount = skipped.noAddress + skipped.optedOut + skipped.duplicate;
  if (!recipients.length) {
    const error = `No one in this audience has a usable ${CHANNELS[campaign.channel].addressLabel}.`;
    if (row.status === "scheduled") await db.from("campaigns").update({ status: "failed", last_error: error, skipped_count: skippedCount, finished_at: new Date().toISOString() }).eq("id", row.id);
    return { error, status: 400 };
  }

  // Claim the campaign (total -1 = still preparing the list), so it starts only once.
  const { data: claimed, error: claimError } = await db.from("campaigns")
    .update({ status: "sending", started_at: new Date().toISOString(), total_count: -1, skipped_count: skippedCount, sent_by: row.sent_by || actorId || row.created_by, last_error: null })
    .eq("id", row.id).in("status", ["draft", "scheduled"]).select("id");
  if (claimError) return { error: claimError.message, status: 403 };
  if (!claimed?.length) return { error: "This campaign is already being sent.", status: 409 };

  for (let i = 0; i < recipients.length; i += 500) {
    const chunk = recipients.slice(i, i + 500).map((r) => ({ workspace_id: row.workspace_id, campaign_id: row.id, lead_id: r.leadId, name: r.contact || r.name, address: r.address }));
    const { error } = await db.from("campaign_recipients").upsert(chunk, { onConflict: "campaign_id,address", ignoreDuplicates: true });
    if (error) {
      await db.from("campaigns").update({ status: "failed", last_error: error.message, total_count: 0 }).eq("id", row.id);
      return { error: error.message, status: 500 };
    }
  }
  await db.from("campaigns").update({ total_count: recipients.length }).eq("id", row.id);
  return { ok: true, total: recipients.length, skipped: skippedCount };
}

// ---------------------------------------------------------------- send one batch
async function recount(db, campaignId) {
  const count = async (status) => {
    const { count: n } = await db.from("campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).eq("status", status);
    return n || 0;
  };
  const [sent, failed, pending, sending] = await Promise.all([count("sent"), count("failed"), count("pending"), count("sending")]);
  return { sent, failed, pending, sending };
}

/** Send the next batch. Returns progress; done is true when everyone has been tried. */
export async function sendNextBatch(db, campaignId, { request, actorId, limit = BATCH_SIZE } = {}) {
  const row = await loadCampaign(db, campaignId);
  if (!row) return { error: "Campaign not found.", status: 404 };
  if (row.status !== "sending") return { ok: true, done: true, status: row.status, sent: row.sent_count, failed: row.failed_count, total: row.total_count };
  if (row.total_count < 0) return { ok: true, done: false, preparing: true };

  const ctx = await context(db, row, request);
  const { data: batch, error: claimError } = await db.rpc("claim_campaign_recipients", { p_campaign: row.id, p_limit: limit });
  if (claimError) return { error: claimError.message, status: 403 };

  if (batch?.length) {
    const leadIds = batch.map((r) => r.lead_id).filter(Boolean);
    const contacts = new Map();
    if (leadIds.length) {
      const { data } = await db.from("leads").select("id, business_name, contact_name").in("id", leadIds);
      (data || []).forEach((lead) => contacts.set(lead.id, lead));
    }
    const people = batch.map((r) => ({ ...r, name: contacts.get(r.lead_id)?.business_name || r.name, contact: contacts.get(r.lead_id)?.contact_name || r.name }));
    const results = await deliver(people, ctx);
    const now = new Date().toISOString();
    const activities = [];
    for (let i = 0; i < batch.length; i += 1) {
      const result = results[i] || { ok: false, error: "No answer from the provider." };
      await db.from("campaign_recipients").update(result.ok
        ? { status: "sent", sent_at: now, provider_id: result.providerId, error: null }
        : { status: "failed", error: String(result.error || "Not sent").slice(0, 500) }).eq("id", batch[i].id);
      if (result.ok && batch[i].lead_id) {
        activities.push({ workspace_id: row.workspace_id, lead_id: batch[i].lead_id, type: "system", title: `${CHANNELS[row.channel].label} campaign: ${row.name}`.slice(0, 200), note: (row.channel === "email" ? row.subject : row.channel === "whatsapp" ? `Template ${row.whatsapp_template}` : row.body)?.slice(0, 300) || null, created_by: actorId || row.sent_by });
      }
    }
    if (activities.length) await db.from("lead_activities").insert(activities);
  }

  const counts = await recount(db, row.id);
  const done = counts.pending === 0 && counts.sending === 0;
  const update = { sent_count: counts.sent, failed_count: counts.failed };
  if (done) {
    update.status = counts.sent > 0 ? "sent" : "failed";
    update.finished_at = new Date().toISOString();
    if (!counts.sent) {
      const { data: firstError } = await db.from("campaign_recipients").select("error").eq("campaign_id", row.id).eq("status", "failed").limit(1);
      update.last_error = firstError?.[0]?.error || "No messages could be sent.";
    }
  }
  await db.from("campaigns").update(update).eq("id", row.id).eq("status", "sending");
  return { ok: true, done, sent: counts.sent, failed: counts.failed, pending: counts.pending + counts.sending, total: row.total_count, status: done ? update.status : "sending" };
}
