// qr.js
// QR-code attendance.
//
// Teacher: start a QR session for one class, display the rotating code, close it.
// Student: scan the code; the server marks the logged-in student Present.
// The student id always comes from the session, never from the request body.
//
// Security model:
//   - the QR token is 24 random bytes, stored only as a SHA-256 hash
//   - the token rotates every 30 seconds
//   - a session lasts 10 minutes by default
//   - closed or expired sessions are rejected
//   - the attendance unique key prevents duplicate rows
//
// The plaintext token is kept in memory so the dashboard and the projector
// show the same code between rotations. The app runs as one Node process;
// after a restart the next request simply generates a new token.

const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { pool } = require('./database');
const { positiveId, isValidDate, todayISO, SECTIONS, CLASS_TYPES } = require('./utils');

const TOKEN_TTL_SECONDS = 30;
const SESSION_TTL_MINUTES = 10;
const TOKEN_GRACE_SECONDS = 5;

// session id -> { token, expiresAt }  (never written to the database)
const tokenCache = new Map();

function fail(res, status, message) {
  return res.status(status).json({ ok: false, message });
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Absolute origin for the QR link. Set PUBLIC_ORIGIN when deployed behind a proxy.
function publicOrigin(req) {
  const configured = String(process.env.PUBLIC_ORIGIN || '').trim().replace(/\/+$/, '');
  return configured || `${req.protocol}://${req.get('host')}`;
}

async function qrSvgFor(req, token) {
  const url = `${publicOrigin(req)}/student.html#qr=${token}`;
  return QRCode.toString(url, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M'
  });
}

// A QR session row plus the course it belongs to.
async function loadSession(executor, id, lecturerId) {
  const [rows] = await executor.query(
    `SELECT qs.id, qs.lecturer_id, qs.course_id, qs.section, qs.class_type,
            DATE_FORMAT(qs.date, '%Y-%m-%d') AS date, qs.status,
            qs.started_at, qs.expires_at, qs.closed_at,
            c.course_code, c.course_name,
            TIMESTAMPDIFF(SECOND, NOW(), qs.expires_at) AS seconds_remaining
     FROM qr_sessions qs
     JOIN courses c ON c.id = qs.course_id
     WHERE qs.id = ? AND qs.lecturer_id = ?`,
    [id, lecturerId]
  );
  return rows[0] || null;
}

// Present students and every eligible student of the class section.
async function sessionCounts(executor, session) {
  const [[presentRow]] = await executor.query(
    `SELECT COUNT(*) AS present
     FROM attendance
     WHERE course_id = ? AND section = ? AND date = ? AND class_type = ?
       AND status = 'Present'`,
    [session.course_id, session.section, session.date, session.class_type]
  );
  const [[totalRow]] = await executor.query(
    'SELECT COUNT(*) AS total FROM students WHERE section = ?',
    [session.section]
  );
  return { present: Number(presentRow.present), total: Number(totalRow.total) };
}

// Returns the current token, rotating it when it is older than 30 seconds.
async function issueToken(sessionId) {
  const now = Date.now();
  let entry = tokenCache.get(sessionId);

  if (!entry || entry.expiresAt <= now) {
    const token = crypto.randomBytes(24).toString('base64url');
    await pool.query(
      `UPDATE qr_sessions
       SET token_hash = ?, token_expires_at = DATE_ADD(NOW(), INTERVAL ${TOKEN_TTL_SECONDS} SECOND)
       WHERE id = ?`,
      [hashToken(token), sessionId]
    );
    entry = { token, expiresAt: now + TOKEN_TTL_SECONDS * 1000 };
    tokenCache.set(sessionId, entry);
  }

  return entry;
}

