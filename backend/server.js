// server.js
// Starts Express, configures sessions, serves the frontend and mounts routes.

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const https = require('https');
const express = require('express');
const session = require('express-session');

const { ensureDefaultAdmin } = require('./database');
const { router: authRouter, requireMinRole } = require('./auth');
const adminRouter = require('./admin');
const attendanceRouter = require('./attendance');
const studentRouter = require('./student');
const qrRoutes = require('./qr');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Basic security: do not advertise the server framework.
app.disable('x-powered-by');

// Parse JSON and HTML form bodies.
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session cookie settings.
app.use(
  session({
    name: 'connect.sid',
    secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true, // JavaScript cannot read the cookie
      sameSite: 'lax', // reduces CSRF risk
      maxAge: 1000 * 60 * 60 * 2 // 2 hours
    }
  })
);

// API routes. The role hierarchy (admin > lecturer > student) decides
// who may reach which area.
app.use('/api', authRouter);
app.use('/api/admin', requireMinRole('admin'), adminRouter);
app.use('/api/lecturer', requireMinRole('lecturer'), attendanceRouter);
app.use('/api/student', requireMinRole('student'), studentRouter);
app.use('/api/lecturer/qr', requireMinRole('lecturer'), qrRoutes.lecturerRouter);
app.use('/api/student/qr', requireMinRole('student'), qrRoutes.studentRouter);

// Unknown API route.
app.use('/api', (req, res) => {
  res.status(404).json({ ok: false, message: 'Not found.' });
});

// Serve the frontend folder (login.html, css, js ...).
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Opening the site goes to the login page.
app.get('/', (req, res) => {
  res.redirect('/login.html');
});

// Central error handler.
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  if (res.headersSent) {
    return next(err);
  }
  return res.status(500).json({ ok: false, message: 'Server error.' });
});

async function start() {
  try {
    // Also verifies the database connection on startup.
    await ensureDefaultAdmin();
  } catch (err) {
    console.error('Failed to start server:', err.message);
    console.error('Check that MySQL is running and that .env is correct.');
    process.exit(1);
  }

  // HTTPS is optional: provide SSL_KEY_FILE and SSL_CERT_FILE in .env to enable
  // it. Android Chrome only allows camera access on HTTPS (or localhost).
  const sslKey = process.env.SSL_KEY_FILE;
  const sslCert = process.env.SSL_CERT_FILE;

  if (sslKey && sslCert) {
    try {
      https
        .createServer(
          { key: fs.readFileSync(sslKey), cert: fs.readFileSync(sslCert) },
          app
        )
        .listen(PORT, () => {
          console.log(`Server running at https://localhost:${PORT}`);
        });
    } catch (err) {
      console.error('Failed to start HTTPS server:', err.message);
      console.error('Check SSL_KEY_FILE and SSL_CERT_FILE in .env.');
      process.exit(1);
    }
  } else {
    app.listen(PORT, () => {
      console.log(`Server running at http://localhost:${PORT}`);
    });
  }
}

start();
