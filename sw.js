self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  const m = e.data?.json() ?? { title: 'Tavelswipe' };
  e.waitUntil(self.registration.showNotification(m.title, { body: m.body, tag: m.tag, icon: 'icon-192.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async list => {
    if (!list.length) return self.clients.openWindow('./');
    await list[0].focus();
    list[0].postMessage('uppdatera');
  }));
});
