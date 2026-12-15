// admin.js
// Admin dashboard: departments, students, teachers, courses, assignments,
// schedules, attendance records and reports.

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

function formatDate(value) {
  const [year, month, day] = String(value).split('-');
  return `${day}/${month}/${year}`;
}

function formatTime(value) {
  return String(value || '').slice(0, 5);
}

// Keeps the current selection when a select is refilled.
function fillSelect(select, placeholder, items, valueFn, labelFn) {
  const current = select.value;
  select.innerHTML =
    `<option value="">${escapeHtml(placeholder)}</option>` +
    items.map((item) => `<option value="${valueFn(item)}">${escapeHtml(labelFn(item))}</option>`).join('');
  select.value = current;
}

// ---------- state ----------
let departments = [];
let students = [];
let courses = [];
let lecturers = [];
let schedules = [];
let records = [];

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
    window.location.href = res.data.user.role === 'student' ? '/student.html' : '/lecturer.html';
    return;
  }

  $('adminName').textContent = res.data.user.fullName;

  await Promise.all([
    loadDepartments(),
    loadStudents(),
    loadCourses(),
    loadLecturers(),
    loadRecords()
  ]);
  await Promise.all([loadAssignments(), loadSchedules()]);
  populateSelects();
})();

$('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});

// All selects that depend on the loaded lists.
function populateSelects() {
  fillSelect($('studentDepartment'), 'Select department', departments,
    (d) => d.code, (d) => `${d.code} - ${d.name}`);
  fillSelect($('courseDepartment'), 'Select department', departments,
    (d) => d.id, (d) => `${d.code} - ${d.name}`);
  fillSelect($('scheduleLecturer'), 'Select teacher', lecturers,
    (l) => l.id, (l) => `${l.full_name} (${l.username})`);
  fillSelect($('scheduleCourse'), 'Select course', courses,
    (c) => c.id, (c) => `${c.course_code} - ${c.course_name}`);
  fillSelect($('assignLecturer'), 'Select teacher', lecturers,
    (l) => l.id, (l) => `${l.full_name} (${l.username})`);
  fillSelect($('assignCourse'), 'Select course', courses,
    (c) => c.id, (c) => `${c.course_code} - ${c.course_name}`);
  fillSelect($('sheetCourse'), 'Select course', courses,
    (c) => c.id, (c) => `${c.course_code} - ${c.course_name}`);
  fillSelect($('sheetLecturer'), 'All teachers', lecturers,
    (l) => l.id, (l) => l.full_name);
  fillSelect($('reportCourse'), 'All courses', courses,
    (c) => c.id, (c) => `${c.course_code} - ${c.course_name}`);
  fillSelect($('reportDepartment'), 'All departments', departments,
    (d) => d.code, (d) => `${d.code} - ${d.name}`);
  fillSelect($('reportStudent'), 'All students', students,
    (s) => s.id, (s) => `${s.student_id} - ${s.full_name}`);
}

// ============================================================
// Departments
// ============================================================

async function loadDepartments() {
  const res = await api('GET', '/api/admin/departments');
  if (!res.ok) {
    $('departmentsTable').innerHTML = '<tr><td colspan="6" class="text-center text-muted">Could not load departments.</td></tr>';
    return;
  }

  departments = res.data.departments;
  $('departmentCount').textContent = departments.length;

  if (departments.length === 0) {
    $('departmentsTable').innerHTML = '<tr><td colspan="6" class="text-center text-muted">No departments yet. Add one on the left.</td></tr>';
    return;
  }

  $('departmentsTable').innerHTML = departments.map((d, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><span class="badge text-bg-secondary">${escapeHtml(d.code)}</span></td>
      <td>${escapeHtml(d.name)}</td>
      <td>${d.student_count}</td>
      <td>${d.course_count}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-primary" data-action="edit" data-id="${d.id}">Edit</button>
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="delete" data-id="${d.id}">Delete</button>
      </td>
    </tr>`).join('');
}

function startEditDepartment(id) {
  const department = departments.find((d) => d.id === id);
  if (!department) return;

  $('departmentEditId').value = department.id;
  $('departmentCode').value = department.code;
  $('departmentName').value = department.name;
  $('departmentFormTitle').textContent = 'Edit Department';
  $('departmentSubmitBtn').textContent = 'Save Changes';
  $('departmentCancelBtn').hidden = false;

  setFieldError('departmentCodeError', '');
  setFieldError('departmentNameError', '');
  showMessage($('departmentMessage'), '', '');
}

function resetDepartmentForm() {
  $('departmentForm').reset();
  $('departmentEditId').value = '';
  $('departmentFormTitle').textContent = 'Add Department';
  $('departmentSubmitBtn').textContent = 'Add Department';
  $('departmentCancelBtn').hidden = true;
  setFieldError('departmentCodeError', '');
  setFieldError('departmentNameError', '');
}

$('departmentCancelBtn').addEventListener('click', () => {
  resetDepartmentForm();
  showMessage($('departmentMessage'), '', '');
});

$('departmentForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const editId = $('departmentEditId').value;
  const isEdit = Boolean(editId);
  const code = $('departmentCode').value.trim().toUpperCase();
  const name = $('departmentName').value.trim();

  setFieldError('departmentCodeError', '');
  setFieldError('departmentNameError', '');
  showMessage($('departmentMessage'), '', '');

  let valid = true;
  if (!code) {
    setFieldError('departmentCodeError', 'Department code is required.');
    valid = false;
  } else if (!/^[A-Z0-9]{2,10}$/.test(code)) {
    setFieldError('departmentCodeError', 'Use 2-10 letters or numbers.');
    valid = false;
  }
  if (!name) {
    setFieldError('departmentNameError', 'Department name is required.');
    valid = false;
  }
  if (!valid) return;

  const res = isEdit
    ? await api('PUT', '/api/admin/departments/' + editId, { code, name })
    : await api('POST', '/api/admin/departments', { code, name });

  if (!res.ok) {
    showMessage($('departmentMessage'), res.data.message || 'Could not save department.', 'error');
    return;
  }

  showMessage($('departmentMessage'), isEdit ? 'Department updated.' : 'Department added.', 'success');
  resetDepartmentForm();
  await Promise.all([loadDepartments(), loadStudents(), loadCourses()]);
  populateSelects();
});

async function deleteDepartment(id) {
  const department = departments.find((d) => d.id === id);
  if (!department) return;
  if (!confirm(`Delete department ${department.code} (${department.name})?`)) return;

  const res = await api('DELETE', '/api/admin/departments/' + id);
  if (!res.ok) {
    showMessage($('departmentMessage'), res.data.message || 'Could not delete department.', 'error');
    return;
  }

  showMessage($('departmentMessage'), 'Department deleted.', 'success');
  if ($('departmentEditId').value === String(id)) resetDepartmentForm();
  await Promise.all([loadDepartments(), loadCourses()]);
  populateSelects();
}

$('departmentsTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  if (button.dataset.action === 'edit') startEditDepartment(id);
  if (button.dataset.action === 'delete') deleteDepartment(id);
});

// ============================================================
// Students
// ============================================================

async function loadStudents() {
  const res = await api('GET', '/api/admin/students');
  if (!res.ok) {
    $('studentsTable').innerHTML = '<tr><td colspan="7" class="text-center text-muted">Could not load students.</td></tr>';
    return;
  }

  students = res.data.students;
  $('studentCount').textContent = students.length;

  if (students.length === 0) {
    $('studentsTable').innerHTML = '<tr><td colspan="7" class="text-center text-muted">No students yet. Add one on the left.</td></tr>';
    return;
  }

  $('studentsTable').innerHTML = students.map((s, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(s.student_id)}</td>
      <td>${escapeHtml(s.full_name)}</td>
      <td>${escapeHtml(s.section)}</td>
      <td>${escapeHtml(s.department)}${s.department_name ? ` - ${escapeHtml(s.department_name)}` : ''}</td>
      <td>${s.has_account
        ? '<span class="badge text-bg-success">Registered</span>'
        : '<span class="badge text-bg-secondary">No account</span>'}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-primary" data-action="edit" data-id="${s.id}">Edit</button>
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="delete" data-id="${s.id}">Delete</button>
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
  populateSelects();
});

async function deleteStudent(id) {
  const student = students.find((s) => s.id === id);
  if (!student) return;
  if (!confirm(`Delete student ${student.student_id} (${student.full_name})? Their login and attendance are deleted too.`)) return;

  const res = await api('DELETE', '/api/admin/students/' + id);
  if (!res.ok) {
    showMessage($('studentMessage'), res.data.message || 'Could not delete student.', 'error');
    return;
  }

  showMessage($('studentMessage'), 'Student deleted.', 'success');
  if ($('studentEditId').value === String(id)) resetStudentForm();
  await Promise.all([loadStudents(), loadRecords()]);
  populateSelects();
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
    $('coursesTable').innerHTML = '<tr><td colspan="5" class="text-center text-muted">Could not load courses.</td></tr>';
    return;
  }

  courses = res.data.courses;
  $('courseCount').textContent = courses.length;

  if (courses.length === 0) {
    $('coursesTable').innerHTML = '<tr><td colspan="5" class="text-center text-muted">No courses yet. Add one on the left.</td></tr>';
    return;
  }

  $('coursesTable').innerHTML = courses.map((c, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(c.course_code)}</td>
      <td>${escapeHtml(c.course_name)}</td>
      <td>${c.department_code
        ? `<span class="badge text-bg-secondary">${escapeHtml(c.department_code)}</span> ${escapeHtml(c.department_name || '')}`
        : '<span class="text-muted">Unassigned</span>'}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-primary" data-action="edit" data-id="${c.id}">Edit</button>
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="delete" data-id="${c.id}">Delete</button>
      </td>
    </tr>`).join('');
}

function startEditCourse(id) {
  const course = courses.find((c) => c.id === id);
  if (!course) return;

  $('courseEditId').value = course.id;
  $('courseCode').value = course.course_code;
  $('courseName').value = course.course_name;
  $('courseDepartment').value = course.department_id || '';
  $('courseFormTitle').textContent = 'Edit Course';
  $('courseSubmitBtn').textContent = 'Save Changes';
  $('courseCancelBtn').hidden = false;

  setFieldError('courseCodeError', '');
  setFieldError('courseNameError', '');
  setFieldError('courseDepartmentError', '');
  showMessage($('courseMessage'), '', '');
}

function resetCourseForm() {
  $('courseForm').reset();
  $('courseEditId').value = '';
  $('courseFormTitle').textContent = 'Add Course';
  $('courseSubmitBtn').textContent = 'Add Course';
  $('courseCancelBtn').hidden = true;
  setFieldError('courseCodeError', '');
  setFieldError('courseNameError', '');
  setFieldError('courseDepartmentError', '');
}

$('courseCancelBtn').addEventListener('click', () => {
  resetCourseForm();
  showMessage($('courseMessage'), '', '');
});

$('courseForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const editId = $('courseEditId').value;
  const isEdit = Boolean(editId);
  const courseCode = $('courseCode').value.trim().toUpperCase();
  const courseName = $('courseName').value.trim();
  const departmentId = Number($('courseDepartment').value) || null;

  setFieldError('courseCodeError', '');
  setFieldError('courseNameError', '');
  setFieldError('courseDepartmentError', '');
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
  if (!departmentId) {
    setFieldError('courseDepartmentError', 'Choose a department.');
    valid = false;
  }
  if (!valid) return;

  const body = { course_code: courseCode, course_name: courseName, department_id: departmentId };
  const res = isEdit
    ? await api('PUT', '/api/admin/courses/' + editId, body)
    : await api('POST', '/api/admin/courses', body);

  if (!res.ok) {
    showMessage($('courseMessage'), res.data.message || 'Could not save course.', 'error');
    return;
  }

  showMessage($('courseMessage'), isEdit ? 'Course updated.' : 'Course added.', 'success');
  resetCourseForm();
  await loadCourses();
  populateSelects();
});

async function deleteCourse(id) {
  const course = courses.find((c) => c.id === id);
  if (!course) return;
  if (!confirm(`Delete course ${course.course_code}? Its assignments, schedules and attendance records will also be deleted.`)) return;

  const res = await api('DELETE', '/api/admin/courses/' + id);
  if (!res.ok) {
    showMessage($('courseMessage'), res.data.message || 'Could not delete course.', 'error');
    return;
  }

  showMessage($('courseMessage'), 'Course deleted.', 'success');
  await Promise.all([loadCourses(), loadLecturers(), loadSchedules(), loadRecords()]);
  await loadAssignments();
  populateSelects();
}

$('coursesTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  if (button.dataset.action === 'edit') startEditCourse(id);
  if (button.dataset.action === 'delete') deleteCourse(id);
});

