// notify_db access, including the duplicate-safe reminder steps.
const schema = [
  `CREATE TABLE IF NOT EXISTS reminders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    subscription_id INT NOT NULL,
    subscription_name VARCHAR(100) NOT NULL,
    type VARCHAR(30) NOT NULL,
    target_date DATE NULL,
    send_at DATETIME NOT NULL,
    status ENUM('pending','sending','sent','failed','cancelled') NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0,
    last_error VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_reminder (subscription_id, type, send_at),
    INDEX idx_due (status, send_at),
    INDEX idx_user (user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS deliveries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    reminder_id INT NOT NULL,
    channel ENUM('email','push') NOT NULL,
    sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_delivery (reminder_id, channel)
  )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    p256dh VARCHAR(255) NOT NULL,
    auth VARCHAR(100) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_endpoint (endpoint),
    INDEX idx_user (user_id)
  )`,
];

function toReminder(row) {
  return {
    id: row.id,
    userId: row.user_id,
    subscriptionId: row.subscription_id,
    subscriptionName: row.subscription_name,
    type: row.type,
    targetDate: row.target_date,
    sendAt: row.send_at,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
  };
}

function createRepo(pool) {
  return {
    ping: () => pool.query('SELECT 1'),

    // Safe registration: the unique key (subscription, type, send time) means a
    // repeated registration updates the existing row instead of adding one.
    // Pending reminders that are no longer in the list are cancelled.
    async registerReminders({ userId, subscriptionId, subscriptionName, targetDate, reminders }) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const keep = new Set();
        for (const r of reminders) {
          const sendAt = new Date(r.sendAt);
          keep.add(`${r.type}|${sendAt.toISOString()}`);
          await conn.query(
            `INSERT INTO reminders (user_id, subscription_id, subscription_name, type, target_date, send_at)
             VALUES (?, ?, ?, ?, ?, ?) AS new
             ON DUPLICATE KEY UPDATE
               user_id = new.user_id,
               subscription_name = new.subscription_name,
               target_date = new.target_date,
               status = IF(reminders.status = 'cancelled', 'pending', reminders.status)`,
            [userId, subscriptionId, subscriptionName, r.type, targetDate || null, sendAt],
          );
        }
        const [pending] = await conn.query(
          "SELECT id, type, send_at FROM reminders WHERE subscription_id = ? AND status = 'pending'",
          [subscriptionId],
        );
        const stale = pending.filter((p) => !keep.has(`${p.type}|${new Date(p.send_at).toISOString()}`)).map((p) => p.id);
        if (stale.length) {
          await conn.query("UPDATE reminders SET status = 'cancelled' WHERE id IN (?) AND status = 'pending'", [stale]);
        }
        await conn.commit();
        return reminders.length;
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    },

    async findDue(now, limit = 100) {
      const [rows] = await pool.query(
        "SELECT * FROM reminders WHERE status = 'pending' AND send_at <= ? ORDER BY send_at LIMIT ?",
        [now, limit],
      );
      return rows.map(toReminder);
    },

    // Claim before sending: only one caller can move a row from pending to
    // sending, so a second timer run or a double send-now finds nothing.
    async claim(id) {
      const [result] = await pool.query(
        "UPDATE reminders SET status = 'sending' WHERE id = ? AND status = 'pending'",
        [id],
      );
      return result.affectedRows === 1;
    },

    async getDeliveredChannels(reminderId) {
      const [rows] = await pool.query('SELECT channel FROM deliveries WHERE reminder_id = ?', [reminderId]);
      return rows.map((r) => r.channel);
    },

    async recordDelivery(reminderId, channel) {
      await pool.query('INSERT IGNORE INTO deliveries (reminder_id, channel) VALUES (?, ?)', [reminderId, channel]);
    },

    async markSent(id) {
      await pool.query("UPDATE reminders SET status = 'sent', last_error = NULL WHERE id = ?", [id]);
    },

    // Failed attempt: back to pending, or failed after maxAttempts.
    // status is set before attempts because MySQL applies SET left to right.
    async release(id, error, maxAttempts) {
      await pool.query(
        `UPDATE reminders
         SET status = IF(attempts + 1 >= ?, 'failed', 'pending'),
             attempts = attempts + 1,
             last_error = ?
         WHERE id = ? AND status = 'sending'`,
        [maxAttempts, String(error).slice(0, 255), id],
      );
      const [rows] = await pool.query('SELECT status FROM reminders WHERE id = ?', [id]);
      return rows[0]?.status;
    },

    // If the service crashed while a reminder was "sending", put it back so it
    // is not lost. Channels already recorded in deliveries are not resent.
    async releaseStuck(minutes = 10) {
      const [result] = await pool.query(
        "UPDATE reminders SET status = 'pending' WHERE status = 'sending' AND updated_at < NOW() - INTERVAL ? MINUTE",
        [minutes],
      );
      return result.affectedRows;
    },

    async listForUser(userId) {
      const [rows] = await pool.query(
        'SELECT * FROM reminders WHERE user_id = ? ORDER BY send_at DESC LIMIT 100',
        [userId],
      );
      return rows.map(toReminder);
    },

    async savePushSubscription(userId, { endpoint, keys }) {
      await pool.query(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?) AS new
         ON DUPLICATE KEY UPDATE user_id = new.user_id, p256dh = new.p256dh, auth = new.auth`,
        [userId, endpoint, keys.p256dh, keys.auth],
      );
    },

    async getPushSubscriptions(userId) {
      const [rows] = await pool.query('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?', [userId]);
      return rows.map((r) => ({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }));
    },

    async deletePushSubscription(endpoint) {
      await pool.query('DELETE FROM push_subscriptions WHERE endpoint = ?', [endpoint]);
    },
  };
}

module.exports = { schema, createRepo };
