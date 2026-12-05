// admin.js
// Admin dashboard logic: tabs, CRUD for students/courses/lecturers
// and lecturer-course assignments.

const $ = (id) => document.getElementById(id);

// ---------- small helpers ----------

// Escape user-entered text before putting it into innerHTML (prevents XSS).
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function showMessage(element, text, type) {
  element.textContent = text || '';
  element.className = 'form-message ' + (type || '');
}

function setFieldError(id, text) {
  $(id).textContent = text || '';
}

// Small fetch wrapper: returns { ok, status, data }.
async function api(method, url, body) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok && data.ok === true, status: response.status, data };
}

// ---------- state ----------
let students = [];
let courses = [];
let lecturers = [];

// ---------- tabs ----------

document.querySelectorAll('.side-link').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.side-link').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.panel').forEach((panel) => {
      panel.hidden = panel.id !== 'panel-' + tab.dataset.tab;
    });
  });
});

// ---------- session guard ----------

(async function init() {
  const res = await api('GET', '/api/me');
  if (!res.ok || !res.data.user) {
    window.location.href = '/login.html';
    return;
  }
  if (res.data.user.role !== 'admin') {
    window.location.href = '/lecturer.html';
    return;
  }

  $('adminName').textContent = res.data.user.fullName;

  await Promise.all([loadStudents(), loadCourses(), loadLecturers(), loadRecords()]);
  await loadAssignments();
})();