// ============================================================
// Teachers (lecturers)
// ============================================================

async function loadLecturers() {
  const res = await api('GET', '/api/admin/lecturers');
  if (!res.ok) {
    $('lecturersTable').innerHTML = '<tr><td colspan="5" class="text-center text-muted">Could not load teachers.</td></tr>';
    return;
  }

  lecturers = res.data.lecturers;
  $('lecturerCount').textContent = lecturers.length;

  if (lecturers.length === 0) {
    $('lecturersTable').innerHTML = '<tr><td colspan="5" class="text-center text-muted">No teachers yet. Add one on the left.</td></tr>';
    return;
  }

  $('lecturersTable').innerHTML = lecturers.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(l.full_name)}</td>
      <td>${escapeHtml(l.username)}</td>
      <td>${l.courses ? escapeHtml(l.courses) : '<span class="muted">None</span>'}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-primary" data-action="edit" data-id="${l.id}">Edit</button>
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="delete" data-id="${l.id}">Delete</button>
      </td>
    </tr>`).join('');
}

function startEditLecturer(id) {
  const lecturer = lecturers.find((l) => l.id === id);
  if (!lecturer) return;

  $('lecturerEditId').value = lecturer.id;
  $('lecturerUsername').value = lecturer.username;
  $('lecturerFullName').value = lecturer.full_name;
  $('lecturerPassword').value = '';
  $('lecturerFormTitle').textContent = 'Edit Teacher';
  $('lecturerSubmitBtn').textContent = 'Save Changes';
  $('lecturerCancelBtn').hidden = false;
  $('lecturerPasswordHint').hidden = false;

  setFieldError('lecturerUsernameError', '');
  setFieldError('lecturerFullNameError', '');
  setFieldError('lecturerPasswordError', '');
  showMessage($('lecturerMessage'), '', '');
}

function resetLecturerForm() {
  $('lecturerForm').reset();
  $('lecturerEditId').value = '';
  $('lecturerFormTitle').textContent = 'Add Teacher';
  $('lecturerSubmitBtn').textContent = 'Add Teacher';
  $('lecturerCancelBtn').hidden = true;
  $('lecturerPasswordHint').hidden = true;
  setFieldError('lecturerUsernameError', '');
  setFieldError('lecturerFullNameError', '');
  setFieldError('lecturerPasswordError', '');
}

$('lecturerCancelBtn').addEventListener('click', () => {
  resetLecturerForm();
  showMessage($('lecturerMessage'), '', '');
});

$('lecturerForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const editId = $('lecturerEditId').value;
  const isEdit = Boolean(editId);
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
  if (!isEdit && !password) {
    setFieldError('lecturerPasswordError', 'Password is required.');
    valid = false;
  } else if (password && password.length < 6) {
    setFieldError('lecturerPasswordError', 'Password must be at least 6 characters.');
    valid = false;
  }
  if (!valid) return;

  const body = { username, full_name: fullName };
  if (password) body.password = password;

  const res = isEdit
    ? await api('PUT', '/api/admin/lecturers/' + editId, body)
    : await api('POST', '/api/admin/lecturers', body);

  if (!res.ok) {
    showMessage($('lecturerMessage'), res.data.message || 'Could not save teacher.', 'error');
    return;
  }

  showMessage($('lecturerMessage'), isEdit ? 'Teacher updated.' : 'Teacher added.', 'success');
  resetLecturerForm();
  await loadLecturers();
  populateSelects();
});

async function deleteLecturer(id) {
  const lecturer = lecturers.find((l) => l.id === id);
  if (!lecturer) return;
  if (!confirm(`Delete teacher ${lecturer.full_name}? Their assignments, schedules and attendance records will also be deleted.`)) return;

  const res = await api('DELETE', '/api/admin/lecturers/' + id);
  if (!res.ok) {
    showMessage($('lecturerMessage'), res.data.message || 'Could not delete teacher.', 'error');
    return;
  }

  showMessage($('lecturerMessage'), 'Teacher deleted.', 'success');
  if ($('lecturerEditId').value === String(id)) resetLecturerForm();
  await Promise.all([loadLecturers(), loadSchedules(), loadRecords()]);
  await loadAssignments();
  populateSelects();
}

$('lecturersTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  if (button.dataset.action === 'edit') startEditLecturer(id);
  if (button.dataset.action === 'delete') deleteLecturer(id);
});

// ============================================================
// Assignments
// ============================================================

async function loadAssignments() {
  const res = await api('GET', '/api/admin/assignments');
  if (!res.ok) {
    $('assignmentsTable').innerHTML = '<tr><td colspan="4" class="text-center text-muted">Could not load assignments.</td></tr>';
    return;
  }

  const assignments = res.data.assignments;
  if (assignments.length === 0) {
    $('assignmentsTable').innerHTML = '<tr><td colspan="4" class="text-center text-muted">No assignments yet.</td></tr>';
    return;
  }

  $('assignmentsTable').innerHTML = assignments.map((a, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(a.lecturer_name)}</td>
      <td>${escapeHtml(a.course_code)} - ${escapeHtml(a.course_name)}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="remove" data-id="${a.id}">Remove</button>
      </td>
    </tr>`).join('');
}

