// Service worker: makes LeadsMng installable and shows WhatsApp-style notifications
// plus the red number on the app icon, even while the app is closed.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Network only: the app needs the live server anyway. (Having a fetch handler keeps it installable everywhere.)
self.addEventListener('fetch', () => {});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data && event.data.text() };
  }
  const jobs = [];
  if (typeof data.badge === 'number' && self.navigator.setAppBadge) {
    jobs.push((data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => {}));
  }
  jobs.push(
    self.registration.showNotification(data.title || 'LeadsMng', {
      body: data.body || 'הודעה חדשה',
      tag: data.tag || 'leadsmng',
      renotify: true,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      dir: 'rtl',
      lang: 'he',
      data: { chatId: data.chatId || '' },
    }),
  );
  event.waitUntil(Promise.all(jobs));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chatId = event.notification.data && event.notification.data.chatId;
  const url = chatId ? `/?chat=${encodeURIComponent(chatId)}` : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins[0];
      if (win) {
        win.postMessage({ type: 'open-chat', chatId });
        return win.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