$('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});

// ============================================================
// Students
// ============================================================

async function loadStudents() {
  const res = await api('GET', '/api/admin/students');
  if (!res.ok) {
    $('studentsTable').innerHTML = '<tr><td colspan="6" class="empty">Could not load students.</td></tr>';
    return;
  }

  students = res.data.students;
  $('studentCount').textContent = students.length;

  if (students.length === 0) {
    $('studentsTable').innerHTML = '<tr><td colspan="6" class="empty">No students yet. Add one on the left.</td></tr>';
    return;
  }

  $('studentsTable').innerHTML = students.map((s, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(s.student_id)}</td>
      <td>${escapeHtml(s.full_name)}</td>
      <td>${escapeHtml(s.section)}</td>
      <td>${escapeHtml(s.department)}</td>
      <td class="actions">
        <button type="button" class="small secondary" data-action="edit" data-id="${s.id}">Edit</button>
        <button type="button" class="small danger" data-action="delete" data-id="${s.id}">Delete</button>
      </td>
    </tr>`).join('');
}

function startEditStudent(id) {
  const student = students.find((s) => s.id === id);
  if (!student) return;

  $('studentEditId').value = student.id;
  $('studentId').value = student.student_id;
  $('studentId').readOnly = true;
  $('studentName').value = student.full_name;
  $('studentSection').value = student.section;
  $('studentDepartment').value = student.department;
  $('studentFormTitle').textContent = 'Edit Student';
  $('studentSubmitBtn').textContent = 'Save Changes';
  $('studentCancelBtn').hidden = false;

  setFieldError('studentIdError', '');
  setFieldError('studentNameError', '');
  setFieldError('studentSectionError', '');
  setFieldError('studentDepartmentError', '');
  showMessage($('studentMessage'), '', '');
}

function resetStudentForm() {
  $('studentForm').reset();
  $('studentEditId').value = '';
  $('studentId').readOnly = false;
  $('studentFormTitle').textContent = 'Add Student';
  $('studentSubmitBtn').textContent = 'Add Student';
  $('studentCancelBtn').hidden = true;
  setFieldError('studentIdError', '');
  setFieldError('studentNameError', '');
  setFieldError('studentSectionError', '');
  setFieldError('studentDepartmentError', '');
}

$('studentCancelBtn').addEventListener('click', () => {
  resetStudentForm();
  showMessage($('studentMessage'), '', '');
});

$('studentForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const editId = $('studentEditId').value;
  const isEdit = Boolean(editId);
  const studentId = $('studentId').value.trim().toUpperCase();
  const fullName = $('studentName').value.trim();
  const section = $('studentSection').value;
  const department = $('studentDepartment').value;

  setFieldError('studentIdError', '');
  setFieldError('studentNameError', '');
  setFieldError('studentSectionError', '');
  setFieldError('studentDepartmentError', '');
  showMessage($('studentMessage'), '', '');

  let valid = true;
  if (!isEdit) {
    if (!studentId) {
      setFieldError('studentIdError', 'Student ID is required.');
      valid = false;
    } else if (!/^[A-Z0-9\/-]{2,20}$/.test(studentId)) {
      setFieldError('studentIdError', 'Use 2-20 letters, numbers, slashes or dashes.');
      valid = false;
    }
  }
  if (!fullName) {
    setFieldError('studentNameError', 'Full name is required.');
    valid = false;
  }
  if (!section) {
    setFieldError('studentSectionError', 'Choose a section.');
    valid = false;
  }
  if (!department) {
    setFieldError('studentDepartmentError', 'Choose a department.');
    valid = false;
  }
  if (!valid) return;

  const res = isEdit
    ? await api('PUT', '/api/admin/students/' + editId, { full_name: fullName, section, department })
    : await api('POST', '/api/admin/students', { student_id: studentId, full_name: fullName, section, department });

  if (!res.ok) {
    showMessage($('studentMessage'), res.data.message || 'Could not save student.', 'error');
    return;
  }

  showMessage($('studentMessage'), isEdit ? 'Student updated.' : 'Student added.', 'success');
  resetStudentForm();
  await loadStudents();
});

async function deleteStudent(id) {
  const student = students.find((s) => s.id === id);
  if (!student) return;
  if (!confirm(`Delete student ${student.student_id} (${student.full_name})?`)) return;

  const res = await api('DELETE', '/api/admin/students/' + id);
  if (!res.ok) {
    showMessage($('studentMessage'), res.data.message || 'Could not delete student.', 'error');
    return;
  }

  showMessage($('studentMessage'), 'Student deleted.', 'success');
  if ($('studentEditId').value === String(id)) resetStudentForm();
  await loadStudents();
}

$('studentsTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  if (button.dataset.action === 'edit') startEditStudent(id);
  if (button.dataset.action === 'delete') deleteStudent(id);
});

// ============================================================
// Courses
// ============================================================

async function loadCourses() {
  const res = await api('GET', '/api/admin/courses');
  if (!res.ok) {
    $('coursesTable').innerHTML = '<tr><td colspan="4" class="empty">Could not load courses.</td></tr>';
    return;
  }

  courses = res.data.courses;
  $('courseCount').textContent = courses.length;
  populateAssignSelects();

  if (courses.length === 0) {
    $('coursesTable').innerHTML = '<tr><td colspan="4" class="empty">No courses yet. Add one on the left.</td></tr>';
    return;
  }

  $('coursesTable').innerHTML = courses.map((c, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(c.course_code)}</td>
      <td>${escapeHtml(c.course_name)}</td>
      <td class="actions">
        <button type="button" class="small danger" data-action="delete" data-id="${c.id}">Delete</button>
      </td>
    </tr>`).join('');
}

$('courseForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const courseCode = $('courseCode').value.trim().toUpperCase();
  const courseName = $('courseName').value.trim();

  setFieldError('courseCodeError', '');
  setFieldError('courseNameError', '');
  showMessage($('courseMessage'), '', '');

  let valid = true;
  if (!courseCode) {
    setFieldError('courseCodeError', 'Course code is required.');
    valid = false;
  } else if (!/^[A-Z0-9-]{2,20}$/.test(courseCode)) {
    setFieldError('courseCodeError', 'Use 2-20 letters, numbers or dashes.');
    valid = false;
  }
  if (!courseName) {
    setFieldError('courseNameError', 'Course name is required.');
    valid = false;
  }
  if (!valid) return;

  const res = await api('POST', '/api/admin/courses', { course_code: courseCode, course_name: courseName });
  if (!res.ok) {
    showMessage($('courseMessage'), res.data.message || 'Could not add course.', 'error');
    return;
  }

  showMessage($('courseMessage'), 'Course added.', 'success');
  $('courseForm').reset();
  await loadCourses();
});