$('assignForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage($('assignMessage'), '', '');

  const lecturerId = Number($('assignLecturer').value);
  const courseId = Number($('assignCourse').value);

  if (!lecturerId || !courseId) {
    showMessage($('assignMessage'), 'Choose a teacher and a course.', 'error');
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
// Schedules
// ============================================================

async function loadSchedules() {
  const res = await api('GET', '/api/admin/schedules');
  if (!res.ok) {
    $('schedulesTable').innerHTML = '<tr><td colspan="9" class="text-center text-muted">Could not load schedules.</td></tr>';
    return;
  }

  schedules = res.data.schedules;
  $('scheduleCount').textContent = schedules.length;

  if (schedules.length === 0) {
    $('schedulesTable').innerHTML = '<tr><td colspan="9" class="text-center text-muted">No schedule entries yet.</td></tr>';
    return;
  }

  $('schedulesTable').innerHTML = schedules.map((s, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(s.day_of_week)}</td>
      <td>${formatTime(s.start_time)} - ${formatTime(s.end_time)}</td>
      <td>${escapeHtml(s.course_code)} - ${escapeHtml(s.course_name)}</td>
      <td>${escapeHtml(s.lecturer_name)}</td>
      <td>${escapeHtml(s.section)}</td>
      <td>${escapeHtml(s.class_type)}</td>
      <td>${s.room ? escapeHtml(s.room) : '-'}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="delete" data-id="${s.id}">Delete</button>
      </td>
    </tr>`).join('');
}

$('scheduleForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage($('scheduleMessage'), '', '');

  const body = {
    lecturer_id: Number($('scheduleLecturer').value) || null,
    course_id: Number($('scheduleCourse').value) || null,
    section: $('scheduleSection').value,
    class_type: $('scheduleClassType').value,
    day_of_week: $('scheduleDay').value,
    start_time: $('scheduleStart').value,
    end_time: $('scheduleEnd').value,
    room: $('scheduleRoom').value.trim()
  };

  if (!body.lecturer_id || !body.course_id || !body.section || !body.class_type || !body.day_of_week || !body.start_time || !body.end_time) {
    showMessage($('scheduleMessage'), 'Fill in all the schedule fields.', 'error');
    return;
  }

  const res = await api('POST', '/api/admin/schedules', body);
  if (!res.ok) {
    showMessage($('scheduleMessage'), res.data.message || 'Could not add schedule.', 'error');
    return;
  }

  showMessage($('scheduleMessage'), 'Schedule added.', 'success');
  $('scheduleForm').reset();
  await loadSchedules();
});

$('schedulesTable').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action="delete"]');
  if (!button) return;
  if (!confirm('Delete this schedule entry?')) return;

  const res = await api('DELETE', '/api/admin/schedules/' + button.dataset.id);
  if (!res.ok) {
    showMessage($('scheduleMessage'), res.data.message || 'Could not delete schedule.', 'error');
    return;
  }

  showMessage($('scheduleMessage'), 'Schedule deleted.', 'success');
  await loadSchedules();
});

$('generateSchedulesBtn').addEventListener('click', async () => {
  showMessage($('generateMessage'), '', '');
  if (!confirm('Generate a timetable for every assigned course that has none?')) return;

  $('generateSchedulesBtn').disabled = true;
  const res = await api('POST', '/api/admin/schedules/generate');
  $('generateSchedulesBtn').disabled = false;

  if (!res.ok) {
    showMessage($('generateMessage'), res.data.message || 'Could not generate schedules.', 'error');
    return;
  }

  showMessage(
    $('generateMessage'),
    `Created ${res.data.created} entries (${res.data.skipped} already existed or had no free slot).`,
    'success'
  );
  await loadSchedules();
});

// ============================================================
// Attendance records
// ============================================================

async function loadRecords() {
  const res = await api('GET', '/api/admin/attendance');
  if (!res.ok) {
    $('recordsTable').innerHTML = '<tr><td colspan="10" class="text-center text-muted">Could not load records.</td></tr>';
    return;
  }

  records = res.data.records;
  $('recordCount').textContent = records.length;

  if (records.length === 0) {
    $('recordsTable').innerHTML = '<tr><td colspan="10" class="text-center text-muted">No attendance saved yet.</td></tr>';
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
        <button type="button" class="btn btn-sm btn-outline-primary" data-action="export"
                data-course="${r.course_id}" data-lecturer="${r.lecturer_id}"
                data-section="${escapeHtml(r.section)}" data-type="${escapeHtml(r.class_type)}"
                data-date="${escapeHtml(r.date)}">Export</button>
      </td>
    </tr>`).join('');
}

function sessionExportUrl(button) {
  const params = new URLSearchParams({
    course_id: button.dataset.course,
    section: button.dataset.section,
    class_type: button.dataset.type,
    date: button.dataset.date,
    lecturer_id: button.dataset.lecturer
  });
  return '/api/admin/attendance/export?' + params.toString();
}

$('recordsTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action="export"]');
  if (!button) return;
  // Attachment response, so the page stays where it is.
  window.location.href = sessionExportUrl(button);
});

