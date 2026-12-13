// Network-first for navigation: never cache account, checkout or order responses.
// The worker provides installability without storing private data on the device.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let id;
  try { id = event.data?.json()?.id; } catch { /* Show the privacy-safe fallback. */ }
  event.waitUntil(self.registration.showNotification('Panchabindu', {
    body: 'নতুন অ্যাডমিন সতর্কতা / New admin alert',
    icon: '/favicon-192x192.png',
    tag: typeof id === 'string' && /^[\w-]{20,64}$/.test(id) ? id : 'panchabindu-alert',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL('/admin', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const client = clients.find((candidate) => candidate.url === target);
    return client ? client.focus() : self.clients.openWindow(target);
  }));
});