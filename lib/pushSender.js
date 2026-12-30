import { sendNotification, setVapidDetails } from "web-push";

// Sends Flowbase notifications to people's phones and computers (web push).
// Settings (Vercel, server only except the public key):
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY   public key, also used by the browser when someone turns notifications on
//   VAPID_PRIVATE_KEY              private key (never NEXT_PUBLIC_)
//   VAPID_SUBJECT                  optional contact, default mailto:plugnetwebenterprise@gmail.com
// Make the pair once with:  npx web-push generate-vapid-keys

const env = (name) => (process.env[name] || "").trim();
let configured = false;

export function pushReady() {
  return Boolean(env("NEXT_PUBLIC_VAPID_PUBLIC_KEY") && env("VAPID_PRIVATE_KEY"));
}

function configure() {
  if (configured) return true;
  if (!pushReady()) return false;
  setVapidDetails(env("VAPID_SUBJECT") || "mailto:plugnetwebenterprise@gmail.com", env("NEXT_PUBLIC_VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY"));
  configured = true;
  return true;
}

const clip = (text, max) => (text && text.length > max ? `${text.slice(0, max - 1)}…` : text || "");

export function pushPayload(notification) {
  return JSON.stringify({
    title: clip(notification.title || "Flowbase", 80),
    body: clip(notification.detail || "", 160),
    url: notification.href || "/dashboard",
    tag: notification.payload?.reminder_key || notification.id,
  });
}

// Sends one message to all of a person's devices. Removes devices the browser says are gone.
export async function pushToUser(db, userId, payload) {
  if (!configure()) return { sent: 0, skipped: "not configured" };
  const { data: devices } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth,failures").eq("user_id", userId);
  let sent = 0;
  for (const device of devices || []) {
    try {
      await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, { TTL: 60 * 60 * 12, urgency: "normal" });
      sent += 1;
      await db.from("push_subscriptions").update({ last_used_at: new Date().toISOString(), failures: 0 }).eq("id", device.id);
    } catch (error) {
      const gone = error?.statusCode === 404 || error?.statusCode === 410;
      if (gone || device.failures >= 4) await db.from("push_subscriptions").delete().eq("id", device.id);
      else await db.from("push_subscriptions").update({ failures: device.failures + 1 }).eq("id", device.id);
    }
  }
  return { sent };
}

// Pushes every notification created in the last day that hasn't been pushed yet.
export async function sendPendingPushes(db, { timeLeft = () => true, limit = 200 } = {}) {
  const report = { notifications: 0, sent: 0 };
  if (!configure()) return { ...report, skipped: "not configured" };
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: pending } = await db.from("notifications")
    .select("id,user_id,title,detail,href,payload,read_at")
    .is("pushed_at", null).gte("created_at", since).order("created_at").limit(limit);
  for (const notification of pending || []) {
    if (!timeLeft()) break;
    // mark first, so a slow run can never send the same one twice
    const { data: claimed } = await db.from("notifications").update({ pushed_at: new Date().toISOString() })
      .eq("id", notification.id).is("pushed_at", null).select("id");
    if (!claimed?.length) continue;
    report.notifications += 1;
    if (notification.read_at) continue; // already seen in the app
    const result = await pushToUser(db, notification.user_id, pushPayload(notification));
    report.sent += result.sent || 0;
  }
  return report;
}

export async function runReminders(db, { timeLeft = () => true } = {}) {
  const report = {};
  const { data, error } = await db.rpc("run_due_reminders");
  report.created = error ? 0 : data;
  if (error) report.error = error.message;
  report.push = await sendPendingPushes(db, { timeLeft });
  return report;
}