// JSON shape shared by the dashboard and the projector.
async function sessionState(req, session) {
  const counts = await sessionCounts(pool, session);
  const expired = Number(session.seconds_remaining) <= 0;
  const isActive = session.status === 'active';

  let qrSvg = null;
  let tokenSeconds = 0;

  if (isActive && !expired) {
    const entry = await issueToken(session.id);
    tokenSeconds = Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / 1000));
    qrSvg = await qrSvgFor(req, entry.token);
  }

  return {
    ok: true,
    session: {
      id: session.id,
      course_id: session.course_id,
      course_code: session.course_code,
      course_name: session.course_name,
      section: session.section,
      class_type: session.class_type,
      date: session.date,
      status: !isActive ? 'closed' : expired ? 'expired' : 'active',
      seconds_remaining: Math.max(0, Number(session.seconds_remaining) || 0),
      token_seconds_remaining: tokenSeconds,
      present_count: counts.present,
      total_students: counts.total
    },
    qr_svg: qrSvg
  };
}

// ============================================================
// Teacher routes  (mounted at /api/lecturer/qr)
// ============================================================

const lecturerRouter = express.Router();

// GET /sessions/active - the session to restore after a page reload.
lecturerRouter.get('/sessions/active', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id FROM qr_sessions
       WHERE lecturer_id = ? AND status = 'active'
       ORDER BY id DESC LIMIT 1`,
      [req.session.user.id]
    );
    if (rows.length === 0) {
      return res.json({ ok: true, session: null });
    }
    const session = await loadSession(pool, rows[0].id, req.session.user.id);
    return res.json(await sessionState(req, session));
  } catch (err) {
    console.error('Load active QR session error:', err);
    return fail(res, 500, 'Could not load the QR session.');
  }
});

// POST /sessions - start (or reuse) a QR session for a class.
lecturerRouter.post('/sessions', async (req, res) => {
  const lecturerId = req.session.user.id;
  const courseId = positiveId(req.body.course_id);
  const section = String(req.body.section || '').trim();
  const classType = String(req.body.class_type || '').trim();
  const date = String(req.body.date || '').trim();

  if (!courseId || !SECTIONS.includes(section) || !CLASS_TYPES.includes(classType) || !isValidDate(date)) {
    return fail(res, 400, 'Choose a course, section, class type and a valid date.');
  }
  if (date > todayISO()) {
    return fail(res, 400, 'QR attendance cannot be started for a future date.');
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [assigned] = await connection.query(
      'SELECT id FROM lecturer_courses WHERE lecturer_id = ? AND course_id = ? LIMIT 1',
      [lecturerId, courseId]
    );
    if (assigned.length === 0) {
      await connection.rollback();
      return fail(res, 403, 'You are not assigned to this course.');
    }

    // Never mix QR attendance with a class that was already recorded.
    const [existing] = await connection.query(
      `SELECT id FROM attendance
       WHERE course_id = ? AND section = ? AND date = ? AND class_type = ? LIMIT 1`,
      [courseId, section, date, classType]
    );
    if (existing.length > 0) {
      await connection.rollback();
      return fail(res, 409, 'Attendance for this class has already been saved. Open it from Records to edit it.');
    }

    const [active] = await connection.query(
      `SELECT id FROM qr_sessions
       WHERE lecturer_id = ? AND course_id = ? AND section = ? AND class_type = ? AND date = ?
         AND status = 'active'
       ORDER BY id DESC LIMIT 1`,
      [lecturerId, courseId, section, classType, date]
    );

    let sessionId;
    let created = false;

    if (active.length > 0) {
      sessionId = active[0].id;
    } else {
      const token = crypto.randomBytes(24).toString('base64url');
      const [result] = await connection.query(
        `INSERT INTO qr_sessions
           (lecturer_id, course_id, section, class_type, date, token_hash, token_expires_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ${TOKEN_TTL_SECONDS} SECOND),
                 DATE_ADD(NOW(), INTERVAL ${SESSION_TTL_MINUTES} MINUTE))`,
        [lecturerId, courseId, section, classType, date, hashToken(token)]
      );
      sessionId = result.insertId;
      created = true;
      tokenCache.set(sessionId, { token, expiresAt: Date.now() + TOKEN_TTL_SECONDS * 1000 });
    }

    await connection.commit();

    const session = await loadSession(pool, sessionId, lecturerId);
    return res.status(created ? 201 : 200).json(await sessionState(req, session));
  } catch (err) {
    if (connection) {
      try { await connection.rollback(); } catch (rollbackErr) { /* ignore */ }
    }
    console.error('Create QR session error:', err);
    return fail(res, 500, 'Could not start the QR session.');
  } finally {
    if (connection) connection.release();
  }
});

// GET /sessions/:id - live state, rotates the token when needed.
lecturerRouter.get('/sessions/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid session id.');

  try {
    const session = await loadSession(pool, id, req.session.user.id);
    if (!session) return fail(res, 404, 'Session not found.');
    return res.json(await sessionState(req, session));
  } catch (err) {
    console.error('Load QR session error:', err);
    return fail(res, 500, 'Could not load the QR session.');
  }
});

// POST /sessions/:id/close - finalize: scanners stay Present, everyone else Absent.
lecturerRouter.post('/sessions/:id/close', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid session id.');

  const lecturerId = req.session.user.id;
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT id, lecturer_id, course_id, section, class_type,
              DATE_FORMAT(date, '%Y-%m-%d') AS date, status
       FROM qr_sessions
       WHERE id = ? AND lecturer_id = ?
       FOR UPDATE`,
      [id, lecturerId]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return fail(res, 404, 'Session not found.');
    }

    const session = rows[0];

    if (session.status !== 'closed') {
      const [students] = await connection.query(
        'SELECT id FROM students WHERE section = ?',
        [session.section]
      );

      // ON DUPLICATE KEY UPDATE id = id is a deliberate no-op: existing
      // records (including the Present rows from scans) are never overwritten.
      for (const student of students) {
        await connection.query(
          `INSERT INTO attendance
             (student_id, course_id, lecturer_id, section, date, class_type, status)
           VALUES (?, ?, ?, ?, ?, ?, 'Absent')
           ON DUPLICATE KEY UPDATE id = id`,
          [student.id, session.course_id, session.lecturer_id, session.section, session.date, session.class_type]
        );
      }

      await connection.query(
        "UPDATE qr_sessions SET status = 'closed', closed_at = NOW() WHERE id = ?",
        [id]
      );
    }

    await connection.commit();
    tokenCache.delete(id);

    const counts = await sessionCounts(pool, session);
    return res.json({
      ok: true,
      present: counts.present,
      absent: Math.max(0, counts.total - counts.present),
      total: counts.total
    });
  } catch (err) {
    if (connection) {
      try { await connection.rollback(); } catch (rollbackErr) { /* ignore */ }
    }
    console.error('Close QR session error:', err);
    return fail(res, 500, 'Could not close the QR session.');
  } finally {
    if (connection) connection.release();
  }
});

