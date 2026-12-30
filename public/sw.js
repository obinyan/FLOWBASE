// Flowbase service worker: keeps the installed app working well and shows notifications.
// It does not store your data. When there's no internet, pages show a short "you're offline" note.
const OFFLINE = "/offline.html";
const CACHE = "flowbase-shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // everything else goes straight to the network
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});

// Notifications from Flowbase (reminders, assignments, updates), shown even when Flowbase is closed.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  const title = data.title || "Flowbase";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    icon: "/flowbase-icon-192.png",
    badge: "/flowbase-icon-192.png",
    tag: data.tag || undefined,
    data: { url: data.url || "/dashboard" },
  }));
});

// Tapping a notification opens Flowbase on the right page (or brings an open Flowbase window forward).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/dashboard", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.focus();
        if ("navigate" in client) await client.navigate(url).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
