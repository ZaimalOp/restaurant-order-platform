// Staff screens (D-72): the app's own files and the last-opened staff pages are kept so a screen still opens
// without internet. Data is never cached here: it comes from the server, or from what the screen kept on the
// device, and the screen says when it is offline. Plus background alerts for waiters (best effort).
const PAGES = 'qrs-pages-v1';
const FILES = 'qrs-files-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('qrs-') && k !== PAGES && k !== FILES).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Built files never change under the same name: the copy on the device is always right.
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.open(FILES).then((c) =>
        c.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) c.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }
  // Staff pages: the network first; the last copy only when there is no connection.
  if (req.mode === 'navigate' && url.pathname.startsWith('/app/') && !url.pathname.startsWith('/app/login')) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.open(PAGES).then((c) => c.match(req).then((hit) => hit || Response.error()))),
    );
  }
});

self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(
    self.registration.showNotification(d.title || 'Alert', {
      body: d.body || '',
      tag: d.title,
      renotify: true,
      vibrate: [160, 80, 160],
      data: { url: d.url || '/app' },
    }),
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((list) => {
      const hit = list.find((c) => c.url.includes('/waiter'));
      return hit ? hit.focus() : self.clients.openWindow(e.notification.data.url);
    }),
  );
});
