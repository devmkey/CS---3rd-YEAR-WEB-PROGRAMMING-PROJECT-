// attendance.js
// Lecturer (teacher) routes. Every route is protected by
// requireMinRole('lecturer') in server.js, so req.session.user is always
// a logged-in teacher (or an admin) here.
//
// Teachers can only touch their own courses, schedules and attendance.

const express = require('express');
const { pool } = require('./database');
const {
  SECTIONS,
  CLASS_TYPES,
  STATUSES,
  DAYS,
  positiveId,
  isValidDate,
  isValidTime,
  todayISO
} = require('./utils');
const {
  loadSession,
  buildSessionWorkbook,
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
// Courses and students
// ============================================================

// GET /api/lecturer/courses
// Only the courses assigned to the logged-in teacher.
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
    return fail(res, 500, 'Could not load your courses.');
  }
});

// GET /api/lecturer/students?section=Section%201
// The students of one section, used by the attendance page.
router.get('/students', async (req, res) => {
  const section = String(req.query.section || '').trim();

  if (!SECTIONS.includes(section)) {
    return fail(res, 400, 'Section must be "Section 1" or "Section 2".');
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
    return fail(res, 500, 'Could not load students.');
  }
});

// ============================================================
// Schedules
// ============================================================

// GET /api/lecturer/schedules
router.get('/schedules', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT sc.id, sc.day_of_week, sc.start_time, sc.end_time, sc.room,
              sc.section, sc.class_type,
              c.id AS course_id, c.course_code, c.course_name
       FROM schedules sc
       JOIN courses c ON c.id = sc.course_id
       WHERE sc.lecturer_id = ?
       ORDER BY FIELD(sc.day_of_week, 'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'),
                sc.start_time`,
      [req.session.user.id]
    );

    return res.json({ ok: true, schedules: rows });
  } catch (err) {
    console.error('List lecturer schedules error:', err);
    return fail(res, 500, 'Could not load your schedule.');
  }
});

// POST /api/lecturer/schedules
router.post('/schedules', async (req, res) => {
  const lecturerId = req.session.user.id;
  const courseId = positiveId(req.body.course_id);
  const section = String(req.body.section || '').trim();
  const classType = String(req.body.class_type || '').trim();
  const day = String(req.body.day_of_week || '').trim();
  const start = String(req.body.start_time || '').trim();
  const end = String(req.body.end_time || '').trim();
  const room = String(req.body.room || '').trim().slice(0, 50);

  if (!courseId || !SECTIONS.includes(section) || !CLASS_TYPES.includes(classType)) {
    return fail(res, 400, 'Choose a course, section and class type.');
  }
  if (!DAYS.includes(day) || !isValidTime(start) || !isValidTime(end)) {
    return fail(res, 400, 'Choose a valid day and start/end time.');
  }
  if (start >= end) {
    return fail(res, 400, 'The end time must be after the start time.');
  }

  try {
    const [assigned] = await pool.query(
      'SELECT id FROM lecturer_courses WHERE lecturer_id = ? AND course_id = ? LIMIT 1',
      [lecturerId, courseId]
    );
    if (assigned.length === 0) {
      return fail(res, 403, 'You are not assigned to this course.');
    }

    const [clash] = await pool.query(
      `SELECT id FROM schedules
       WHERE lecturer_id = ? AND day_of_week = ? AND start_time < ? AND end_time > ?
       LIMIT 1`,
      [lecturerId, day, end, start]
    );
    if (clash.length > 0) {
      return fail(res, 409, 'You already have a class in that time slot.');
    }

    const [result] = await pool.query(
      `INSERT INTO schedules
         (lecturer_id, course_id, section, class_type, day_of_week, start_time, end_time, room)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [lecturerId, courseId, section, classType, day, start, end, room || null]
    );

    return res.status(201).json({ ok: true, schedule: { id: result.insertId } });
  } catch (err) {
    console.error('Add lecturer schedule error:', err);
    return fail(res, 500, 'Could not add the schedule.');
  }
});