async function deleteCourse(id) {
  const course = courses.find((c) => c.id === id);
  if (!course) return;
  if (!confirm(`Delete course ${course.course_code}? Its assignments and attendance records will also be deleted.`)) return;

  const res = await api('DELETE', '/api/admin/courses/' + id);
  if (!res.ok) {
    showMessage($('courseMessage'), res.data.message || 'Could not delete course.', 'error');
    return;
  }

  showMessage($('courseMessage'), 'Course deleted.', 'success');
  await Promise.all([loadCourses(), loadLecturers()]);
  await loadAssignments();
}

$('coursesTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action="delete"]');
  if (!button) return;
  deleteCourse(Number(button.dataset.id));
});

// ============================================================
// Lecturers
// ============================================================

async function loadLecturers() {
  const res = await api('GET', '/api/admin/lecturers');
  if (!res.ok) {
    $('lecturersTable').innerHTML = '<tr><td colspan="5" class="empty">Could not load lecturers.</td></tr>';
    return;
  }

  lecturers = res.data.lecturers;
  $('lecturerCount').textContent = lecturers.length;
  populateAssignSelects();

  if (lecturers.length === 0) {
    $('lecturersTable').innerHTML = '<tr><td colspan="5" class="empty">No lecturers yet. Add one on the left.</td></tr>';
    return;
  }

  $('lecturersTable').innerHTML = lecturers.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(l.full_name)}</td>
      <td>${escapeHtml(l.username)}</td>
      <td>${l.courses ? escapeHtml(l.courses) : '<span class="muted">None</span>'}</td>
      <td class="actions">
        <button type="button" class="small danger" data-action="delete" data-id="${l.id}">Delete</button>
      </td>
    </tr>`).join('');
}

$('lecturerForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const username = $('lecturerUsername').value.trim();
  const fullName = $('lecturerFullName').value.trim();
  const password = $('lecturerPassword').value;

  setFieldError('lecturerUsernameError', '');
  setFieldError('lecturerFullNameError', '');
  setFieldError('lecturerPasswordError', '');
  showMessage($('lecturerMessage'), '', '');

  let valid = true;
  if (!username) {
    setFieldError('lecturerUsernameError', 'Username is required.');
    valid = false;
  } else if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username)) {
    setFieldError('lecturerUsernameError', '3-50 letters, numbers, dots, dashes or underscores.');
    valid = false;
  }
  if (!fullName) {
    setFieldError('lecturerFullNameError', 'Full name is required.');
    valid = false;
  }
  if (!password) {
    setFieldError('lecturerPasswordError', 'Password is required.');
    valid = false;
  } else if (password.length < 6) {
    setFieldError('lecturerPasswordError', 'Password must be at least 6 characters.');
    valid = false;
  }
  if (!valid) return;

  const res = await api('POST', '/api/admin/lecturers', {
    username,
    full_name: fullName,
    password
  });

  if (!res.ok) {
    showMessage($('lecturerMessage'), res.data.message || 'Could not add lecturer.', 'error');
    return;
  }

  showMessage($('lecturerMessage'), 'Lecturer added.', 'success');
  $('lecturerForm').reset();
  await loadLecturers();
});

async function deleteLecturer(id) {
  const lecturer = lecturers.find((l) => l.id === id);
  if (!lecturer) return;
  if (!confirm(`Delete lecturer ${lecturer.full_name}? Their assignments and attendance records will also be deleted.`)) return;

  const res = await api('DELETE', '/api/admin/lecturers/' + id);
  if (!res.ok) {
    showMessage($('lecturerMessage'), res.data.message || 'Could not delete lecturer.', 'error');
    return;
  }

  showMessage($('lecturerMessage'), 'Lecturer deleted.', 'success');
  await loadLecturers();
  await loadAssignments();
}

$('lecturersTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action="delete"]');
  if (!button) return;
  deleteLecturer(Number(button.dataset.id));
});

// ============================================================
// Assignments
// ============================================================

function populateAssignSelects() {
  const lecturerSelect = $('assignLecturer');
  const courseSelect = $('assignCourse');

  lecturerSelect.innerHTML = lecturers.length
    ? '<option value="">Select lecturer</option>' +
      lecturers.map((l) => `<option value="${l.id}">${escapeHtml(l.full_name)} (${escapeHtml(l.username)})</option>`).join('')
    : '<option value="">No lecturers yet</option>';

  courseSelect.innerHTML = courses.length
    ? '<option value="">Select course</option>' +
      courses.map((c) => `<option value="${c.id}">${escapeHtml(c.course_code)} - ${escapeHtml(c.course_name)}</option>`).join('')
    : '<option value="">No courses yet</option>';
}

async function loadAssignments() {
  const res = await api('GET', '/api/admin/assignments');
  if (!res.ok) {
    $('assignmentsTable').innerHTML = '<tr><td colspan="4" class="empty">Could not load assignments.</td></tr>';
    return;
  }

  const assignments = res.data.assignments;
  if (assignments.length === 0) {
    $('assignmentsTable').innerHTML = '<tr><td colspan="4" class="empty">No assignments yet.</td></tr>';
    return;
  }

  $('assignmentsTable').innerHTML = assignments.map((a, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(a.lecturer_name)}</td>
      <td>${escapeHtml(a.course_code)} - ${escapeHtml(a.course_name)}</td>
      <td class="actions">
        <button type="button" class="small danger" data-action="remove" data-id="${a.id}">Remove</button>
      </td>
    </tr>`).join('');
}

