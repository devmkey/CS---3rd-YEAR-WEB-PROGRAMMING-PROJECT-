// admin.js
// Admin-only routes for managing students, courses, lecturers and
// lecturer-course assignments. Every route is protected by requireRole('admin')
// in server.js, so req.session.user is always an admin here.

const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('./database');

const router = express.Router();

const SECTIONS = ['Section 1', 'Section 2'];

function clean(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function positiveId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function fail(res, status, message) {
  return res.status(status).json({ ok: false, message });
}

// ============================================================
// Students
// ============================================================

// GET /api/admin/students
router.get('/students', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, student_id, full_name, section
       FROM students
       ORDER BY section, student_id`
    );
    return res.json({ ok: true, students: rows });
  } catch (err) {
    console.error('List students error:', err);
    return fail(res, 500, 'Could not load students.');
  }
});

// POST /api/admin/students
router.post('/students', async (req, res) => {
  const studentId = clean(req.body.student_id).toUpperCase();
  const fullName = clean(req.body.full_name);
  const section = clean(req.body.section);

  if (!studentId || !fullName || !section) {
    return fail(res, 400, 'Student ID, full name and section are required.');
  }
  if (!/^[A-Z0-9-]{2,20}$/.test(studentId)) {
    return fail(res, 400, 'Student ID must be 2-20 letters, numbers or dashes.');
  }
  if (fullName.length > 100) {
    return fail(res, 400, 'Full name must be 100 characters or less.');
  }
  if (!SECTIONS.includes(section)) {
    return fail(res, 400, 'Section must be "Section 1" or "Section 2".');
  }

  try {
    const [result] = await pool.query(
      'INSERT INTO students (student_id, full_name, section) VALUES (?, ?, ?)',
      [studentId, fullName, section]
    );

    return res.status(201).json({
      ok: true,
      student: { id: result.insertId, student_id: studentId, full_name: fullName, section }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'A student with this ID already exists.');
    }
    console.error('Add student error:', err);
    return fail(res, 500, 'Could not add student.');
  }
});

// PUT /api/admin/students/:id
router.put('/students/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    return fail(res, 400, 'Invalid student id.');
  }

  const fullName = clean(req.body.full_name);
  const section = clean(req.body.section);

  if (!fullName || !section) {
    return fail(res, 400, 'Full name and section are required.');
  }
  if (fullName.length > 100) {
    return fail(res, 400, 'Full name must be 100 characters or less.');
  }
  if (!SECTIONS.includes(section)) {
    return fail(res, 400, 'Section must be "Section 1" or "Section 2".');
  }

  try {
    const [existing] = await pool.query('SELECT id FROM students WHERE id = ?', [id]);
    if (existing.length === 0) {
      return fail(res, 404, 'Student not found.');
    }

    await pool.query(
      'UPDATE students SET full_name = ?, section = ? WHERE id = ?',
      [fullName, section, id]
    );

    return res.json({ ok: true, student: { id, full_name: fullName, section } });
  } catch (err) {
    console.error('Update student error:', err);
    return fail(res, 500, 'Could not update student.');
  }
});

// DELETE /api/admin/students/:id
router.delete('/students/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    return fail(res, 400, 'Invalid student id.');
  }

  try {
    const [result] = await pool.query('DELETE FROM students WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return fail(res, 404, 'Student not found.');
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete student error:', err);
    return fail(res, 500, 'Could not delete student.');
  }
});

// ============================================================
// Courses
// ============================================================

// GET /api/admin/courses
router.get('/courses', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, course_code, course_name FROM courses ORDER BY course_code'
    );
    return res.json({ ok: true, courses: rows });
  } catch (err) {
    console.error('List courses error:', err);
    return fail(res, 500, 'Could not load courses.');
  }
});

// POST /api/admin/courses
router.post('/courses', async (req, res) => {
  const courseCode = clean(req.body.course_code).toUpperCase();
  const courseName = clean(req.body.course_name);

  if (!courseCode || !courseName) {
    return fail(res, 400, 'Course code and course name are required.');
  }
  if (!/^[A-Z0-9-]{2,20}$/.test(courseCode)) {
    return fail(res, 400, 'Course code must be 2-20 letters, numbers or dashes.');
  }
  if (courseName.length > 100) {
    return fail(res, 400, 'Course name must be 100 characters or less.');
  }

  try {
    const [result] = await pool.query(
      'INSERT INTO courses (course_code, course_name) VALUES (?, ?)',
      [courseCode, courseName]
    );

    return res.status(201).json({
      ok: true,
      course: { id: result.insertId, course_code: courseCode, course_name: courseName }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'A course with this code already exists.');
    }
    console.error('Add course error:', err);
    return fail(res, 500, 'Could not add course.');
  }
});

// DELETE /api/admin/courses/:id
router.delete('/courses/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    return fail(res, 400, 'Invalid course id.');
  }

  try {
    const [result] = await pool.query('DELETE FROM courses WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return fail(res, 404, 'Course not found.');
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete course error:', err);
    return fail(res, 500, 'Could not delete course.');
  }
});

// ============================================================
// Lecturers
// ============================================================

// GET /api/admin/lecturers
router.get('/lecturers', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.full_name,
              COALESCE(GROUP_CONCAT(CONCAT(c.course_code, ' - ', c.course_name)
                                    ORDER BY c.course_code SEPARATOR ', '), '') AS courses
       FROM users u
       LEFT JOIN lecturer_courses lc ON lc.lecturer_id = u.id
       LEFT JOIN courses c ON c.id = lc.course_id
       WHERE u.role = 'lecturer'
       GROUP BY u.id, u.username, u.full_name
       ORDER BY u.full_name`
    );
    return res.json({ ok: true, lecturers: rows });
  } catch (err) {
    console.error('List lecturers error:', err);
    return fail(res, 500, 'Could not load lecturers.');
  }
});

