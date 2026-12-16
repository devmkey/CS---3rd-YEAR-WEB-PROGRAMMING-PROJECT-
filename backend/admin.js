// admin.js
// Admin-only routes: departments, students, courses, lecturers,
// assignments, schedules, attendance records and reports.
// Every route is protected by requireMinRole('admin') in server.js.

const express = require('express');
const bcrypt = require('bcryptjs');
const ExcelJS = require('exceljs');
const { pool } = require('./database');
const {
  SECTIONS,
  CLASS_TYPES,
  DAYS,
  clean,
  positiveId,
  isValidTime
} = require('./utils');
const {
  loadCourseSheet,
  buildCourseSheetWorkbook,
  loadReport,
  buildReportWorkbook,
  sendWorkbook
} = require('./reporting');

const router = express.Router();

function fail(res, status, message) {
  return res.status(status).json({ ok: false, message });
}

// ============================================================
// Departments
// ============================================================

// GET /api/admin/departments
router.get('/departments', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT d.id, d.code, d.name,
              (SELECT COUNT(*) FROM students s WHERE s.department = d.code) AS student_count,
              (SELECT COUNT(*) FROM courses c WHERE c.department_id = d.id) AS course_count
       FROM departments d
       ORDER BY d.code`
    );
    return res.json({ ok: true, departments: rows });
  } catch (err) {
    console.error('List departments error:', err);
    return fail(res, 500, 'Could not load departments.');
  }
});

// POST /api/admin/departments
router.post('/departments', async (req, res) => {
  const code = clean(req.body.code).toUpperCase();
  const name = clean(req.body.name);

  if (!code || !name) {
    return fail(res, 400, 'Department code and name are required.');
  }
  if (!/^[A-Z0-9]{2,10}$/.test(code)) {
    return fail(res, 400, 'Department code must be 2-10 letters or numbers.');
  }
  if (name.length > 100) {
    return fail(res, 400, 'Department name must be 100 characters or less.');
  }

  try {
    const [result] = await pool.query(
      'INSERT INTO departments (code, name) VALUES (?, ?)',
      [code, name]
    );
    return res.status(201).json({ ok: true, department: { id: result.insertId, code, name } });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'A department with this code already exists.');
    }
    console.error('Add department error:', err);
    return fail(res, 500, 'Could not add department.');
  }
});

// PUT /api/admin/departments/:id
router.put('/departments/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid department id.');

  const code = clean(req.body.code).toUpperCase();
  const name = clean(req.body.name);

  if (!code || !name) {
    return fail(res, 400, 'Department code and name are required.');
  }
  if (!/^[A-Z0-9]{2,10}$/.test(code)) {
    return fail(res, 400, 'Department code must be 2-10 letters or numbers.');
  }

  try {
    const [existing] = await pool.query('SELECT id FROM departments WHERE id = ?', [id]);
    if (existing.length === 0) return fail(res, 404, 'Department not found.');

    // students.department follows the code through ON UPDATE CASCADE.
    await pool.query('UPDATE departments SET code = ?, name = ? WHERE id = ?', [code, name, id]);
    return res.json({ ok: true, department: { id, code, name } });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'A department with this code already exists.');
    }
    console.error('Update department error:', err);
    return fail(res, 500, 'Could not update department.');
  }
});

// DELETE /api/admin/departments/:id
router.delete('/departments/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid department id.');

  try {
    const [students] = await pool.query(
      'SELECT COUNT(*) AS total FROM students s JOIN departments d ON d.code = s.department WHERE d.id = ?',
      [id]
    );
    if (students[0].total > 0) {
      return fail(res, 409, 'This department still has students. Move them to another department first.');
    }

    const [result] = await pool.query('DELETE FROM departments WHERE id = ?', [id]);
    if (result.affectedRows === 0) return fail(res, 404, 'Department not found.');
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete department error:', err);
    return fail(res, 500, 'Could not delete department.');
  }
});

async function departmentExists(code) {
  const [rows] = await pool.query('SELECT id FROM departments WHERE code = ? LIMIT 1', [code]);
  return rows.length > 0;
}

async function departmentIdExists(id) {
  const [rows] = await pool.query('SELECT id FROM departments WHERE id = ? LIMIT 1', [id]);
  return rows.length > 0;
}

// ============================================================
// Students
// ============================================================

// GET /api/admin/students
router.get('/students', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT s.id, s.student_id, s.full_name, s.section, s.department,
              d.name AS department_name,
              CASE WHEN u.id IS NULL THEN 0 ELSE 1 END AS has_account
       FROM students s
       LEFT JOIN departments d ON d.code = s.department
       LEFT JOIN users u ON u.student_id = s.id
       ORDER BY s.section, s.student_id`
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
  const department = clean(req.body.department).toUpperCase();

  if (!studentId || !fullName || !section || !department) {
    return fail(res, 400, 'Student ID, full name, section and department are required.');
  }
  if (!/^[A-Z0-9\/-]{2,20}$/.test(studentId)) {
    return fail(res, 400, 'Student ID must be 2-20 letters, numbers, slashes or dashes.');
  }
  if (fullName.length > 100) {
    return fail(res, 400, 'Full name must be 100 characters or less.');
  }
  if (!SECTIONS.includes(section)) {
    return fail(res, 400, 'Section must be "Section 1" or "Section 2".');
  }

  try {
    if (!(await departmentExists(department))) {
      return fail(res, 400, 'Department not found.');
    }

    const [result] = await pool.query(
      'INSERT INTO students (student_id, full_name, section, department) VALUES (?, ?, ?, ?)',
      [studentId, fullName, section, department]
    );

    return res.status(201).json({
      ok: true,
      student: { id: result.insertId, student_id: studentId, full_name: fullName, section, department }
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
  if (!id) return fail(res, 400, 'Invalid student id.');

  const fullName = clean(req.body.full_name);
  const section = clean(req.body.section);
  const department = clean(req.body.department).toUpperCase();

  if (!fullName || !section || !department) {
    return fail(res, 400, 'Full name, section and department are required.');
  }
  if (fullName.length > 100) {
    return fail(res, 400, 'Full name must be 100 characters or less.');
  }
  if (!SECTIONS.includes(section)) {
    return fail(res, 400, 'Section must be "Section 1" or "Section 2".');
  }

  try {
    const [existing] = await pool.query('SELECT id FROM students WHERE id = ?', [id]);
    if (existing.length === 0) return fail(res, 404, 'Student not found.');

    if (!(await departmentExists(department))) {
      return fail(res, 400, 'Department not found.');
    }

    await pool.query(
      'UPDATE students SET full_name = ?, section = ?, department = ? WHERE id = ?',
      [fullName, section, department, id]
    );

    return res.json({ ok: true, student: { id, full_name: fullName, section, department } });
  } catch (err) {
    console.error('Update student error:', err);
    return fail(res, 500, 'Could not update student.');
  }
});

// DELETE /api/admin/students/:id
router.delete('/students/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid student id.');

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
// Courses (subjects)
// ============================================================

// GET /api/admin/courses
router.get('/courses', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.course_code, c.course_name, c.department_id,
              d.code AS department_code, d.name AS department_name
       FROM courses c
       LEFT JOIN departments d ON d.id = c.department_id
       ORDER BY c.course_code`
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
  const departmentId = positiveId(req.body.department_id);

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
    if (departmentId && !(await departmentIdExists(departmentId))) {
      return fail(res, 400, 'Department not found.');
    }

    const [result] = await pool.query(
      'INSERT INTO courses (course_code, course_name, department_id) VALUES (?, ?, ?)',
      [courseCode, courseName, departmentId]
    );

    return res.status(201).json({
      ok: true,
      course: { id: result.insertId, course_code: courseCode, course_name: courseName, department_id: departmentId }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'A course with this code already exists.');
    }
    console.error('Add course error:', err);
    return fail(res, 500, 'Could not add course.');
  }
});

// PUT /api/admin/courses/:id
router.put('/courses/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid course id.');

  const courseCode = clean(req.body.course_code).toUpperCase();
  const courseName = clean(req.body.course_name);
  const departmentId = positiveId(req.body.department_id);

  if (!courseCode || !courseName) {
    return fail(res, 400, 'Course code and course name are required.');
  }
  if (!/^[A-Z0-9-]{2,20}$/.test(courseCode)) {
    return fail(res, 400, 'Course code must be 2-20 letters, numbers or dashes.');
  }

  try {
    const [existing] = await pool.query('SELECT id FROM courses WHERE id = ?', [id]);
    if (existing.length === 0) return fail(res, 404, 'Course not found.');

    if (departmentId && !(await departmentIdExists(departmentId))) {
      return fail(res, 400, 'Department not found.');
    }

    await pool.query(
      'UPDATE courses SET course_code = ?, course_name = ?, department_id = ? WHERE id = ?',
      [courseCode, courseName, departmentId, id]
    );
    return res.json({ ok: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'A course with this code already exists.');
    }
    console.error('Update course error:', err);
    return fail(res, 500, 'Could not update course.');
  }
});

// DELETE /api/admin/courses/:id
router.delete('/courses/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid course id.');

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
// Lecturers (teachers)
// ============================================================

// GET /api/admin/lecturers
router.get('/lecturers', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.department,
              d.name AS department_name,
              COALESCE(GROUP_CONCAT(CONCAT(c.course_code, ' - ', c.course_name)
                                    ORDER BY c.course_code SEPARATOR ', '), '') AS courses
       FROM users u
       LEFT JOIN departments d ON d.code = u.department
       LEFT JOIN lecturer_courses lc ON lc.lecturer_id = u.id
       LEFT JOIN courses c ON c.id = lc.course_id
       WHERE u.role = 'lecturer'
       GROUP BY u.id, u.username, u.full_name, u.department, d.name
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
  const department = clean(req.body.department).toUpperCase();
  const password = String(req.body.password || '');

  if (!username || !fullName || !password || !department) {
    return fail(res, 400, 'Username, full name, department and password are required.');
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
    if (!(await departmentExists(department))) {
      return fail(res, 400, 'Choose a valid department.');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const [result] = await pool.query(
      `INSERT INTO users (username, password_hash, full_name, role, department)
       VALUES (?, ?, ?, 'lecturer', ?)`,
      [username, passwordHash, fullName, department]
    );

    return res.status(201).json({
      ok: true,
      lecturer: { id: result.insertId, username, full_name: fullName, department }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'This username is already taken.');
    }
    console.error('Add lecturer error:', err);
    return fail(res, 500, 'Could not add lecturer.');
  }
});

// PUT /api/admin/lecturers/:id
router.put('/lecturers/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid lecturer id.');

  const username = clean(req.body.username);
  const fullName = clean(req.body.full_name);
  const department = clean(req.body.department).toUpperCase();
  const password = String(req.body.password || '');

  if (!username || !fullName || !department) {
    return fail(res, 400, 'Username, full name and department are required.');
  }
  if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username)) {
    return fail(res, 400, 'Username must be 3-50 letters, numbers, dots, dashes or underscores.');
  }
  if (fullName.length > 100) {
    return fail(res, 400, 'Full name must be 100 characters or less.');
  }
  if (password && (password.length < 6 || password.length > 100)) {
    return fail(res, 400, 'Password must be between 6 and 100 characters.');
  }

  try {
    const [existing] = await pool.query(
      "SELECT id FROM users WHERE id = ? AND role = 'lecturer'",
      [id]
    );
    if (existing.length === 0) return fail(res, 404, 'Lecturer not found.');
    if (!(await departmentExists(department))) {
      return fail(res, 400, 'Choose a valid department.');
    }

    if (password) {
      const passwordHash = await bcrypt.hash(password, 10);
      await pool.query(
        'UPDATE users SET username = ?, full_name = ?, department = ?, password_hash = ? WHERE id = ?',
        [username, fullName, department, passwordHash, id]
      );
    } else {
      await pool.query(
        'UPDATE users SET username = ?, full_name = ?, department = ? WHERE id = ?',
        [username, fullName, department, id]
      );
    }

    return res.json({ ok: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'This username is already taken.');
    }
    console.error('Update lecturer error:', err);
    return fail(res, 500, 'Could not update lecturer.');
  }
});

// DELETE /api/admin/lecturers/:id
router.delete('/lecturers/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid lecturer id.');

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
  if (!id) return fail(res, 400, 'Invalid assignment id.');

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
// Schedules
// ============================================================

// GET /api/admin/schedules
router.get('/schedules', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT sc.id, sc.day_of_week, sc.start_time, sc.end_time, sc.room,
              sc.section, sc.class_type,
              c.id AS course_id, c.course_code, c.course_name,
              u.id AS lecturer_id, u.full_name AS lecturer_name
       FROM schedules sc
       JOIN courses c ON c.id = sc.course_id
       JOIN users u ON u.id = sc.lecturer_id
       ORDER BY FIELD(sc.day_of_week, 'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'),
                sc.start_time, u.full_name`
    );
    return res.json({ ok: true, schedules: rows });
  } catch (err) {
    console.error('List schedules error:', err);
    return fail(res, 500, 'Could not load schedules.');
  }
});

