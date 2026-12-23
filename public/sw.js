// Notifications only. Nothing is cached, so nobody is stuck on an old version.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => e.waitUntil((async () => {
  let m = { title: 'GeoBots', body: 'Open GeoBots for the latest.' };
  try { m = await (await fetch('/api/push/latest', { credentials: 'same-origin' })).json(); } catch { /* offline: show the plain message */ }
  await self.registration.showNotification(m.title, { body: m.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'alarm', renotify: true, requireInteraction: !!m.loud, vibrate: m.loud ? [400, 150, 400, 150, 800] : [150] });
})()));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(w => w[0] ? w[0].focus() : self.clients.openWindow('/'))); });
