// reporting.js
// Shared attendance reporting, attendance sheets and Excel export helpers.
// Used by the admin and lecturer routes so both get the same output.

const ExcelJS = require('exceljs');
const {
  SECTIONS,
  CLASS_TYPES,
  STATUSES,
  clean,
  positiveId,
  isValidDate,
  formatDateDMY
} = require('./utils');

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A4C' } };
const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' } };
const PRESENT_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F6EE' } };
const ABSENT_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDEBEA' } };

// ------------------------------------------------------------
// Filters
// ------------------------------------------------------------

// Reads the report filters from a query string.
// scope.lecturerId forces the report to that teacher's records.
function parseReportFilters(query, scope = {}) {
  const q = query || {};

  return {
    courseId: positiveId(q.course_id),
    section: SECTIONS.includes(clean(q.section)) ? clean(q.section) : '',
    department: clean(q.department).toUpperCase().slice(0, 10),
    classType: CLASS_TYPES.includes(clean(q.class_type)) ? clean(q.class_type) : '',
    status: STATUSES.includes(clean(q.status)) ? clean(q.status) : '',
    dateFrom: isValidDate(clean(q.date_from)) ? clean(q.date_from) : '',
    dateTo: isValidDate(clean(q.date_to)) ? clean(q.date_to) : '',
    studentId: positiveId(q.student_id),
    lecturerId: scope.lecturerId ? positiveId(scope.lecturerId) : positiveId(q.lecturer_id)
  };
}

function buildWhere(filters) {
  const where = ['1 = 1'];
  const params = [];

  if (filters.courseId) {
    where.push('a.course_id = ?');
    params.push(filters.courseId);
  }
  if (filters.section) {
    where.push('a.section = ?');
    params.push(filters.section);
  }
  if (filters.department) {
    where.push('s.department = ?');
    params.push(filters.department);
  }
  if (filters.classType) {
    where.push('a.class_type = ?');
    params.push(filters.classType);
  }
  if (filters.status) {
    where.push('a.status = ?');
    params.push(filters.status);
  }
  if (filters.dateFrom) {
    where.push('a.date >= ?');
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    where.push('a.date <= ?');
    params.push(filters.dateTo);
  }
  if (filters.studentId) {
    where.push('a.student_id = ?');
    params.push(filters.studentId);
  }
  if (filters.lecturerId) {
    where.push('a.lecturer_id = ?');
    params.push(filters.lecturerId);
  }

  return { sql: where.join(' AND '), params };
}

// Human-readable filter lines, used in the Excel exports.
async function resolveFilterLabels(pool, filters) {
  const labels = [];

  if (filters.courseId) {
    const [rows] = await pool.query('SELECT course_code, course_name FROM courses WHERE id = ?', [filters.courseId]);
    if (rows.length) labels.push(`Course: ${rows[0].course_code} - ${rows[0].course_name}`);
  }
  if (filters.section) labels.push(`Section: ${filters.section}`);
  if (filters.department) labels.push(`Department: ${filters.department}`);
  if (filters.classType) labels.push(`Class type: ${filters.classType}`);
  if (filters.status) labels.push(`Status: ${filters.status}`);
  if (filters.dateFrom) labels.push(`From: ${formatDateDMY(filters.dateFrom)}`);
  if (filters.dateTo) labels.push(`To: ${formatDateDMY(filters.dateTo)}`);
  if (filters.studentId) {
    const [rows] = await pool.query('SELECT student_id, full_name FROM students WHERE id = ?', [filters.studentId]);
    if (rows.length) labels.push(`Student: ${rows[0].student_id} - ${rows[0].full_name}`);
  }
  if (filters.lecturerId) {
    const [rows] = await pool.query('SELECT full_name FROM users WHERE id = ?', [filters.lecturerId]);
    if (rows.length) labels.push(`Teacher: ${rows[0].full_name}`);
  }

  return labels;
}

// ------------------------------------------------------------
// Report data
// ------------------------------------------------------------