async function readScheduleBody(req, res) {
  const lecturerId = positiveId(req.body.lecturer_id);
  const courseId = positiveId(req.body.course_id);
  const section = clean(req.body.section);
  const classType = clean(req.body.class_type);
  const day = clean(req.body.day_of_week);
  const start = clean(req.body.start_time);
  const end = clean(req.body.end_time);
  const room = clean(req.body.room).slice(0, 50);

  if (!lecturerId || !courseId) {
    fail(res, 400, 'Choose a lecturer and a course.');
    return null;
  }
  if (!SECTIONS.includes(section) || !CLASS_TYPES.includes(classType)) {
    fail(res, 400, 'Choose a section and class type.');
    return null;
  }
  if (!DAYS.includes(day) || !isValidTime(start) || !isValidTime(end)) {
    fail(res, 400, 'Choose a valid day and start/end time.');
    return null;
  }
  if (start >= end) {
    fail(res, 400, 'The end time must be after the start time.');
    return null;
  }

  const [lecturers] = await pool.query(
    "SELECT id FROM users WHERE id = ? AND role = 'lecturer'",
    [lecturerId]
  );
  if (lecturers.length === 0) {
    fail(res, 400, 'Lecturer not found.');
    return null;
  }

  const [assigned] = await pool.query(
    'SELECT id FROM lecturer_courses WHERE lecturer_id = ? AND course_id = ? LIMIT 1',
    [lecturerId, courseId]
  );
  if (assigned.length === 0) {
    fail(res, 400, 'Assign this course to the lecturer first.');
    return null;
  }

  return { lecturerId, courseId, section, classType, day, start, end, room };
}