$('assignForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage($('assignMessage'), '', '');

  const lecturerId = Number($('assignLecturer').value);
  const courseId = Number($('assignCourse').value);

  if (!lecturerId || !courseId) {
    showMessage($('assignMessage'), 'Choose a lecturer and a course.', 'error');
    return;
  }

  const res = await api('POST', '/api/admin/assignments', { lecturer_id: lecturerId, course_id: courseId });
  if (!res.ok) {
    showMessage($('assignMessage'), res.data.message || 'Could not assign course.', 'error');
    return;
  }

  showMessage($('assignMessage'), 'Course assigned.', 'success');
  await Promise.all([loadAssignments(), loadLecturers()]);
});

$('assignmentsTable').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action="remove"]');
  if (!button) return;
  if (!confirm('Remove this assignment?')) return;

  const res = await api('DELETE', '/api/admin/assignments/' + button.dataset.id);
  if (!res.ok) {
    showMessage($('assignMessage'), res.data.message || 'Could not remove assignment.', 'error');
    return;
  }

  showMessage($('assignMessage'), 'Assignment removed.', 'success');
  await Promise.all([loadAssignments(), loadLecturers()]);
});

// ============================================================
// Attendance records (read-only)
// ============================================================

function formatDate(value) {
  const [year, month, day] = String(value).split('-');
  return `${day}/${month}/${year}`;
}

async function loadRecords() {
  const res = await api('GET', '/api/admin/attendance');
  if (!res.ok) {
    $('recordsTable').innerHTML = '<tr><td colspan="10" class="empty">Could not load records.</td></tr>';
    return;
  }

  const records = res.data.records;
  $('recordCount').textContent = records.length;

  if (records.length === 0) {
    $('recordsTable').innerHTML = '<tr><td colspan="10" class="empty">No attendance saved yet.</td></tr>';
    return;
  }

  $('recordsTable').innerHTML = records.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${formatDate(r.date)}</td>
      <td>${escapeHtml(r.course_code)} - ${escapeHtml(r.course_name)}</td>
      <td>${escapeHtml(r.section)}</td>
      <td>${escapeHtml(r.class_type)}</td>
      <td>${escapeHtml(r.lecturer_name)}</td>
      <td>${r.present_count}</td>
      <td>${r.absent_count}</td>
      <td>${r.total_students}</td>
      <td class="actions">
        <button type="button" class="small secondary" data-action="export"
                data-course="${r.course_id}" data-lecturer="${r.lecturer_id}"
                data-section="${escapeHtml(r.section)}" data-type="${escapeHtml(r.class_type)}"
                data-date="${escapeHtml(r.date)}">Export</button>
      </td>
    </tr>`).join('');
}

$('recordsTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action="export"]');
  if (!button) return;

  const params = new URLSearchParams({
    course_id: button.dataset.course,
    section: button.dataset.section,
    class_type: button.dataset.type,
    date: button.dataset.date,
    lecturer_id: button.dataset.lecturer
  });

  // Attachment response, so the page stays where it is.
  window.location.href = '/api/admin/attendance/export?' + params.toString();
});
