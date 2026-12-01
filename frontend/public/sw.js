// Service worker: shows reminders sent by the Notification Service.
self.addEventListener('push', (event) => {
  let data = { title: 'TrialReminder', body: '' };
  try {
    data = event.data ? event.data.json() : data;
  } catch {
    data.body = event.data ? event.data.text() : '';
  }
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, tag: data.title }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/'));
});