// POST /api/admin/lecturers
router.post('/lecturers', async (req, res) => {
  const username = clean(req.body.username);
  const fullName = clean(req.body.full_name);
  const password = String(req.body.password || '');

  if (!username || !fullName || !password) {
    return fail(res, 400, 'Username, full name and password are required.');
  }
  if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username)) {
    return fail(res, 400, 'Username must be 3-50 letters, numbers, dots, dashes or underscores.');
  }
  if (fullName.length > 100) {
    return fail(res, 400, 'Full name must be 100 characters or less.');
  }
  if (password.length < 6 || password.length > 100) {
    return fail(res, 400, 'Password must be between 6 and 100 characters.');
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);

    const [result] = await pool.query(
      `INSERT INTO users (username, password_hash, full_name, role)
       VALUES (?, ?, ?, 'lecturer')`,
      [username, passwordHash, fullName]
    );

    return res.status(201).json({
      ok: true,
      lecturer: { id: result.insertId, username, full_name: fullName }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'This username is already taken.');
    }
    console.error('Add lecturer error:', err);
    return fail(res, 500, 'Could not add lecturer.');
  }
});

// DELETE /api/admin/lecturers/:id
router.delete('/lecturers/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    return fail(res, 400, 'Invalid lecturer id.');
  }

  try {
    const [result] = await pool.query(
      "DELETE FROM users WHERE id = ? AND role = 'lecturer'",
      [id]
    );
    if (result.affectedRows === 0) {
      return fail(res, 404, 'Lecturer not found.');
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete lecturer error:', err);
    return fail(res, 500, 'Could not delete lecturer.');
  }
});

// ============================================================
// Lecturer-course assignments
// ============================================================

// GET /api/admin/assignments
router.get('/assignments', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT lc.id, u.full_name AS lecturer_name, c.course_code, c.course_name
       FROM lecturer_courses lc
       JOIN users u ON u.id = lc.lecturer_id
       JOIN courses c ON c.id = lc.course_id
       ORDER BY u.full_name, c.course_code`
    );
    return res.json({ ok: true, assignments: rows });
  } catch (err) {
    console.error('List assignments error:', err);
    return fail(res, 500, 'Could not load assignments.');
  }
});

// POST /api/admin/assignments
router.post('/assignments', async (req, res) => {
  const lecturerId = positiveId(req.body.lecturer_id);
  const courseId = positiveId(req.body.course_id);

  if (!lecturerId || !courseId) {
    return fail(res, 400, 'Lecturer and course are required.');
  }

  try {
    const [lecturers] = await pool.query(
      "SELECT id FROM users WHERE id = ? AND role = 'lecturer'",
      [lecturerId]
    );
    if (lecturers.length === 0) {
      return fail(res, 400, 'Lecturer not found.');
    }

    const [courses] = await pool.query('SELECT id FROM courses WHERE id = ?', [courseId]);
    if (courses.length === 0) {
      return fail(res, 400, 'Course not found.');
    }

    const [result] = await pool.query(
      'INSERT INTO lecturer_courses (lecturer_id, course_id) VALUES (?, ?)',
      [lecturerId, courseId]
    );

    return res.status(201).json({ ok: true, assignment: { id: result.insertId } });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'This course is already assigned to this lecturer.');
    }
    console.error('Assign course error:', err);
    return fail(res, 500, 'Could not assign course.');
  }
});

// DELETE /api/admin/assignments/:id
router.delete('/assignments/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) {
    return fail(res, 400, 'Invalid assignment id.');
  }

  try {
    const [result] = await pool.query('DELETE FROM lecturer_courses WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return fail(res, 404, 'Assignment not found.');
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Remove assignment error:', err);
    return fail(res, 500, 'Could not remove assignment.');
  }
});

// ============================================================
// Attendance records (read-only)
// ============================================================

// GET /api/admin/attendance
// One row per saved class session, with present/absent counts.
router.get('/attendance', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.section, DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.class_type,
              c.course_code, c.course_name,
              u.full_name AS lecturer_name,
              COUNT(CASE WHEN a.status = 'Present' THEN 1 END) AS present_count,
              COUNT(CASE WHEN a.status = 'Absent' THEN 1 END) AS absent_count,
              COUNT(*) AS total_students
       FROM attendance a
       JOIN courses c ON c.id = a.course_id
       JOIN users u ON u.id = a.lecturer_id
       GROUP BY a.course_id, a.section, a.date, a.class_type, a.lecturer_id,
                c.course_code, c.course_name, u.full_name
       ORDER BY a.date DESC, c.course_code, a.class_type, a.section`
    );

    return res.json({ ok: true, records: rows });
  } catch (err) {
    console.error('List attendance records error:', err);
    return fail(res, 500, 'Could not load attendance records.');
  }
});

module.exports = router;