// Loads a filtered attendance report (per student/course summary + detail rows).
async function loadReport(pool, query, scope = {}) {
  const filters = parseReportFilters(query, scope);
  const where = buildWhere(filters);

  const from = `
    FROM attendance a
    JOIN students s ON s.id = a.student_id
    JOIN courses c ON c.id = a.course_id
    JOIN users u ON u.id = a.lecturer_id
    WHERE ${where.sql}`;

  const [summaryRows] = await pool.query(
    `SELECT s.student_id AS student_code, s.full_name AS student_name,
            s.section, s.department,
            c.course_code, c.course_name,
            COUNT(*) AS total,
            SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
            SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count
     ${from}
     GROUP BY a.student_id, s.student_id, s.full_name, s.section, s.department,
              c.id, c.course_code, c.course_name
     ORDER BY s.student_id, c.course_code`,
    where.params
  );

  const [details] = await pool.query(
    `SELECT DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.section, a.class_type, a.status,
            s.student_id AS student_code, s.full_name AS student_name, s.department,
            c.course_code, c.course_name, u.full_name AS lecturer_name
     ${from}
     ORDER BY a.date DESC, c.course_code, a.class_type, s.student_id`,
    where.params
  );

  // MySQL returns SUM() as a string, so make the numbers real numbers.
  const summary = summaryRows.map((row) => {
    const total = Number(row.total);
    const presentCount = Number(row.present_count);
    const absentCount = Number(row.absent_count);
    return {
      ...row,
      total,
      present_count: presentCount,
      absent_count: absentCount,
      percentage: total ? Math.round((presentCount / total) * 1000) / 10 : 0
    };
  });

  const total = summary.reduce((sum, row) => sum + row.total, 0);
  const present = summary.reduce((sum, row) => sum + row.present_count, 0);
  const percentage = total ? Math.round((present / total) * 1000) / 10 : 0;

  const labels = await resolveFilterLabels(pool, filters);

  return {
    filters,
    labels,
    summary,
    details,
    totals: { total, present, absent: total - present, percentage }
  };
}

// ------------------------------------------------------------
// Excel building blocks
// ------------------------------------------------------------

function addTitle(sheet, text, span) {
  const row = sheet.addRow([text]);
  row.font = { bold: true, size: 16 };
  if (span > 1) sheet.mergeCells(row.number, 1, row.number, span);
  return row;
}

function addHeader(sheet, values) {
  const row = sheet.addRow(values);
  row.font = HEADER_FONT;
  row.fill = HEADER_FILL;
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  return row;
}

function setWidths(sheet, widths) {
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
}

function buildReportWorkbook(report, meta = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ARU SAMS';
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet('Summary');
  addTitle(summarySheet, 'Attendance Report', 10);
  summarySheet.addRow(['Generated', new Date().toLocaleString()]);
  if (meta.scopeLabel) summarySheet.addRow(['Prepared for', meta.scopeLabel]);
  summarySheet.addRow(['Filters', report.labels.length ? report.labels.join('  |  ') : 'None (all records)']);
  summarySheet.addRow([]);

  const totalsRow = summarySheet.addRow([
    'Total entries', report.totals.total,
    'Present', report.totals.present,
    'Absent', report.totals.absent,
    'Attendance %', report.totals.percentage
  ]);
  totalsRow.font = { bold: true };
  summarySheet.addRow([]);

  const summaryHeader = addHeader(summarySheet, [
    'Student ID', 'Full Name', 'Section', 'Department', 'Course Code',
    'Course', 'Present', 'Absent', 'Total', 'Attendance %'
  ]);

  report.summary.forEach((row) => {
    const line = summarySheet.addRow([
      row.student_code, row.student_name, row.section, row.department,
      row.course_code, row.course_name, row.present_count, row.absent_count,
      row.total, row.percentage
    ]);
    line.getCell(10).font = row.percentage < 75
      ? { color: { argb: 'FFC0392B' }, bold: true }
      : { color: { argb: 'FF1E8449' } };
  });

  setWidths(summarySheet, [18, 30, 12, 14, 14, 30, 9, 9, 8, 13]);
  summarySheet.views = [{ state: 'frozen', ySplit: summaryHeader.number }];

  const detailSheet = workbook.addWorksheet('Details');
  addTitle(detailSheet, 'Attendance Details', 10);
  const detailHeader = addHeader(detailSheet, [
    'Date', 'Course Code', 'Course', 'Section', 'Class Type',
    'Student ID', 'Student Name', 'Department', 'Status', 'Teacher'
  ]);

  report.details.forEach((row) => {
    const line = detailSheet.addRow([
      formatDateDMY(row.date), row.course_code, row.course_name, row.section,
      row.class_type, row.student_code, row.student_name, row.department,
      row.status, row.lecturer_name
    ]);
    line.getCell(9).fill = row.status === 'Present' ? PRESENT_FILL : ABSENT_FILL;
  });

  setWidths(detailSheet, [12, 13, 28, 12, 12, 18, 28, 12, 10, 24]);
  detailSheet.views = [{ state: 'frozen', ySplit: detailHeader.number }];

  return workbook;
}

