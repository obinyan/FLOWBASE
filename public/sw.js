// Flowbase service worker: lets the installed app open offline and shows notifications.
// It keeps the app's own files, and the pages you've already opened, so Flowbase can open with no
// internet; your records themselves stay in the app (changes made offline are saved when you're back online).
// Pages kept here are deleted when you log out.
const OFFLINE = "/offline.html";
const SHELL = "flowbase-shell-v2";   // offline page, icons, the app's code files (they never change once built)
const PAGES = "flowbase-pages-v1";   // the last copy of each page you opened

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll([OFFLINE, "/flowbase-icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== SHELL && key !== PAGES).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const isAppFile = (url) => url.origin === self.location.origin
  && (url.pathname.startsWith("/_next/static/") || /\.(?:png|svg|ico|woff2?)$/.test(url.pathname));
const NO_KEEP = /^\/(?:api|auth|login|signup|logout|reset|invite|portal)(?:\/|$)/;

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // The app's code files: from the phone or computer first (instant, and available offline).
  if (isAppFile(url)) {
    event.respondWith(caches.open(SHELL).then(async (cache) => {
      const kept = await cache.match(request);
      if (kept) return kept;
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    }));
    return;
  }

  // Pages: the internet first; with no internet, the last copy of that page, else the offline note.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && !response.redirected && url.origin === self.location.origin && !NO_KEEP.test(url.pathname)) {
          const copy = response.clone();
          caches.open(PAGES).then((cache) => cache.put(url.pathname, copy));
        }
        return response;
      } catch {
        const pages = await caches.open(PAGES);
        return (await pages.match(url.pathname)) || (await pages.match("/dashboard")) || (await caches.match(OFFLINE));
      }
    })());
  }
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
