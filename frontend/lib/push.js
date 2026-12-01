// Web Push: register the service worker, subscribe with the server's VAPID
// public key, and send the subscription to the Notification Service.
import { api } from './api';

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('This browser does not support push notifications.');
  }
  const { publicKey } = await api('/notifications/vapid-public-key');
  if (!publicKey) throw new Error('Push is not set up on the server (VAPID keys missing).');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications were not allowed.');

  const registration = await navigator.serviceWorker.register('/sw.js');
  const subscription = (await registration.pushManager.getSubscription())
    || (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));

  await api('/notifications/push/subscribe', { method: 'POST', body: subscription.toJSON() });
}