// ============================================================
// Full attendance sheet export
// ============================================================

$('sheetForm').addEventListener('submit', (event) => {
  event.preventDefault();
  showMessage($('sheetMessage'), '', '');

  const courseId = Number($('sheetCourse').value);
  const section = $('sheetSection').value;
  const lecturerId = Number($('sheetLecturer').value) || '';

  if (!courseId || !section) {
    showMessage($('sheetMessage'), 'Choose a course and a section.', 'error');
    return;
  }

  const params = new URLSearchParams({ course_id: courseId, section });
  if (lecturerId) params.set('lecturer_id', lecturerId);

  window.location.href = '/api/admin/attendance/export/sheet?' + params.toString();
});

// ============================================================
// Reports
// ============================================================

function reportParams() {
  const params = new URLSearchParams();
  const fields = [
    ['course_id', $('reportCourse').value],
    ['department', $('reportDepartment').value],
    ['student_id', $('reportStudent').value],
    ['section', $('reportSection').value],
    ['class_type', $('reportClassType').value],
    ['status', $('reportStatus').value],
    ['date_from', $('reportFrom').value],
    ['date_to', $('reportTo').value]
  ];
  fields.forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return params;
}

$('reportForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage($('reportMessage'), '', '');
  $('reportTotals').innerHTML = '';
  $('reportTable').innerHTML = '<tr><td colspan="10" class="text-center text-muted">Loading...</td></tr>';

  const res = await api('GET', '/api/admin/reports?' + reportParams().toString());
  if (!res.ok) {
    showMessage($('reportMessage'), res.data.message || 'Could not build the report.', 'error');
    $('reportTable').innerHTML = '<tr><td colspan="10" class="text-center text-muted">No report.</td></tr>';
    return;
  }

  const { summary, totals, labels } = res.data;
  $('reportTotals').innerHTML = `
    <span class="badge text-bg-secondary">Entries: ${totals.total}</span>
    <span class="badge text-bg-success">Present: ${totals.present}</span>
    <span class="badge text-bg-danger">Absent: ${totals.absent}</span>
    <span class="badge text-bg-primary">Attendance: ${totals.percentage}%</span>`;

  if (labels.length) {
    showMessage($('reportMessage'), labels.join('  |  '), '');
  }

  if (summary.length === 0) {
    $('reportTable').innerHTML = '<tr><td colspan="10" class="text-center text-muted">No attendance matches these filters.</td></tr>';
    return;
  }

  $('reportTable').innerHTML = summary.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(r.student_code)}</td>
      <td>${escapeHtml(r.student_name)}</td>
      <td>${escapeHtml(r.section)}</td>
      <td>${escapeHtml(r.department)}</td>
      <td>${escapeHtml(r.course_code)} - ${escapeHtml(r.course_name)}</td>
      <td>${r.present_count}</td>
      <td>${r.absent_count}</td>
      <td>${r.total}</td>
      <td class="${r.percentage < 75 ? 'text-danger fw-bold' : 'text-success'}">${r.percentage}%</td>
    </tr>`).join('');
});

$('reportExportBtn').addEventListener('click', () => {
  window.location.href = '/api/admin/reports/export?' + reportParams().toString();
});
