const CACHE_NAME = 'career-deck-pwa-v15';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './career.html', './career-ui.js', './career-engine.js', './career-motion.js', './career-skills.js', './career-playstyles.js', './career-history.js', './career-tactics.js', './career-season.js', './career-budget.js', './career-data.js', './career-finance.js', './career-mail.js', './career-competitions.js', './i18n.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // GitHub API calls (token, command queue) go straight to the network, never cached
  if (url.origin !== self.location.origin) return;
  // One cache entry per file: career-data.json?t=123 must not add a new multi-MB entry each load
  const key = url.origin + url.pathname;
  // Network-first so UI & Career data always update immediately when online, with offline cache fallback
  e.respondWith(
    fetch(e.request, { cache: 'no-store' })
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(key, clone));
        }
        return res;
      })
      .catch(() => caches.match(key).then((r) => r || caches.match(e.request, { ignoreSearch: true })))
  );
});
