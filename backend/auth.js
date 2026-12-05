// auth.js
// Login, logout and session helpers.
// bcryptjs is the pure-JavaScript implementation of the bcrypt algorithm.

const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('./database');

const router = express.Router();

// Block a request when nobody is logged in.
function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ ok: false, message: 'Not logged in.' });
  }
  next();
}

// Block a request when the logged-in role is not allowed.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ ok: false, message: 'Not logged in.' });
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).json({ ok: false, message: 'Access denied.' });
    }
    next();
  };
}

// POST /api/login
router.post('/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    // Server-side validation
    if (!username || !password) {
      return res
        .status(400)
        .json({ ok: false, message: 'Username and password are required.' });
    }

    if (username.length > 50 || password.length > 100) {
      return res
        .status(400)
        .json({ ok: false, message: 'Invalid username or password.' });
    }

    // Parameterized query prevents SQL injection.
    const [rows] = await pool.query(
      `SELECT id, username, password_hash, full_name, role
       FROM users
       WHERE username = ?
       LIMIT 1`,
      [username]
    );

    // Same generic message for unknown user and wrong password,
    // so attackers cannot discover which usernames exist.
    if (rows.length === 0) {
      return res
        .status(401)
        .json({ ok: false, message: 'Invalid username or password.' });
    }

    const user = rows[0];
    const passwordMatches = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatches) {
      return res
        .status(401)
        .json({ ok: false, message: 'Invalid username or password.' });
    }

    // Save only safe fields in the session (never the password hash).
    req.session.user = {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role
    };

    return res.json({
      ok: true,
      user: req.session.user,
      redirect: user.role === 'admin' ? '/admin.html' : '/lecturer.html'
    });
  } catch (err) {
    console.error('Login error:', err);
    return res
      .status(500)
      .json({ ok: false, message: 'Server error. Please try again.' });
  }
});

// POST /api/logout
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('Logout error:', err);
      return res
        .status(500)
        .json({ ok: false, message: 'Could not log out.' });
    }

    res.clearCookie('connect.sid');
    return res.json({ ok: true });
  });
});

// GET /api/me  - used by the pages to check the current session.
router.get('/me', (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ ok: false });
  }
  return res.json({ ok: true, user: req.session.user });
});

module.exports = { router, requireLogin, requireRole };
