// WhatsApp from a record: open the composer, build WhatsApp links, log to the record's history.
import { normalisePhone, personFromUi, personalise } from "@/lib/campaigns";

export const OPEN_WHATSAPP_EVENT = "flowbase:open-whatsapp";
const ACTIVITY_KEY = "flowbase:client-activity:v1";

export function openWhatsApp(record) {
  if (typeof window === "undefined" || !record) return;
  window.dispatchEvent(new CustomEvent(OPEN_WHATSAPP_EVENT, { detail: record }));
}

export const STARTERS = [
  { id: "follow-up", label: "Follow up", text: "Hi {{first_name}}, just following up on our last conversation. Is now a good time to talk?" },
  { id: "payment", label: "Payment reminder", text: "Hi {{first_name}}, a friendly reminder about the outstanding payment for {{name}}. Let me know if you need the details again." },
  { id: "meeting", label: "Confirm a meeting", text: "Hi {{first_name}}, confirming our meeting. Please let me know if the time still works for you." },
  { id: "thanks", label: "Thank you", text: "Hi {{first_name}}, thank you for working with us. We really appreciate your business!" },
];

/** The record's phone in international form (e.g. 2348031234567), or "". */
export const whatsappNumber = (record) => normalisePhone(record?.phone);

/** Message with names filled in for this record. */
export const fillMessage = (text, record) => personalise(text, personFromUi(record || {}));

/** A link that opens WhatsApp (app or WhatsApp Web) on this chat with the message typed in, ready to send. */
export function whatsappLink(number, message) {
  const text = String(message || "").trim();
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** Add an entry to the record's activity history (synced to the database by backendSync). */
export function logWhatsAppActivity(record, { title, note }) {
  if (typeof window === "undefined" || !record?.id) return null;
  let stored = [];
  try { stored = JSON.parse(localStorage.getItem(ACTIVITY_KEY) || "[]"); } catch { stored = []; }
  const entry = { id: crypto.randomUUID(), clientId: record.id, type: "system", title, note: String(note || "").slice(0, 2000), createdAt: new Date().toISOString() };
  localStorage.setItem(ACTIVITY_KEY, JSON.stringify([entry, ...(Array.isArray(stored) ? stored : [])]));
  window.dispatchEvent(new Event("flowbase:client-activity-updated"));
  return entry;
}

/** Add a server-created entry to this browser's copy straight away (the live update would bring it a moment later). */
export function rememberServerActivity(record, { id, createdAt, title, note }) {
  if (typeof window === "undefined" || !record?.id || !id) return;
  let stored = [];
  try { stored = JSON.parse(localStorage.getItem(ACTIVITY_KEY) || "[]"); } catch { stored = []; }
  if (stored.some((item) => item.id === id)) return;
  localStorage.setItem(ACTIVITY_KEY, JSON.stringify([{ id, clientId: record.id, type: "system", title, note, createdAt: createdAt || new Date().toISOString() }, ...stored]));
  window.dispatchEvent(new Event("flowbase:client-activity-updated"));
}
