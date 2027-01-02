// Changes made while offline.
//
// When Flowbase can't reach the server (no internet, or the connection drops mid-save), a change
// stays on this device instead of being undone. For each kind of record (leads, tasks, calendar…)
// the outbox keeps the last copy the server is known to have. When the connection is back, each
// kind is saved by comparing that copy with what's on screen now, so every change made offline
// (added, edited or deleted) reaches the server in one go, in the order the kinds were touched.

const KEY = "flowbase:outbox:v1";
export const OUTBOX_EVENT = "flowbase:outbox";

const flushers = new Map();   // kind -> async (serverCopy) => void; throws when it couldn't save
let flushing = null;
let started = false;

export const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Errors that mean "couldn't reach the server", as opposed to the server saying no. */
export function isNetworkError(error) {
  if (!error) return false;
  const text = `${error.name || ""} ${error.message || error}`;
  return /failed to fetch|networkerror|network error|load failed|network request failed|fetch failed|internet|timed? ?out|ECONN|ENOTFOUND/i.test(text);
}

function read() {
  if (typeof window === "undefined") return { items: {}, order: [], changes: 0 };
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY) || "null");
    if (value && typeof value === "object" && value.items) return { order: [], changes: 0, ...value };
  } catch {}
  return { items: {}, order: [], changes: 0 };
}

function write(box) {
  try {
    if (!Object.keys(box.items).length) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(box));
  } catch {}
  window.dispatchEvent(new CustomEvent(OUTBOX_EVENT, { detail: outboxState() }));
}

/** Keep a change on this device. `serverCopy` is what the server had before this change. */
export function keepOffline(kind, serverCopy) {
  const box = read();
  if (!(kind in box.items)) {
    box.items[kind] = serverCopy === undefined ? null : serverCopy;
    box.order.push(kind);
  }
  box.changes = (box.changes || 0) + 1;
  box.since = box.since || Date.now();
  write(box);
  startOutbox();
}

export const hasPending = (kind) => kind in read().items;
export const outboxState = () => {
  const box = read();
  return { pending: Object.keys(box.items).length > 0, changes: box.changes || 0, kinds: box.order.filter((k) => k in box.items), since: box.since || null };
};

function clearKind(kind) {
  const box = read();
  delete box.items[kind];
  box.order = box.order.filter((k) => k !== kind);
  if (!Object.keys(box.items).length) { box.changes = 0; box.since = null; }
  write(box);
}

/** Thrown by a flusher whose part of Flowbase isn't ready yet: that kind is tried again later. */
export function notReady() { const error = new Error("Not ready yet"); error.code = "NOT_READY"; return error; }

/** How one kind of record is saved after being offline. */
export function registerFlusher(kind, fn) {
  flushers.set(kind, fn);
  if (hasPending(kind) && !isOffline()) void flushOutbox();
}

/**
 * Save everything waiting on this device. Stops at the first connection problem (it tries again when the
 * internet is back). A change the server refuses (for example no permission) is dropped, with a message,
 * so it doesn't block the others forever.
 */
export function flushOutbox() {
  if (flushing) return flushing;
  if (isOffline() || !outboxState().pending) return Promise.resolve(true);
  flushing = (async () => {
    window.dispatchEvent(new CustomEvent(OUTBOX_EVENT, { detail: { ...outboxState(), saving: true } }));
    let allSaved = true;
    for (const kind of outboxState().kinds) {
      const flusher = flushers.get(kind);
      if (!flusher) { allSaved = false; continue; }   // its part of Flowbase hasn't loaded yet
      const serverCopy = read().items[kind];
      try {
        await flusher(serverCopy);
        clearKind(kind);
      } catch (error) {
        if (error?.code === "NOT_READY") { allSaved = false; continue; }   // that part of Flowbase is still loading
        if (isOffline() || isNetworkError(error)) { allSaved = false; break; }
        console.error(`Flowbase: an offline change to ${kind} was refused:`, error);
        window.dispatchEvent(new CustomEvent("flowbase:sync-error", { detail: `A change made offline couldn't be saved: ${error?.message || error}` }));
        clearKind(kind);
      }
    }
    return allSaved;
  })().finally(() => {
    flushing = null;
    window.dispatchEvent(new CustomEvent(OUTBOX_EVENT, { detail: { ...outboxState(), saving: false } }));
  });
  return flushing;
}

/** Try again whenever the connection comes back, and every 30 seconds while something is waiting. */
export function startOutbox() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("online", () => { void flushOutbox(); });
  window.setInterval(() => { if (outboxState().pending && !isOffline()) void flushOutbox(); }, 30000);
}

/** Drop everything waiting (only used when signing out on purpose). */
export function clearOutbox() {
  try { window.localStorage.removeItem(KEY); } catch {}
  window.dispatchEvent(new CustomEvent(OUTBOX_EVENT, { detail: outboxState() }));
}
