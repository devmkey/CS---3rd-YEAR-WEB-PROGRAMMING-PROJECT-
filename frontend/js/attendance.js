// attendance.js
// Attendance page: reads the selected class from the URL, lists the students
// of that section, lets the lecturer mark each one Present or Absent and
// saves the result to MySQL.

const $ = (id) => document.getElementById(id);

const SECTIONS = ['Section 1', 'Section 2'];
const CLASS_TYPES = ['Lecture', 'Laboratory'];

const params = new URLSearchParams(window.location.search);
const courseId = Number(params.get('course_id'));
const section = params.get('section') || '';
const classType = params.get('class_type') || '';
const date = params.get('date') || '';

let students = [];

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

function formatDate(value) {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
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

async function api(method, url) {
  const response = await fetch(url, { method });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok && data.ok === true, status: response.status, data };
}

// ---------- session guard + page setup ----------
(async function init() {
  const me = await api('GET', '/api/me');
  if (!me.ok || !me.data.user) {
    window.location.href = '/login.html';
    return;
  }
  if (me.data.user.role !== 'lecturer') {
    window.location.href = '/admin.html';
    return;
  }

  $('lecturerName').textContent = me.data.user.fullName;

  // The URL must contain a valid class selection.
  if (
    !Number.isInteger(courseId) ||
    courseId <= 0 ||
    !SECTIONS.includes(section) ||
    !CLASS_TYPES.includes(classType) ||
    !isValidDate(date) ||
    date > todayISO()
  ) {
    window.location.href = '/lecturer.html';
    return;
  }

  // The course must be assigned to this lecturer.
  const courses = await api('GET', '/api/lecturer/courses');
  const course = courses.ok ? courses.data.courses.find((c) => c.id === courseId) : null;
  if (!course) {
    window.location.href = '/lecturer.html';
    return;
  }

  $('infoCourse').textContent = `${course.course_code} - ${course.course_name}`;
  $('infoSection').textContent = section;
  $('infoClassType').textContent = classType;
  $('infoDate').textContent = formatDate(date);

  await loadStudents();
})();

$('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});

// ---------- students ----------
async function loadStudents() {
  const table = $('studentsTable');
  const res = await api('GET', '/api/lecturer/students?section=' + encodeURIComponent(section));

  if (!res.ok) {
    table.innerHTML = '<tr><td colspan="5" class="empty">Could not load students.</td></tr>';
    return;
  }

  const loaded = res.data.students;

  if (loaded.length === 0) {
    table.innerHTML = '<tr><td colspan="5" class="empty">No students in this section yet.</td></tr>';
    return;
  }

  students = loaded;

  table.innerHTML = students.map((s, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${escapeHtml(s.student_id)}</td>
      <td>${escapeHtml(s.full_name)}</td>
      <td>${escapeHtml(s.department)}</td>
      <td>
        <div class="attendance-options">
          <label class="choice present">
            <input type="radio" name="student-${s.id}" value="Present" />
            <span>Present</span>
          </label>
          <label class="choice absent">
            <input type="radio" name="student-${s.id}" value="Absent" />
            <span>Absent</span>
          </label>
        </div>
      </td>
    </tr>`).join('');

  updateCounts();
}

function updateCounts() {
  const checked = Array.from(document.querySelectorAll('#studentsTable input[type="radio"]:checked'));
  const present = checked.filter((input) => input.value === 'Present').length;
  const absent = checked.filter((input) => input.value === 'Absent').length;

  $('presentCount').textContent = present;
  $('absentCount').textContent = absent;
}

$('studentsTable').addEventListener('change', (event) => {
  if (event.target.matches('input[type="radio"]')) {
    updateCounts();
  }
});

// ---------- save ----------
$('saveBtn').addEventListener('click', async () => {
  const message = $('pageMessage');
  const saveBtn = $('saveBtn');

  message.textContent = '';
  message.className = 'form-message';

  const entries = [];
  let unmarked = 0;

  for (const student of students) {
    const checked = document.querySelector(`input[name="student-${student.id}"]:checked`);
    if (!checked) {
      unmarked++;
      continue;
    }
    entries.push({ student_id: student.id, status: checked.value });
  }

  if (students.length === 0) {
    message.textContent = 'There are no students to save.';
    message.className = 'form-message error';
    return;
  }

  if (unmarked > 0) {
    message.textContent = `Mark every student first. ${unmarked} still unmarked.`;
    message.className = 'form-message error';
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving...';

  try {
    const response = await fetch('/api/lecturer/attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        course_id: courseId,
        section,
        class_type: classType,
        date,
        entries
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      message.textContent = data.message || 'Could not save attendance.';
      message.className = 'form-message error';
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Attendance';
      return;
    }

    message.textContent = `Attendance saved successfully for ${data.saved} student(s).`;
    message.className = 'form-message success';
    saveBtn.textContent = 'Saved';
  } catch (err) {
    console.error(err);
    message.textContent = 'Cannot reach the server. Is it running?';
    message.className = 'form-message error';
    saveBtn.disabled = false;
    saveBtn.textContent = 'Save Attendance';
  }
});
