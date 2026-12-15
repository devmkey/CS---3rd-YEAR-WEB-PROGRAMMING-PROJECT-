// auth.js
// Login, logout and session helpers.
// bcryptjs is the pure-JavaScript implementation of the bcrypt algorithm.

const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('./database');

const router = express.Router();

// Hierarchical rights: admin > lecturer (teacher) > student.
// requireMinRole lets a route accept a role and every role above it.
const ROLE_LEVELS = { student: 1, lecturer: 2, admin: 3 };

function roleLevel(role) {
  return ROLE_LEVELS[role] || 0;
}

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

// Allows the given role and any role above it in the hierarchy.
function requireMinRole(minRole) {
  const minimum = roleLevel(minRole);
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ ok: false, message: 'Not logged in.' });
    }
    if (roleLevel(req.session.user.role) < minimum) {
      return res.status(403).json({ ok: false, message: 'Access denied.' });
    }
    next();
  };
}

// POST /api/register
// Student self-registration: the student ID must already exist in the
// students table (added by the admin), then the student chooses a password.
router.post('/register', async (req, res) => {
  try {
    const studentCode = String(req.body.student_id || '').trim().toUpperCase();
    const password = String(req.body.password || '');
    const confirmPassword = String(req.body.confirm_password || '');

    if (!studentCode || !password || !confirmPassword) {
      return res.status(400).json({ ok: false, message: 'Student ID and password are required.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ ok: false, message: 'Passwords do not match.' });
    }
    if (password.length < 6 || password.length > 100) {
      return res.status(400).json({ ok: false, message: 'Password must be between 6 and 100 characters.' });
    }

    const [students] = await pool.query(
      'SELECT id, student_id, full_name FROM students WHERE student_id = ? LIMIT 1',
      [studentCode]
    );

    if (students.length === 0) {
      return res.status(404).json({
        ok: false,
        message: 'No student with this ID. Ask your admin to add you first.'
      });
    }

    const student = students[0];

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE username = ? OR student_id = ? LIMIT 1',
      [studentCode, student.id]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        ok: false,
        message: 'An account for this student already exists. Please log in.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    await pool.query(
      `INSERT INTO users (username, password_hash, full_name, role, student_id)
       VALUES (?, ?, ?, 'student', ?)`,
      [studentCode, passwordHash, student.full_name, student.id]
    );

    return res.status(201).json({ ok: true });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ ok: false, message: 'Server error. Please try again.' });
  }
});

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
      `SELECT id, username, password_hash, full_name, role, student_id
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
      role: user.role,
      studentId: user.student_id || null
    };

    const redirect =
      user.role === 'admin'
        ? '/admin.html'
        : user.role === 'student'
          ? '/student.html'
          : '/lecturer.html';

    return res.json({
      ok: true,
      user: req.session.user,
      redirect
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

module.exports = { router, requireLogin, requireRole, requireMinRole, ROLE_LEVELS };