// ------------------------------------------------------------
// One saved class session
// ------------------------------------------------------------

async function loadSession(pool, { courseId, section, classType, date, lecturerId }) {
  const params = [courseId, section, classType, date];
  let scope = '';

  if (lecturerId) {
    scope = ' AND a.lecturer_id = ?';
    params.push(lecturerId);
  }

  const [rows] = await pool.query(
    `SELECT s.student_id, s.full_name, s.department, a.status
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     WHERE a.course_id = ? AND a.section = ? AND a.class_type = ? AND a.date = ?${scope}
     ORDER BY s.student_id`,
    params
  );

  if (rows.length === 0) return null;

  const [courseRows] = await pool.query(
    'SELECT course_code, course_name FROM courses WHERE id = ?',
    [courseId]
  );

  let lecturerName = '';
  if (lecturerId) {
    const [lecturerRows] = await pool.query('SELECT full_name FROM users WHERE id = ?', [lecturerId]);
    lecturerName = lecturerRows.length ? lecturerRows[0].full_name : '';
  }

  return {
    course: courseRows[0] || { course_code: '', course_name: '' },
    section,
    classType,
    date,
    lecturerName,
    rows
  };
}

function buildSessionWorkbook(session) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ARU SAMS';

  const sheet = workbook.addWorksheet('Attendance');
  const present = session.rows.filter((row) => row.status === 'Present').length;
  const absent = session.rows.length - present;

  addTitle(sheet, 'Attendance Record', 5);
  sheet.addRow(['Course', `${session.course.course_code} - ${session.course.course_name}`]);
  sheet.addRow(['Section', session.section]);
  sheet.addRow(['Class type', session.classType]);
  sheet.addRow(['Date', formatDateDMY(session.date)]);
  sheet.addRow(['Teacher', session.lecturerName || 'All teachers']);
  sheet.addRow(['Present', present, 'Absent', absent, 'Total', session.rows.length]);
  sheet.addRow([]);

  const header = addHeader(sheet, ['#', 'Student ID', 'Full Name', 'Department', 'Status']);

  session.rows.forEach((row, index) => {
    const line = sheet.addRow([index + 1, row.student_id, row.full_name, row.department, row.status]);
    line.getCell(5).fill = row.status === 'Present' ? PRESENT_FILL : ABSENT_FILL;
  });

  setWidths(sheet, [6, 20, 32, 14, 12]);
  sheet.views = [{ state: 'frozen', ySplit: header.number }];

  return workbook;
}

// ------------------------------------------------------------
// Attendance sheet for a whole course/section (all sessions)
// ------------------------------------------------------------