// POST /api/admin/schedules
router.post('/schedules', async (req, res) => {
  let data;
  try {
    data = await readScheduleBody(req, res);
  } catch (err) {
    console.error('Prepare schedule error:', err);
    return fail(res, 500, 'Could not add the schedule.');
  }
  if (!data) return;

  try {
    const [clash] = await pool.query(
      `SELECT id FROM schedules
       WHERE lecturer_id = ? AND day_of_week = ? AND start_time < ? AND end_time > ?
       LIMIT 1`,
      [data.lecturerId, data.day, data.end, data.start]
    );
    if (clash.length > 0) {
      return fail(res, 409, 'This lecturer already has a class in that time slot.');
    }

    const [result] = await pool.query(
      `INSERT INTO schedules
         (lecturer_id, course_id, section, class_type, day_of_week, start_time, end_time, room)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.lecturerId, data.courseId, data.section, data.classType, data.day, data.start, data.end, data.room || null]
    );

    return res.status(201).json({ ok: true, schedule: { id: result.insertId } });
  } catch (err) {
    console.error('Add schedule error:', err);
    return fail(res, 500, 'Could not add the schedule.');
  }
});

// DELETE /api/admin/schedules/:id
router.delete('/schedules/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid schedule id.');

  try {
    const [result] = await pool.query('DELETE FROM schedules WHERE id = ?', [id]);
    if (result.affectedRows === 0) return fail(res, 404, 'Schedule not found.');
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete schedule error:', err);
    return fail(res, 500, 'Could not delete the schedule.');
  }
});

// POST /api/admin/schedules/generate
// Creates a weekly timetable for every lecturer-course assignment that
// does not have one yet (one lecture and one lab per section).
router.post('/schedules/generate', async (req, res) => {
  const slots = [
    { day: 'Monday', start: '08:00', end: '10:00' },
    { day: 'Monday', start: '10:00', end: '12:00' },
    { day: 'Tuesday', start: '08:00', end: '10:00' },
    { day: 'Tuesday', start: '14:00', end: '16:00' },
    { day: 'Wednesday', start: '08:00', end: '10:00' },
    { day: 'Wednesday', start: '10:00', end: '12:00' },
    { day: 'Thursday', start: '08:00', end: '10:00' },
    { day: 'Thursday', start: '14:00', end: '16:00' },
    { day: 'Friday', start: '08:00', end: '10:00' },
    { day: 'Friday', start: '10:00', end: '12:00' },
    { day: 'Saturday', start: '08:00', end: '10:00' }
  ];

  try {
    const [assignments] = await pool.query(
      'SELECT lecturer_id, course_id FROM lecturer_courses ORDER BY lecturer_id, course_id'
    );

    let created = 0;
    let skipped = 0;

    for (let index = 0; index < assignments.length; index += 1) {
      const assignment = assignments[index];

      for (const section of SECTIONS) {
        for (const classType of CLASS_TYPES) {
          const [existing] = await pool.query(
            `SELECT id FROM schedules
             WHERE lecturer_id = ? AND course_id = ? AND section = ? AND class_type = ?
             LIMIT 1`,
            [assignment.lecturer_id, assignment.course_id, section, classType]
          );
          if (existing.length > 0) {
            skipped += 1;
            continue;
          }

          // Find a slot that does not clash with this teacher's timetable.
          let slot = null;
          for (let offset = 0; offset < slots.length; offset += 1) {
            const candidate = slots[(index * 2 + offset) % slots.length];
            const [clash] = await pool.query(
              `SELECT id FROM schedules
               WHERE lecturer_id = ? AND day_of_week = ?
                 AND start_time < ? AND end_time > ?
               LIMIT 1`,
              [assignment.lecturer_id, candidate.day, candidate.end, candidate.start]
            );
            if (clash.length === 0) {
              slot = candidate;
              break;
            }
          }

          if (!slot) {
            skipped += 1;
            continue;
          }

          await pool.query(
            `INSERT INTO schedules
               (lecturer_id, course_id, section, class_type, day_of_week, start_time, end_time, room)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'TBA')`,
            [assignment.lecturer_id, assignment.course_id, section, classType, slot.day, slot.start, slot.end]
          );
          created += 1;
        }
      }
    }

    return res.json({ ok: true, created, skipped });
  } catch (err) {
    console.error('Generate schedules error:', err);
    return fail(res, 500, 'Could not generate schedules.');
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
      `SELECT a.course_id, a.lecturer_id, a.section,
              DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.class_type,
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

// GET /api/admin/attendance/export?course_id=&section=&class_type=&date=&lecturer_id=
// Downloads one saved class session as an Excel (.xlsx) file.
router.get('/attendance/export', async (req, res) => {
  const courseId = positiveId(req.query.course_id);
  const lecturerId = positiveId(req.query.lecturer_id);
  const section = String(req.query.section || '').trim();
  const classType = String(req.query.class_type || '').trim();
  const date = String(req.query.date || '').trim();

  if (
    !courseId || !lecturerId ||
    !SECTIONS.includes(section) ||
    !CLASS_TYPES.includes(classType) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return fail(res, 400, 'Invalid export parameters.');
  }

  try {
    const [rows] = await pool.query(
      `SELECT s.student_id, s.full_name, s.department, a.status
       FROM attendance a
       JOIN students s ON s.id = a.student_id
       WHERE a.course_id = ? AND a.section = ? AND a.class_type = ?
         AND a.date = ? AND a.lecturer_id = ?
       ORDER BY s.student_id`,
      [courseId, section, classType, date, lecturerId]
    );

    if (rows.length === 0) {
      return fail(res, 404, 'No saved attendance found for this class.');
    }

    const [courseRows] = await pool.query(
      'SELECT course_code, course_name FROM courses WHERE id = ?',
      [courseId]
    );
    const course = courseRows[0];

    const [lecturerRows] = await pool.query(
      'SELECT full_name FROM users WHERE id = ?',
      [lecturerId]
    );
    const lecturerName = lecturerRows.length ? lecturerRows[0].full_name : '';

    const present = rows.filter((row) => row.status === 'Present').length;
    const absent = rows.length - present;

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Attendance');

    sheet.columns = [
      { key: 'no', width: 8 },
      { key: 'studentId', width: 20 },
      { key: 'name', width: 32 },
      { key: 'department', width: 14 },
      { key: 'status', width: 12 }
    ];

    sheet.addRow(['Attendance Record']);
    sheet.addRow(['Course', `${course.course_code} - ${course.course_name}`]);
    sheet.addRow(['Section', section]);
    sheet.addRow(['Class type', classType]);
    sheet.addRow(['Date', date]);
    sheet.addRow(['Lecturer', lecturerName]);
    sheet.addRow(['Present', present, 'Absent', absent, 'Total', rows.length]);
    sheet.addRow([]);

    const headerRow = sheet.addRow(['#', 'Student ID', 'Full Name', 'Department', 'Status']);
    headerRow.font = { bold: true };

    rows.forEach((row, index) => {
      sheet.addRow([index + 1, row.student_id, row.full_name, row.department, row.status]);
    });

    sheet.getRow(1).font = { bold: true, size: 14 };

    const safeCode = course.course_code.replace(/[^A-Za-z0-9_-]/g, '_');
    const filename = `attendance_${safeCode}_${date}_${classType}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    return res.end();
  } catch (err) {
    console.error('Export attendance error:', err);
    if (!res.headersSent) {
      return fail(res, 500, 'Could not export attendance.');
    }
    return res.end();
  }
});

// GET /api/admin/attendance/export/sheet?course_id=&section=&lecturer_id=
// Downloads the whole course as one attendance sheet.
router.get('/attendance/export/sheet', async (req, res) => {
  const courseId = positiveId(req.query.course_id);
  const lecturerId = positiveId(req.query.lecturer_id);
  const section = String(req.query.section || '').trim();

  if (!courseId || !SECTIONS.includes(section)) {
    return fail(res, 400, 'Choose a course and a section.');
  }

  try {
    const sheetData = await loadCourseSheet(pool, { courseId, section, lecturerId });
    if (!sheetData) return fail(res, 404, 'Course not found.');
    if (sheetData.sessions.length === 0) {
      return fail(res, 404, 'No attendance found for this course and section.');
    }

    const workbook = buildCourseSheetWorkbook(sheetData);
    const filename = `attendance_sheet_${sheetData.course.course_code}_${section}.xlsx`;
    return await sendWorkbook(res, workbook, filename);
  } catch (err) {
    console.error('Export course sheet error:', err);
    if (!res.headersSent) return fail(res, 500, 'Could not export the attendance sheet.');
    return res.end();
  }
});

// ============================================================
// Customized reports
// ============================================================

// GET /api/admin/reports?course_id=&section=&department=&status=&class_type=&date_from=&date_to=&student_id=&lecturer_id=
router.get('/reports', async (req, res) => {
  try {
    const report = await loadReport(pool, req.query);
    return res.json({
      ok: true,
      labels: report.labels,
      summary: report.summary,
      details: report.details,
      totals: report.totals
    });
  } catch (err) {
    console.error('Admin report error:', err);
    return fail(res, 500, 'Could not build the report.');
  }
});

// GET /api/admin/reports/export  (same filters)
router.get('/reports/export', async (req, res) => {
  try {
    const report = await loadReport(pool, req.query);
    if (report.details.length === 0) {
      return fail(res, 404, 'No attendance matches these filters.');
    }

    const workbook = buildReportWorkbook(report, { scopeLabel: 'Administrator' });
    const filename = `attendance_report_${report.filters.dateFrom || 'all'}_${report.filters.dateTo || 'today'}.xlsx`;
    return await sendWorkbook(res, workbook, filename);
  } catch (err) {
    console.error('Export admin report error:', err);
    if (!res.headersSent) return fail(res, 500, 'Could not export the report.');
    return res.end();
  }
});

module.exports = router;
