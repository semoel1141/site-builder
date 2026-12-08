// שומר את קבצי האפליקציה כדי שתיפתח מהר גם בלי רשת. קריאות ל-AI ול-Netlify לא נשמרות.
const CACHE = "sb-v1";
const FILES = ["./", "index.html", "style.css", "app.js", "manifest.json", "icon.svg", "icon-180.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // קודם רשת (כדי לקבל עדכונים), ואם אין רשת – מהזיכרון
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});
