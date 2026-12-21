// 离线缓存:联网时先取最新文件(3 秒内没回应就用本机缓存),断网时用本机缓存。
// 这样上传新版本后,下次打开就是新版,不用删图标。
const VERSION = "2026-12-21-12", CACHE = "jiadi-" + VERSION, PRE = "jiadi-";
const FILES = ["./", "index.html", "app.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "pattern.svg", "pattern-dark.svg", "hero.svg", "big.svg", "big-dark.svg"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith(PRE) && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  const key = e.request.mode === "navigate" ? "./" : e.request;
  e.respondWith(caches.open(CACHE).then(async c => {
    const old = await c.match(key, { ignoreSearch: true });
    const net = fetch(new Request(e.request.url, { cache: "no-cache" })).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    if (!old) return net;
    return Promise.race([net.catch(() => old), new Promise(r => setTimeout(() => r(old.clone()), 3000))]);
  }));
});
