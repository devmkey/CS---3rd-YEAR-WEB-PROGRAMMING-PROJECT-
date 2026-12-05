// database.js
// Creates one shared MySQL connection pool and makes sure a default
// admin account exists so the system can be tested after Step 2.

require('dotenv').config();

const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'attendance_db',
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Creates the first admin account only when the users table has no admin.
async function ensureDefaultAdmin() {
  const [admins] = await pool.query(
    "SELECT id FROM users WHERE role = 'admin' LIMIT 1"
  );

  if (admins.length > 0) {
    return;
  }

  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'Admin@123';

  const [existing] = await pool.query(
    'SELECT id FROM users WHERE username = ? LIMIT 1',
    [username]
  );

  if (existing.length > 0) {
    console.log(
      `[seed] Username "${username}" already exists but is not an admin. Skipping seed.`
    );
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  await pool.query(
    `INSERT INTO users (username, password_hash, full_name, role)
     VALUES (?, ?, ?, 'admin')`,
    [username, passwordHash, 'System Administrator']
  );

  console.log(`[seed] Default admin created with username "${username}".`);
}

module.exports = { pool, ensureDefaultAdmin };
