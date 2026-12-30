/* Added to the generated service worker. Shows summary notifications. */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data.json();
  } catch {
    // A notification must still be shown for every push.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'WeightApp', {
      body: data.body || 'Your summary is ready.',
      icon: 'icon-192.png',
      tag: data.tag || 'summary',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const url = new URL('./#today', self.registration.scope).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => w.url.startsWith(self.registration.scope));
      if (open) {
        await open.focus();
        return open.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