// DELETE /api/lecturer/schedules/:id
router.delete('/schedules/:id', async (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return fail(res, 400, 'Invalid schedule id.');

  try {
    const [result] = await pool.query(
      'DELETE FROM schedules WHERE id = ? AND lecturer_id = ?',
      [id, req.session.user.id]
    );
    if (result.affectedRows === 0) {
      return fail(res, 404, 'Schedule not found.');
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete lecturer schedule error:', err);
    return fail(res, 500, 'Could not delete the schedule.');
  }
});

// ============================================================
// Attendance
// ============================================================

// Validates an attendance POST/PUT body and returns it ready to save.
async function readAttendanceBody(req, res) {
  const lecturerId = req.session.user.id;
  const courseId = positiveId(req.body.course_id);
  const section = String(req.body.section || '').trim();
  const classType = String(req.body.class_type || '').trim();
  const date = String(req.body.date || '').trim();
  const entries = req.body.entries;

  if (
    !courseId ||
    !SECTIONS.includes(section) ||
    !CLASS_TYPES.includes(classType) ||
    !isValidDate(date)
  ) {
    fail(res, 400, 'Invalid class selection.');
    return null;
  }
  if (date > todayISO()) {
    fail(res, 400, 'Attendance cannot be recorded for a future date.');
    return null;
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    fail(res, 400, 'No students to save.');
    return null;
  }

  // Validate every entry and reject duplicate students.
  const statuses = new Map();
  for (const entry of entries) {
    const studentId = positiveId(entry && entry.student_id);
    const status = String((entry && entry.status) || '').trim();

    if (!studentId || !STATUSES.includes(status)) {
      fail(res, 400, 'Invalid student entry.');
      return null;
    }
    if (statuses.has(studentId)) {
      fail(res, 400, 'A student appears twice in the list.');
      return null;
    }
    statuses.set(studentId, status);
  }

  // The course must be assigned to the logged-in teacher.
  const [assigned] = await pool.query(
    'SELECT id FROM lecturer_courses WHERE lecturer_id = ? AND course_id = ? LIMIT 1',
    [lecturerId, courseId]
  );
  if (assigned.length === 0) {
    fail(res, 403, 'You are not assigned to this course.');
    return null;
  }

  // The submitted list must match the students of this section exactly.
  const [sectionStudents] = await pool.query(
    'SELECT id FROM students WHERE section = ?',
    [section]
  );
  const sectionIds = new Set(sectionStudents.map((student) => student.id));
  const submittedIds = new Set(statuses.keys());
  const sameList =
    sectionIds.size === submittedIds.size &&
    Array.from(sectionIds).every((id) => submittedIds.has(id));

  if (!sameList) {
    fail(res, 400, 'The student list changed. Reload the page and try again.');
    return null;
  }

  return { lecturerId, courseId, section, classType, date, statuses };
}

// POST /api/lecturer/attendance
// Saves one Present/Absent status for every student of the section.
router.post('/attendance', async (req, res) => {
  let data;
  let connection;
  try {
    data = await readAttendanceBody(req, res);
    if (!data) return;
    connection = await pool.getConnection();
  } catch (err) {
    console.error('Prepare attendance save error:', err);
    return fail(res, 500, 'Could not save attendance.');
  }

  const { lecturerId, courseId, section, classType, date, statuses } = data;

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
    return res.status(201).json({ ok: true, saved: statuses.size });
  } catch (err) {
    await connection.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return fail(res, 409, 'Attendance for this class has already been saved. Open it from your records to edit it.');
    }
    console.error('Save attendance error:', err);
    return fail(res, 500, 'Could not save attendance.');
  } finally {
    connection.release();
  }
});

// GET /api/lecturer/attendance/session?course_id=&section=&class_type=&date=
// Loads an already saved session so the teacher can edit it.
router.get('/attendance/session', async (req, res) => {
  const lecturerId = req.session.user.id;
  const courseId = positiveId(req.query.course_id);
  const section = String(req.query.section || '').trim();
  const classType = String(req.query.class_type || '').trim();
  const date = String(req.query.date || '').trim();

  if (!courseId || !SECTIONS.includes(section) || !CLASS_TYPES.includes(classType) || !isValidDate(date)) {
    return fail(res, 400, 'Invalid class selection.');
  }

  try {
    const [rows] = await pool.query(
      `SELECT student_id, status
       FROM attendance
       WHERE course_id = ? AND section = ? AND class_type = ? AND date = ?
         AND lecturer_id = ?
       ORDER BY student_id`,
      [courseId, section, classType, date, lecturerId]
    );

    return res.json({
      ok: true,
      exists: rows.length > 0,
      entries: rows
    });
  } catch (err) {
    console.error('Load attendance session error:', err);
    return fail(res, 500, 'Could not load the saved attendance.');
  }
});