async function loadCourseSheet(pool, { courseId, section, lecturerId }) {
  const [courseRows] = await pool.query(
    'SELECT course_code, course_name FROM courses WHERE id = ?',
    [courseId]
  );
  if (courseRows.length === 0) return null;

  const params = [courseId, section];
  const scope = lecturerId ? ' AND a.lecturer_id = ?' : '';
  if (lecturerId) params.push(lecturerId);

  const [sessions] = await pool.query(
    `SELECT DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.class_type
     FROM attendance a
     WHERE a.course_id = ? AND a.section = ?${scope}
     GROUP BY a.date, a.class_type
     ORDER BY a.date, a.class_type`,
    params
  );

  const [students] = await pool.query(
    'SELECT id, student_id, full_name, department FROM students WHERE section = ? ORDER BY student_id',
    [section]
  );

  const [marks] = await pool.query(
    `SELECT a.student_id, DATE_FORMAT(a.date, '%Y-%m-%d') AS date, a.class_type, a.status
     FROM attendance a
     WHERE a.course_id = ? AND a.section = ?${scope}`,
    params
  );

  const markMap = new Map();
  marks.forEach((mark) => {
    markMap.set(`${mark.student_id}|${mark.date}|${mark.class_type}`, mark.status);
  });

  let teacherName = 'All teachers';
  if (lecturerId) {
    const [teacherRows] = await pool.query('SELECT full_name FROM users WHERE id = ?', [lecturerId]);
    if (teacherRows.length) teacherName = teacherRows[0].full_name;
  }

  return {
    course: courseRows[0],
    section,
    teacherName,
    sessions,
    students: students.map((student) => ({
      ...student,
      statuses: sessions.map(
        (session) => markMap.get(`${student.id}|${session.date}|${session.class_type}`) || ''
      )
    }))
  };
}

function buildCourseSheetWorkbook(sheetData) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ARU SAMS';

  const sheet = workbook.addWorksheet('Attendance Sheet');
  const fixedColumns = 4;
  const summaryColumns = 4;
  const columnCount = fixedColumns + sheetData.sessions.length + summaryColumns;

  addTitle(sheet, 'Attendance Sheet', columnCount);
  sheet.addRow(['Course', `${sheetData.course.course_code} - ${sheetData.course.course_name}`]);
  sheet.addRow(['Section', sheetData.section]);
  sheet.addRow(['Teacher', sheetData.teacherName]);
  sheet.addRow(['Generated', new Date().toLocaleString()]);
  sheet.addRow([]);

  const headerValues = ['#', 'Student ID', 'Full Name', 'Department'];
  sheetData.sessions.forEach((session) => {
    const label = `${formatDateDMY(session.date)}\n${session.class_type === 'Laboratory' ? 'Lab' : 'Lec'}`;
    headerValues.push(label);
  });
  headerValues.push('Present', 'Absent', 'Total', 'Attendance %');

  const header = addHeader(sheet, headerValues);

  sheetData.students.forEach((student, index) => {
    const values = [index + 1, student.student_id, student.full_name, student.department];
    let present = 0;
    let absent = 0;

    student.statuses.forEach((status) => {
      values.push(status === 'Present' ? 'P' : status === 'Absent' ? 'A' : '');
      if (status === 'Present') present += 1;
      if (status === 'Absent') absent += 1;
    });

    const total = present + absent;
    values.push(present, absent, total, total ? Math.round((present / total) * 1000) / 10 : 0);

    const line = sheet.addRow(values);
    student.statuses.forEach((status, sessionIndex) => {
      if (!status) return;
      line.getCell(fixedColumns + 1 + sessionIndex).fill =
        status === 'Present' ? PRESENT_FILL : ABSENT_FILL;
    });
    line.getCell(fixedColumns + sheetData.sessions.length + 4).font =
      total && present / total < 0.75 ? { color: { argb: 'FFC0392B' }, bold: true } : {};
  });

  const widths = [6, 20, 30, 14, ...sheetData.sessions.map(() => 11), 9, 9, 8, 13];
  setWidths(sheet, widths);
  sheet.views = [{ state: 'frozen', xSplit: fixedColumns, ySplit: header.number }];

  return workbook;
}

// ------------------------------------------------------------
// Sending
// ------------------------------------------------------------

function safeFilename(value) {
  return String(value).replace(/[^A-Za-z0-9_.-]/g, '_');
}

async function sendWorkbook(res, workbook, filename) {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(filename)}"`);
  await workbook.xlsx.write(res);
  res.end();
}

module.exports = {
  parseReportFilters,
  loadReport,
  buildReportWorkbook,
  loadSession,
  buildSessionWorkbook,
  loadCourseSheet,
  buildCourseSheetWorkbook,
  sendWorkbook,
  safeFilename
};
