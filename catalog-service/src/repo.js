// catalog_db access.
const seed = require('./seed');

const schema = [
  `CREATE TABLE IF NOT EXISTS apps (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    category VARCHAR(50) NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'USD',
    cycle ENUM('monthly','yearly') NOT NULL DEFAULT 'monthly',
    trial_days INT NOT NULL DEFAULT 0,
    website VARCHAR(255) NULL,
    INDEX idx_category (category)
  )`,
];

function toApp(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    price: Number(row.price),
    currency: row.currency,
    cycle: row.cycle,
    trialDays: row.trial_days,
    website: row.website,
  };
}

function createRepo(pool) {
  return {
    ping: () => pool.query('SELECT 1'),

    // INSERT IGNORE keeps any prices you changed by hand.
    async seed() {
      for (const app of seed) {
        await pool.query(
          `INSERT IGNORE INTO apps (name, category, price, cycle, trial_days, website)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [app.name, app.category, app.price, app.cycle, app.trialDays, app.website],
        );
      }
    },

    async list({ category, q } = {}) {
      const where = [];
      const params = [];
      if (category) {
        where.push('category = ?');
        params.push(category);
      }
      if (q) {
        where.push('name LIKE ?');
        params.push(`%${q.replace(/[%_\\]/g, '\\$&')}%`);
      }
      const sql = `SELECT * FROM apps ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY name`;
      const [rows] = await pool.query(sql, params);
      return rows.map(toApp);
    },

    async findByName(name) {
      const [rows] = await pool.query('SELECT * FROM apps WHERE name = ?', [name]);
      return toApp(rows[0]);
    },

    async findById(id) {
      const [rows] = await pool.query('SELECT * FROM apps WHERE id = ?', [id]);
      return toApp(rows[0]);
    },

    async findAlternatives(app) {
      const [rows] = await pool.query(
        'SELECT * FROM apps WHERE category = ? AND id <> ? ORDER BY price, name',
        [app.category, app.id],
      );
      return rows.map(toApp);
    },

    async categories() {
      const [rows] = await pool.query('SELECT DISTINCT category FROM apps ORDER BY category');
      return rows.map((r) => r.category);
    },
  };
}

module.exports = { schema, createRepo };