// PUT /api/lecturer/attendance
// Updates the Present/Absent status of an existing session.
router.put('/attendance', async (req, res) => {
  let data;
  let connection;
  try {
    data = await readAttendanceBody(req, res);
    if (!data) return;
    connection = await pool.getConnection();
  } catch (err) {
    console.error('Prepare attendance update error:', err);
    return fail(res, 500, 'Could not update attendance.');
  }

  const { lecturerId, courseId, classType, date, statuses } = data;

  try {
    await connection.beginTransaction();

    for (const [studentId, status] of statuses) {
      const [result] = await connection.query(
        `UPDATE attendance
         SET status = ?
         WHERE student_id = ? AND course_id = ? AND date = ? AND class_type = ?
           AND lecturer_id = ?`,
        [status, studentId, courseId, date, classType, lecturerId]
      );
      if (result.affectedRows === 0) {
        await connection.rollback();
        return fail(res, 404, 'This attendance has not been saved yet.');
      }
    }

    await connection.commit();
    return res.json({ ok: true, updated: statuses.size });
  } catch (err) {
    await connection.rollback();
    console.error('Update attendance error:', err);
    return fail(res, 500, 'Could not update attendance.');
  } finally {
    connection.release();
  }
});

// GET /api/lecturer/attendance
// The saved class sessions of the logged-in teacher.
router.get('/attendance', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.course_id, a.section, DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.class_type,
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
    return fail(res, 500, 'Could not load attendance records.');
  }
});

// ============================================================
// Excel exports
// ============================================================

// GET /api/lecturer/attendance/export/session?course_id=&section=&class_type=&date=
router.get('/attendance/export/session', async (req, res) => {
  const lecturerId = req.session.user.id;
  const courseId = positiveId(req.query.course_id);
  const section = String(req.query.section || '').trim();
  const classType = String(req.query.class_type || '').trim();
  const date = String(req.query.date || '').trim();

  if (!courseId || !SECTIONS.includes(section) || !CLASS_TYPES.includes(classType) || !isValidDate(date)) {
    return fail(res, 400, 'Invalid export parameters.');
  }

  try {
    const session = await loadSession(pool, { courseId, section, classType, date, lecturerId });
    if (!session) {
      return fail(res, 404, 'No saved attendance found for this class.');
    }

    const workbook = buildSessionWorkbook(session);
    const filename = `attendance_${session.course.course_code}_${date}_${classType}.xlsx`;
    return await sendWorkbook(res, workbook, filename);
  } catch (err) {
    console.error('Export lecturer session error:', err);
    if (!res.headersSent) return fail(res, 500, 'Could not export attendance.');
    return res.end();
  }
});

// GET /api/lecturer/attendance/export/sheet?course_id=&section=
// The whole course as one sheet: students x sessions.
router.get('/attendance/export/sheet', async (req, res) => {
  const lecturerId = req.session.user.id;
  const courseId = positiveId(req.query.course_id);
  const section = String(req.query.section || '').trim();

  if (!courseId || !SECTIONS.includes(section)) {
    return fail(res, 400, 'Choose a course and a section.');
  }

  try {
    const sheetData = await loadCourseSheet(pool, { courseId, section, lecturerId });
    if (!sheetData) {
      return fail(res, 404, 'Course not found.');
    }
    if (sheetData.sessions.length === 0) {
      return fail(res, 404, 'No attendance found for this course and section.');
    }

    const workbook = buildCourseSheetWorkbook(sheetData);
    const filename = `attendance_sheet_${sheetData.course.course_code}_${section}.xlsx`;
    return await sendWorkbook(res, workbook, filename);
  } catch (err) {
    console.error('Export lecturer course sheet error:', err);
    if (!res.headersSent) return fail(res, 500, 'Could not export the attendance sheet.');
    return res.end();
  }
});

// ============================================================
// Customized reports
// ============================================================

// GET /api/lecturer/reports?course_id=&section=&status=&class_type=&date_from=&date_to=&student_id=
router.get('/reports', async (req, res) => {
  try {
    const report = await loadReport(pool, req.query, { lecturerId: req.session.user.id });
    return res.json({
      ok: true,
      labels: report.labels,
      summary: report.summary,
      details: report.details,
      totals: report.totals
    });
  } catch (err) {
    console.error('Lecturer report error:', err);
    return fail(res, 500, 'Could not build the report.');
  }
});

// GET /api/lecturer/reports/export  (same filters)
router.get('/reports/export', async (req, res) => {
  try {
    const report = await loadReport(pool, req.query, { lecturerId: req.session.user.id });
    if (report.details.length === 0) {
      return fail(res, 404, 'No attendance matches these filters.');
    }

    const workbook = buildReportWorkbook(report, { scopeLabel: req.session.user.fullName });
    const filename = `attendance_report_${report.filters.dateFrom || 'all'}_${report.filters.dateTo || todayISO()}.xlsx`;
    return await sendWorkbook(res, workbook, filename);
  } catch (err) {
    console.error('Export lecturer report error:', err);
    if (!res.headersSent) return fail(res, 500, 'Could not export the report.');
    return res.end();
  }
});

module.exports = router;
