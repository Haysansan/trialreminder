// users_db access. Only this service reads or writes these tables.
const schema = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL DEFAULT '',
    password_hash VARCHAR(100) NOT NULL,
    email_on TINYINT(1) NOT NULL DEFAULT 1,
    push_on TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
];

function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    emailOn: Boolean(row.email_on),
    pushOn: Boolean(row.push_on),
  };
}

function createRepo(pool) {
  async function findById(id) {
    const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [id]);
    return toUser(rows[0]);
  }

  return {
    ping: () => pool.query('SELECT 1'),
    findById,
    async findByEmail(email) {
      const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
      return toUser(rows[0]);
    },
    async create({ email, name, passwordHash }) {
      try {
        const [result] = await pool.query(
          'INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)',
          [email, name, passwordHash],
        );
        return findById(result.insertId);
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return null;
        throw err;
      }
    },
    async updatePreferences(id, { emailOn, pushOn }) {
      await pool.query('UPDATE users SET email_on = ?, push_on = ? WHERE id = ?', [emailOn, pushOn, id]);
      return findById(id);
    },
  };
}

module.exports = { schema, createRepo };
