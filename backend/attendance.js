// attendance.js
// Lecturer and attendance routes. Every route is protected by
// requireRole('lecturer') in server.js, so req.session.user is always
// a logged-in lecturer here.

const express = require('express');
const { pool } = require('./database');

const router = express.Router();

const SECTIONS = ['Section 1', 'Section 2'];
const CLASS_TYPES = ['Lecture', 'Laboratory'];
const STATUSES = ['Present', 'Absent'];

function positiveId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

// GET /api/lecturer/courses
// Only the courses assigned to the logged-in lecturer.
router.get('/courses', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.course_code, c.course_name
       FROM lecturer_courses lc
       JOIN courses c ON c.id = lc.course_id
       WHERE lc.lecturer_id = ?
       ORDER BY c.course_code`,
      [req.session.user.id]
    );

    return res.json({ ok: true, courses: rows });
  } catch (err) {
    console.error('List lecturer courses error:', err);
    return res.status(500).json({ ok: false, message: 'Could not load your courses.' });
  }
});

// GET /api/lecturer/students?section=Section%201
// The students of one section, used by the attendance page.
router.get('/students', async (req, res) => {
  const section = String(req.query.section || '').trim();

  if (!SECTIONS.includes(section)) {
    return res.status(400).json({ ok: false, message: 'Section must be "Section 1" or "Section 2".' });
  }

  try {
    const [rows] = await pool.query(
      `SELECT id, student_id, full_name, section, department
       FROM students
       WHERE section = ?
       ORDER BY student_id`,
      [section]
    );

    return res.json({ ok: true, students: rows });
  } catch (err) {
    console.error('List section students error:', err);
    return res.status(500).json({ ok: false, message: 'Could not load students.' });
  }
});

// POST /api/lecturer/attendance
// Saves one Present/Absent status for every student of the section.
// Body: { course_id, section, class_type, date, entries: [{ student_id, status }] }
router.post('/attendance', async (req, res) => {
  const lecturerId = req.session.user.id;
  const courseId = positiveId(req.body.course_id);
  const section = String(req.body.section || '').trim();
  const classType = String(req.body.class_type || '').trim();
  const date = String(req.body.date || '').trim();
  const entries = req.body.entries;

  if (!courseId || !SECTIONS.includes(section) || !CLASS_TYPES.includes(classType) || !isValidDate(date)) {
    return res.status(400).json({ ok: false, message: 'Invalid class selection.' });
  }
  if (date > todayISO()) {
    return res.status(400).json({ ok: false, message: 'Attendance cannot be recorded for a future date.' });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ ok: false, message: 'No students to save.' });
  }

  // Validate every entry and reject duplicate students.
  const statuses = new Map();
  for (const entry of entries) {
    const studentId = positiveId(entry && entry.student_id);
    const status = String((entry && entry.status) || '').trim();

    if (!studentId || !STATUSES.includes(status)) {
      return res.status(400).json({ ok: false, message: 'Invalid student entry.' });
    }
    if (statuses.has(studentId)) {
      return res.status(400).json({ ok: false, message: 'A student appears twice in the list.' });
    }
    statuses.set(studentId, status);
  }

  try {
    // The course must be assigned to the logged-in lecturer.
    const [assigned] = await pool.query(
      `SELECT c.id
       FROM lecturer_courses lc
       JOIN courses c ON c.id = lc.course_id
       WHERE lc.lecturer_id = ? AND c.id = ?
       LIMIT 1`,
      [lecturerId, courseId]
    );
    if (assigned.length === 0) {
      return res.status(403).json({ ok: false, message: 'You are not assigned to this course.' });
    }

    // The submitted list must match the students of this section exactly.
    const [sectionStudents] = await pool.query(
      'SELECT id FROM students WHERE section = ?',
      [section]
    );
    const sectionIds = new Set(sectionStudents.map((s) => s.id));
    const submittedIds = new Set(statuses.keys());
    const sameList =
      sectionIds.size === submittedIds.size &&
      Array.from(sectionIds).every((id) => submittedIds.has(id));

    if (!sameList) {
      return res.status(400).json({
        ok: false,
        message: 'The student list changed. Reload the page and try again.'
      });
    }

    // Insert all rows in one transaction: either everything is saved or nothing.
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      for (const [studentId, status] of statuses) {
        await connection.query(
          `INSERT INTO attendance
             (student_id, course_id, lecturer_id, section, date, class_type, status)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [studentId, courseId, lecturerId, section, date, classType, status]
        );
      }

      await connection.commit();
    } catch (err) {
      await connection.rollback();
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
          ok: false,
          message: 'Attendance for this class has already been saved.'
        });
      }
      throw err;
    } finally {
      connection.release();
    }

    return res.status(201).json({ ok: true, saved: statuses.size });
  } catch (err) {
    console.error('Save attendance error:', err);
    return res.status(500).json({ ok: false, message: 'Could not save attendance.' });
  }
});

// GET /api/lecturer/attendance
// The saved class sessions of the logged-in lecturer.
router.get('/attendance', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.section, DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.class_type,
              c.course_code, c.course_name,
              COUNT(CASE WHEN a.status = 'Present' THEN 1 END) AS present_count,
              COUNT(CASE WHEN a.status = 'Absent' THEN 1 END) AS absent_count,
              COUNT(*) AS total_students
       FROM attendance a
       JOIN courses c ON c.id = a.course_id
       WHERE a.lecturer_id = ?
       GROUP BY a.course_id, a.section, a.date, a.class_type, c.course_code, c.course_name
       ORDER BY a.date DESC, c.course_code, a.class_type, a.section`,
      [req.session.user.id]
    );

    return res.json({ ok: true, records: rows });
  } catch (err) {
    console.error('List lecturer attendance error:', err);
    return res.status(500).json({ ok: false, message: 'Could not load attendance records.' });
  }
});

module.exports = router;
