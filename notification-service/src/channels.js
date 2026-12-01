// Email (Nodemailer) and web push (web-push).
const nodemailer = require('nodemailer');
const webpush = require('web-push');
const logger = require('./lib/logger');

function createMailer() {
  const host = process.env.SMTP_HOST;
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || 'TrialReminder <no-reply@trialreminder.local>';
  let transport;
  if (host) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  } else {
    // No SMTP configured: emails are written to the log instead (demo mode).
    logger.warn('SMTP_HOST not set, emails will only be logged');
    transport = nodemailer.createTransport({ jsonTransport: true });
  }

  return {
    async send({ to, subject, text }) {
      const info = await transport.sendMail({ from, to, subject, text });
      if (!host) logger.info({ subject }, 'email (log only, SMTP not configured)');
      return info;
    },
  };
}

function createPush() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    logger.warn('VAPID keys not set, web push is disabled');
    return { enabled: false, publicKey: null, send: async () => 0 };
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', publicKey, privateKey);

  return {
    enabled: true,
    publicKey,
    // Returns how many browsers accepted the push. Expired subscriptions
    // (404/410) are removed. Throws only if every live endpoint failed.
    async send(targets, message, onGone) {
      let sent = 0;
      let lastError = null;
      for (const target of targets) {
        try {
          await webpush.sendNotification(target, JSON.stringify(message), { TTL: 86400 });
          sent += 1;
        } catch (err) {
          if (err.statusCode === 404 || err.statusCode === 410) await onGone(target.endpoint);
          else lastError = err;
        }
      }
      if (sent === 0 && lastError) throw lastError;
      return sent;
    },
  };
}

module.exports = { createMailer, createPush };
