// student.js
// Student-only routes. Students can only ever see their own
// attendance, linked through users.student_id.

const express = require('express');
const { pool } = require('./database');
const { positiveId } = require('./utils');

const router = express.Router();

// Every route needs a student record linked to the logged-in account.
function requireStudentProfile(req, res) {
  const studentId = positiveId(req.session.user && req.session.user.studentId);
  if (!studentId) {
    res.status(403).json({
      ok: false,
      message: 'This account is not linked to a student record.'
    });
    return null;
  }
  return studentId;
}

// GET /api/student/attendance
// Per-subject summary for the logged-in student.
router.get('/attendance', async (req, res) => {
  const studentId = requireStudentProfile(req, res);
  if (!studentId) return;

  try {
    const [courses] = await pool.query(
      `SELECT c.id AS course_id, c.course_code, c.course_name,
              COUNT(*) AS total,
              SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
              SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count
       FROM attendance a
       JOIN courses c ON c.id = a.course_id
       WHERE a.student_id = ?
       GROUP BY c.id, c.course_code, c.course_name
       ORDER BY c.course_code`,
      [studentId]
    );

    const result = courses.map((row) => {
      const total = Number(row.total);
      const presentCount = Number(row.present_count);
      return {
        ...row,
        total,
        present_count: presentCount,
        absent_count: Number(row.absent_count),
        percentage: total ? Math.round((presentCount / total) * 1000) / 10 : 0
      };
    });

    const total = result.reduce((sum, row) => sum + row.total, 0);
    const present = result.reduce((sum, row) => sum + row.present_count, 0);

    return res.json({
      ok: true,
      courses: result,
      overall: {
        total,
        present,
        absent: total - present,
        percentage: total ? Math.round((present / total) * 1000) / 10 : 0
      }
    });
  } catch (err) {
    console.error('Student attendance summary error:', err);
    return res.status(500).json({ ok: false, message: 'Could not load your attendance.' });
  }
});

// GET /api/student/attendance/:courseId
// Every saved session for one of the student's subjects.
router.get('/attendance/:courseId', async (req, res) => {
  const studentId = requireStudentProfile(req, res);
  if (!studentId) return;

  const courseId = positiveId(req.params.courseId);
  if (!courseId) {
    return res.status(400).json({ ok: false, message: 'Invalid course id.' });
  }

  try {
    const [courseRows] = await pool.query(
      'SELECT id, course_code, course_name FROM courses WHERE id = ?',
      [courseId]
    );
    if (courseRows.length === 0) {
      return res.status(404).json({ ok: false, message: 'Course not found.' });
    }

    const [records] = await pool.query(
      `SELECT DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.class_type,
              a.section, a.status, u.full_name AS lecturer_name
       FROM attendance a
       JOIN users u ON u.id = a.lecturer_id
       WHERE a.student_id = ? AND a.course_id = ?
       ORDER BY a.date DESC, a.class_type`,
      [studentId, courseId]
    );

    return res.json({ ok: true, course: courseRows[0], records });
  } catch (err) {
    console.error('Student attendance detail error:', err);
    return res.status(500).json({ ok: false, message: 'Could not load this subject.' });
  }
});

module.exports = router;
