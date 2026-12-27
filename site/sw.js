// الشبكة أولاً ثم النسخة المحفوظة: يفتح الموقع بلا إنترنت دون أن يعلق على نسخة قديمة.
const CACHE = 'katib-1'; // يستبدل النشر الرقم 1 برقم النسخة
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => clients.claim())));
// إشعارات الجوال: تصل ولو كان الموقع مغلقاً.
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* رسالة بلا نص */ }
  e.waitUntil(self.registration.showNotification('كاتب', { body: d.body || 'لديك عملية جديدة.', icon: 'assets/icon-192.png', badge: 'assets/badge.png', dir: 'rtl', lang: 'ar', data: d.url }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(/^#\/[\w/-]*$/.test(e.notification.data) ? e.notification.data : '#/home', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window' }).then(async (all) => {
    const c = all[0]; if (!c) return clients.openWindow(url);
    await c.focus(); return c.navigate(url);
  }).catch(() => clients.openWindow(url)));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /\/(rest|auth)\/v1\/|\.apk$/.test(url.pathname)) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
