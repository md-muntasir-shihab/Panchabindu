// Network-first for navigation: never cache account, checkout or order responses.
// The worker provides installability without storing private data on the device.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));