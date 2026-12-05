// lecturer.js
// Lecturer dashboard: load assigned courses, validate the class selection,
// then open the attendance page for that class.

const $ = (id) => document.getElementById(id);

let myCourses = [];

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function setFieldError(id, text) {
  $(id).textContent = text || '';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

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

// ---------- session guard ----------
(async function init() {
  const res = await api('GET', '/api/me');
  if (!res.ok || !res.data.user) {
    window.location.href = '/login.html';
    return;
  }
  if (res.data.user.role !== 'lecturer') {
    window.location.href = '/admin.html';
    return;
  }

  $('lecturerName').textContent = res.data.user.fullName;

  $('dateInput').value = todayISO();
  $('dateInput').max = todayISO();

  await Promise.all([loadCourses(), loadRecords()]);
})();

$('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});

// ---------- assigned courses ----------
async function loadCourses() {
  const res = await api('GET', '/api/lecturer/courses');
  const select = $('courseSelect');

  if (!res.ok) {
    select.innerHTML = '<option value="">Could not load courses</option>';
    return;
  }

  myCourses = res.data.courses;

  if (myCourses.length === 0) {
    select.innerHTML = '<option value="">No courses assigned yet</option>';
    return;
  }

  select.innerHTML =
    '<option value="">Select course</option>' +
    myCourses
      .map((c) => `<option value="${c.id}">${escapeHtml(c.course_code)} - ${escapeHtml(c.course_name)}</option>`)
      .join('');
}

// ---------- selection ----------
$('startForm').addEventListener('submit', (event) => {
  event.preventDefault();

  const courseId = $('courseSelect').value;
  const section = $('sectionSelect').value;
  const classType = $('classTypeSelect').value;
  const date = $('dateInput').value;

  setFieldError('courseError', '');
  setFieldError('sectionError', '');
  setFieldError('classTypeError', '');
  setFieldError('dateError', '');

  let valid = true;

  if (!courseId) {
    setFieldError('courseError', myCourses.length ? 'Choose a course.' : 'No courses are assigned to you yet.');
    valid = false;
  }
  if (!section) {
    setFieldError('sectionError', 'Choose a section.');
    valid = false;
  }
  if (!classType) {
    setFieldError('classTypeError', 'Choose lecture or laboratory.');
    valid = false;
  }
  if (!date) {
    setFieldError('dateError', 'Choose a date.');
    valid = false;
  } else if (date > todayISO()) {
    setFieldError('dateError', 'Attendance cannot be recorded for a future date.');
    valid = false;
  }

  if (!valid) return;

  const params = new URLSearchParams({
    course_id: courseId,
    section,
    class_type: classType,
    date
  });

  window.location.href = '/attendance.html?' + params.toString();
});

// ---------- my saved records ----------
function formatDate(value) {
  const [year, month, day] = String(value).split('-');
  return `${day}/${month}/${year}`;
}

async function loadRecords() {
  const res = await api('GET', '/api/lecturer/attendance');
  if (!res.ok) {
    $('recordsTable').innerHTML = '<tr><td colspan="8" class="empty">Could not load records.</td></tr>';
    return;
  }

  const records = res.data.records;
  $('recordCount').textContent = records.length;

  if (records.length === 0) {
    $('recordsTable').innerHTML = '<tr><td colspan="8" class="empty">Nothing saved yet.</td></tr>';
    return;
  }

  $('recordsTable').innerHTML = records.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${formatDate(r.date)}</td>
      <td>${escapeHtml(r.course_code)} - ${escapeHtml(r.course_name)}</td>
      <td>${escapeHtml(r.section)}</td>
      <td>${escapeHtml(r.class_type)}</td>
      <td>${r.present_count}</td>
      <td>${r.absent_count}</td>
      <td>${r.total_students}</td>
    </tr>`).join('');
}
