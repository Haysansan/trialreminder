// subs_db access.
const schema = [
  `CREATE TABLE IF NOT EXISTS subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'other',
    price DECIMAL(10,2) NOT NULL DEFAULT 0,
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    cycle ENUM('monthly','yearly') NOT NULL DEFAULT 'monthly',
    trial_ends_at DATE NULL,
    renews_at DATE NULL,
    catalog_app_id INT NULL,
    status ENUM('active','cancelled') NOT NULL DEFAULT 'active',
    reminders_status ENUM('none','scheduled','pending') NOT NULL DEFAULT 'none',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_user (user_id),
    INDEX idx_reminders_status (reminders_status)
  )`,
];

const COLUMNS = {
  name: 'name',
  category: 'category',
  price: 'price',
  cycle: 'cycle',
  trialEndsAt: 'trial_ends_at',
  renewsAt: 'renews_at',
  status: 'status',
};

function toSub(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    category: row.category,
    price: Number(row.price),
    currency: row.currency,
    cycle: row.cycle,
    trialEndsAt: row.trial_ends_at,
    renewsAt: row.renews_at,
    catalogAppId: row.catalog_app_id,
    status: row.status,
    remindersStatus: row.reminders_status,
    createdAt: row.created_at,
  };
}

function createRepo(pool) {
  async function getById(id) {
    const [rows] = await pool.query('SELECT * FROM subscriptions WHERE id = ?', [id]);
    return toSub(rows[0]);
  }

  return {
    ping: () => pool.query('SELECT 1'),

    async list(userId) {
      const [rows] = await pool.query(
        'SELECT * FROM subscriptions WHERE user_id = ? ORDER BY status, COALESCE(trial_ends_at, renews_at), name',
        [userId],
      );
      return rows.map(toSub);
    },

    async get(userId, id) {
      const [rows] = await pool.query('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?', [id, userId]);
      return toSub(rows[0]);
    },

    async create(s) {
      const [result] = await pool.query(
        `INSERT INTO subscriptions (user_id, name, category, price, cycle, trial_ends_at, renews_at, catalog_app_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.userId, s.name, s.category, s.price, s.cycle, s.trialEndsAt, s.renewsAt, s.catalogAppId],
      );
      return getById(result.insertId);
    },

    async update(id, fields) {
      const sets = [];
      const params = [];
      for (const [key, column] of Object.entries(COLUMNS)) {
        if (fields[key] !== undefined) {
          sets.push(`${column} = ?`);
          params.push(fields[key]);
        }
      }
      if (sets.length) await pool.query(`UPDATE subscriptions SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
      return getById(id);
    },

    async setRemindersStatus(id, status) {
      await pool.query('UPDATE subscriptions SET reminders_status = ? WHERE id = ?', [status, id]);
    },

    async findPendingReminders(limit) {
      const [rows] = await pool.query(
        "SELECT * FROM subscriptions WHERE reminders_status = 'pending' ORDER BY updated_at LIMIT ?",
        [limit],
      );
      return rows.map(toSub);
    },
  };
}

module.exports = { schema, createRepo };
