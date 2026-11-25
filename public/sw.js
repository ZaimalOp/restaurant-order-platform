// Background alerts for waiters (best effort). No offline cache: staff screens must always show live data.
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || 'Alert', { body: d.body || '', tag: d.title, renotify: true, vibrate: [160, 80, 160], data: { url: d.url || '/app' } }));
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