// ============================================================
// Student routes  (mounted at /api/student/qr)
// ============================================================

const studentRouter = express.Router();

// POST /scan  body: { token }
// Marks the logged-in student Present. The token only identifies the class;
// the student is always the authenticated user.
studentRouter.post('/scan', async (req, res) => {
  const studentId = positiveId(req.session.user && req.session.user.studentId);
  if (!studentId) {
    return fail(res, 403, 'This account is not linked to a student record.');
  }

  const token = String(req.body.token || '').trim();
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) {
    return fail(res, 400, 'This is not a valid attendance QR code.');
  }
  const tokenHash = hashToken(token);

  let connection;
  try {
    const [found] = await pool.query(
      'SELECT id FROM qr_sessions WHERE token_hash = ? LIMIT 1',
      [tokenHash]
    );
    if (found.length === 0) {
      return fail(res, 404, 'This QR code is not valid. Ask your teacher to show the current code.');
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT id, lecturer_id, course_id, section, class_type,
              DATE_FORMAT(date, '%Y-%m-%d') AS date, status, token_hash,
              TIMESTAMPDIFF(SECOND, NOW(), expires_at) AS seconds_remaining,
              (token_expires_at < DATE_SUB(NOW(), INTERVAL ${TOKEN_GRACE_SECONDS} SECOND)) AS token_expired
       FROM qr_sessions
       WHERE id = ?
       FOR UPDATE`,
      [found[0].id]
    );
    const session = rows[0];

    if (!session || session.status !== 'active') {
      await connection.rollback();
      return fail(res, 410, 'This attendance session has ended.');
    }
    if (session.token_hash !== tokenHash) {
      await connection.rollback();
      return fail(res, 410, 'This QR code has expired. Scan the code shown on screen now.');
    }
    if (Number(session.seconds_remaining) <= 0) {
      await connection.rollback();
      return fail(res, 410, 'This attendance session has expired.');
    }
    if (Number(session.token_expired) === 1) {
      await connection.rollback();
      return fail(res, 410, 'This QR code has expired. Scan the code shown on screen now.');
    }

    const [studentRows] = await connection.query(
      'SELECT id, section FROM students WHERE id = ?',
      [studentId]
    );
    if (studentRows.length === 0) {
      await connection.rollback();
      return fail(res, 403, 'Student record not found.');
    }
    if (studentRows[0].section !== session.section) {
      await connection.rollback();
      return fail(res, 403, `This session is for ${session.section}.`);
    }

    // This schema enrolls students by section; also make sure the course is
    // still taught by the teacher who started the session.
    const [assigned] = await connection.query(
      'SELECT id FROM lecturer_courses WHERE lecturer_id = ? AND course_id = ? LIMIT 1',
      [session.lecturer_id, session.course_id]
    );
    if (assigned.length === 0) {
      await connection.rollback();
      return fail(res, 409, 'This class is no longer active.');
    }

    const [insert] = await connection.query(
      `INSERT INTO attendance
         (student_id, course_id, lecturer_id, section, date, class_type, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Present')
       ON DUPLICATE KEY UPDATE id = id`,
      [studentId, session.course_id, session.lecturer_id, session.section, session.date, session.class_type]
    );

    const [courseRows] = await connection.query(
      'SELECT course_code, course_name FROM courses WHERE id = ?',
      [session.course_id]
    );
    const course = courseRows[0] || {};

    if (insert.affectedRows === 0) {
      const [existing] = await connection.query(
        `SELECT status FROM attendance
         WHERE student_id = ? AND course_id = ? AND date = ? AND class_type = ? LIMIT 1`,
        [studentId, session.course_id, session.date, session.class_type]
      );
      await connection.commit();

      if (existing.length > 0 && existing[0].status === 'Present') {
        return res.json({
          ok: true,
          alreadyMarked: true,
          message: 'You are already marked Present for this class.',
          course: {
            code: course.course_code,
            name: course.course_name,
            section: session.section,
            class_type: session.class_type,
            date: session.date
          }
        });
      }
      return fail(res, 409, 'Attendance for this class was already recorded.');
    }

    await connection.commit();
    return res.status(201).json({
      ok: true,
      alreadyMarked: false,
      message: 'You are marked Present.',
      course: {
        code: course.course_code,
        name: course.course_name,
        section: session.section,
        class_type: session.class_type,
        date: session.date
      }
    });
  } catch (err) {
    if (connection) {
      try { await connection.rollback(); } catch (rollbackErr) { /* ignore */ }
    }
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'You are already marked for this class.');
    }
    console.error('QR scan error:', err);
    return fail(res, 500, 'Could not record your attendance.');
  } finally {
    if (connection) connection.release();
  }
});

module.exports = { lecturerRouter, studentRouter };
