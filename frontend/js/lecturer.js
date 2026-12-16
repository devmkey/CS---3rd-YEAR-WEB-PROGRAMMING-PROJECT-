// lecturer.js
// Teacher dashboard: attendance entry, weekly schedule, saved records,
// Excel exports and customized reports.

const $ = (id) => document.getElementById(id);

let myCourses = [];
let recordRows = [];

// QR session state (see the QR section at the bottom).
let qrSession = null;
let qrSessionSeconds = 0;
let qrTokenSeconds = 0;
let qrPollTimer = null;
let qrTickTimer = null;

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function formatDate(value) {
  const [year, month, day] = String(value).split('-');
  return `${day}/${month}/${year}`;
}

function formatTime(value) {
  return String(value || '').slice(0, 5);
}

function setFieldError(id, text) {
  $(id).textContent = text || '';
}

function showMessage(element, text, type) {
  element.textContent = text || '';
  element.className = 'form-message text-start ' + (type || '');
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

function fillSelect(select, placeholder, items, valueFn, labelFn) {
  const current = select.value;
  select.innerHTML =
    `<option value="">${escapeHtml(placeholder)}</option>` +
    items.map((item) => `<option value="${valueFn(item)}">${escapeHtml(labelFn(item))}</option>`).join('');
  select.value = current;
}

// ---------- session guard ----------
(async function init() {
  const res = await api('GET', '/api/me');
  if (!res.ok || !res.data.user) {
    window.location.href = '/login.html';
    return;
  }
  if (res.data.user.role !== 'lecturer') {
    window.location.href = res.data.user.role === 'student' ? '/student.html' : '/admin.html';
    return;
  }

  $('lecturerName').textContent = res.data.user.fullName;

  $('dateInput').value = todayISO();
  $('dateInput').max = todayISO();
  $('qrDateInput').value = todayISO();
  $('qrDateInput').max = todayISO();

  await loadCourses();
  await Promise.all([loadSchedules(), loadRecords()]);
  await loadActiveQrSession();
})();

$('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});

// ---------- sidebar drawer + tabs ----------
(function initTeacherNav() {
  const sidebar = $('teacherSidebar');
  const toggle = $('teacherToggleBtn');
  const closeBtn = $('teacherCloseBtn');
  const backdrop = $('teacherBackdrop');

  const setOpen = (open) => {
    sidebar.classList.toggle('is-open', open);
    document.body.classList.toggle('sidebar-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };

  toggle.addEventListener('click', () => setOpen(!sidebar.classList.contains('is-open')));
  closeBtn.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });

  document.querySelectorAll('.side-link[data-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.side-link[data-tab]').forEach((item) => {
        item.classList.toggle('active', item === tab);
      });
      document.querySelectorAll('.panel').forEach((panel) => {
        panel.hidden = panel.id !== 'panel-' + tab.dataset.tab;
      });
      setOpen(false);
    });
  });
})();

// ---------- assigned courses ----------
async function loadCourses() {
  const res = await api('GET', '/api/lecturer/courses');
  if (!res.ok) {
    $('courseSelect').innerHTML = '<option value="">Could not load courses</option>';
    return;
  }

  myCourses = res.data.courses;

  if (myCourses.length === 0) {
    $('courseSelect').innerHTML = '<option value="">No courses assigned yet</option>';
  } else {
    $('courseSelect').innerHTML =
      '<option value="">Select course</option>' +
      myCourses
        .map((c) => `<option value="${c.id}">${escapeHtml(c.course_code)} - ${escapeHtml(c.course_name)}</option>`)
        .join('');
  }

  const labelless = (c) => `${c.course_code} - ${c.course_name}`;
  fillSelect($('scheduleCourse'), 'Select course', myCourses, (c) => c.id, labelless);
  fillSelect($('sheetCourse'), 'Select course', myCourses, (c) => c.id, labelless);
  fillSelect($('reportCourse'), 'All my courses', myCourses, (c) => c.id, labelless);
  fillSelect($('qrCourseSelect'), 'Select course', myCourses, (c) => c.id, labelless);
  fillSelect($('recordsCourseFilter'), 'All courses', myCourses, (c) => c.id, labelless);
}

// ---------- start attendance ----------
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

// ---------- schedule ----------
async function loadSchedules() {
  const res = await api('GET', '/api/lecturer/schedules');
  if (!res.ok) {
    $('schedulesTable').innerHTML = '<tr><td colspan="8" class="text-center text-muted">Could not load your schedule.</td></tr>';
    return;
  }

  const schedules = res.data.schedules;
  $('scheduleCount').textContent = schedules.length;

  if (schedules.length === 0) {
    $('schedulesTable').innerHTML = '<tr><td colspan="8" class="text-center text-muted">No classes in your timetable yet.</td></tr>';
    return;
  }

  $('schedulesTable').innerHTML = schedules.map((s, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(s.day_of_week)}</td>
      <td>${formatTime(s.start_time)} - ${formatTime(s.end_time)}</td>
      <td>${escapeHtml(s.course_code)} - ${escapeHtml(s.course_name)}</td>
      <td>${escapeHtml(s.section)}</td>
      <td>${escapeHtml(s.class_type)}</td>
      <td>${s.room ? escapeHtml(s.room) : '-'}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-primary" data-action="take"
                data-course="${s.course_id}" data-section="${escapeHtml(s.section)}"
                data-type="${escapeHtml(s.class_type)}">Take Attendance</button>
        <button type="button" class="btn btn-sm btn-outline-danger" data-action="delete" data-id="${s.id}">Delete</button>
      </td>
    </tr>`).join('');
}

$('scheduleForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage($('scheduleMessage'), '', '');

  const body = {
    course_id: Number($('scheduleCourse').value) || null,
    section: $('scheduleSection').value,
    class_type: $('scheduleClassType').value,
    day_of_week: $('scheduleDay').value,
    start_time: $('scheduleStart').value,
    end_time: $('scheduleEnd').value,
    room: $('scheduleRoom').value.trim()
  };

  if (!body.course_id || !body.section || !body.class_type || !body.day_of_week || !body.start_time || !body.end_time) {
    showMessage($('scheduleMessage'), 'Fill in all the schedule fields.', 'error');
    return;
  }

  const res = await api('POST', '/api/lecturer/schedules', body);
  if (!res.ok) {
    showMessage($('scheduleMessage'), res.data.message || 'Could not add the schedule.', 'error');
    return;
  }

  showMessage($('scheduleMessage'), 'Schedule added.', 'success');
  $('scheduleForm').reset();
  await loadSchedules();
});

$('schedulesTable').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  if (button.dataset.action === 'take') {
    $('courseSelect').value = button.dataset.course;
    $('sectionSelect').value = button.dataset.section;
    $('classTypeSelect').value = button.dataset.type;
    $('dateInput').value = todayISO();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  if (button.dataset.action === 'delete') {
    if (!confirm('Delete this schedule entry?')) return;
    const res = await api('DELETE', '/api/lecturer/schedules/' + button.dataset.id);
    if (!res.ok) {
      showMessage($('scheduleMessage'), res.data.message || 'Could not delete the schedule.', 'error');
      return;
    }
    showMessage($('scheduleMessage'), 'Schedule deleted.', 'success');
    await loadSchedules();
  }
});

// ---------- my saved records ----------
async function loadRecords() {
  const res = await api('GET', '/api/lecturer/attendance');
  if (!res.ok) {
    $('recordsTable').innerHTML = '<tr><td colspan="9" class="text-center text-muted">Could not load records.</td></tr>';
    return;
  }

  recordRows = res.data.records;
  renderRecords();
}

// Filters the saved records table by course, section and exact date.
function renderRecords() {
  const course = $('recordsCourseFilter').value;
  const section = $('recordsSectionFilter').value;
  const date = $('recordsDateFilter').value;

  const filtered = recordRows.filter((r) =>
    (!course || String(r.course_id) === course) &&
    (!section || r.section === section) &&
    (!date || r.date === date)
  );

  $('recordCount').textContent = filtered.length;

  if (recordRows.length === 0) {
    $('recordsTable').innerHTML = '<tr><td colspan="9" class="text-center text-muted">Nothing saved yet.</td></tr>';
    return;
  }

  if (filtered.length === 0) {
    $('recordsTable').innerHTML = '<tr><td colspan="9" class="text-center text-muted">No records match these filters.</td></tr>';
    return;
  }

  $('recordsTable').innerHTML = filtered.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${formatDate(r.date)}</td>
      <td>${escapeHtml(r.course_code)} - ${escapeHtml(r.course_name)}</td>
      <td>${escapeHtml(r.section)}</td>
      <td>${escapeHtml(r.class_type)}</td>
      <td>${r.present_count}</td>
      <td>${r.absent_count}</td>
      <td>${r.total_students}</td>
      <td class="actions">
        <button type="button" class="btn btn-sm btn-outline-primary" data-action="edit"
                data-course="${r.course_id}" data-section="${escapeHtml(r.section)}"
                data-type="${escapeHtml(r.class_type)}" data-date="${escapeHtml(r.date)}">Edit</button>
        <button type="button" class="btn btn-sm btn-outline-success" data-action="export"
                data-course="${r.course_id}" data-section="${escapeHtml(r.section)}"
                data-type="${escapeHtml(r.class_type)}" data-date="${escapeHtml(r.date)}">Export</button>
      </td>
    </tr>`).join('');
}

$('recordsCourseFilter').addEventListener('change', renderRecords);
$('recordsSectionFilter').addEventListener('change', renderRecords);
$('recordsDateFilter').addEventListener('change', renderRecords);
$('recordsClearFilters').addEventListener('click', () => {
  $('recordsCourseFilter').value = '';
  $('recordsSectionFilter').value = '';
  $('recordsDateFilter').value = '';
  renderRecords();
});

$('recordsTable').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  if (button.dataset.action === 'edit') {
    const params = new URLSearchParams({
      course_id: button.dataset.course,
      section: button.dataset.section,
      class_type: button.dataset.type,
      date: button.dataset.date
    });
    window.location.href = '/attendance.html?' + params.toString();
    return;
  }

  if (button.dataset.action === 'export') {
    const params = new URLSearchParams({
      course_id: button.dataset.course,
      section: button.dataset.section,
      class_type: button.dataset.type,
      date: button.dataset.date
    });
    window.location.href = '/api/lecturer/attendance/export/session?' + params.toString();
  }
});

// ---------- full sheet export ----------
$('sheetForm').addEventListener('submit', (event) => {
  event.preventDefault();
  showMessage($('sheetMessage'), '', '');

  const courseId = Number($('sheetCourse').value);
  const section = $('sheetSection').value;

  if (!courseId || !section) {
    showMessage($('sheetMessage'), 'Choose a course and a section.', 'error');
    return;
  }

  const params = new URLSearchParams({ course_id: courseId, section });
  window.location.href = '/api/lecturer/attendance/export/sheet?' + params.toString();
});

// ---------- reports ----------
function reportParams() {
  const params = new URLSearchParams();
  const fields = [
    ['course_id', $('reportCourse').value],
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

  const res = await api('GET', '/api/lecturer/reports?' + reportParams().toString());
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
  window.location.href = '/api/lecturer/reports/export?' + reportParams().toString();
});

// ============================================================
// QR attendance
// ============================================================

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function setQrStatus(status) {
  const badge = $('qrStatusBadge');
  const labels = { active: 'Live', expired: 'Expired', closed: 'Ended' };
  const variants = {
    active: 'badge-status-active',
    expired: 'badge-status-expired',
    closed: 'badge-status-closed'
  };

  badge.textContent = labels[status] || 'No session';
  badge.className = 'badge ' + (variants[status] || 'text-bg-secondary');
}

function updateQrCountdowns() {
  $('qrCountdown').textContent = formatCountdown(qrSessionSeconds);
  $('qrTokenCountdown').textContent = Math.max(0, qrTokenSeconds);
}

function startQrTimers() {
  if (!qrPollTimer) qrPollTimer = setInterval(refreshQrSession, 3000);
  if (!qrTickTimer) {
    qrTickTimer = setInterval(() => {
      if (qrSessionSeconds > 0) qrSessionSeconds--;
      if (qrTokenSeconds > 0) qrTokenSeconds--;
      updateQrCountdowns();
    }, 1000);
  }
}

function applyQrState(data) {
  const s = data.session;
  qrSession = s;
  qrSessionSeconds = s.seconds_remaining;
  qrTokenSeconds = s.token_seconds_remaining;

  $('qrEmptyState').hidden = true;
  $('qrSessionView').hidden = false;
  $('qrCourseName').textContent = `${s.course_code} - ${s.course_name}`;
  $('qrSectionLabel').textContent = s.section;
  $('qrClassTypeLabel').textContent = s.class_type;
  $('qrDateLabel').textContent = formatDate(s.date);
  $('qrPresentCount').textContent = s.present_count;
  $('qrTotalCount').textContent = s.total_students;

  const percentage = s.total_students ? Math.round((s.present_count / s.total_students) * 100) : 0;
  $('qrProgressBar').style.width = percentage + '%';
  $('qrProgress').setAttribute('aria-valuenow', String(percentage));

  setQrStatus(s.status);

  if (s.status === 'active' && data.qr_svg) {
    $('qrCode').innerHTML = data.qr_svg;
  } else {
    $('qrCode').innerHTML = '<span class="text-muted small">Session not active</span>';
  }

  updateQrCountdowns();
  startQrTimers();
}

async function loadActiveQrSession() {
  const res = await api('GET', '/api/lecturer/qr/sessions/active');
  if (!res.ok || !res.data.session) return;
  applyQrState(res.data);
}

async function refreshQrSession() {
  if (!qrSession || document.hidden) return;

  const res = await api('GET', '/api/lecturer/qr/sessions/' + qrSession.id);
  if (!res.ok) return;

  // Closed from another tab: refresh the records once.
  if (res.data.session.status === 'closed' && qrSession.status !== 'closed') {
    resetQrView();
    await loadRecords();
    return;
  }

  applyQrState(res.data);
}

function resetQrView() {
  clearInterval(qrPollTimer);
  clearInterval(qrTickTimer);
  qrPollTimer = null;
  qrTickTimer = null;
  qrSession = null;

  $('qrSessionView').hidden = true;
  $('qrEmptyState').hidden = false;
  $('qrCode').innerHTML = '';
  setQrStatus('none');
}

$('qrStartForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  ['qrCourseError', 'qrSectionError', 'qrClassTypeError', 'qrDateError'].forEach((id) => setFieldError(id, ''));
  showMessage($('qrMessage'), '', '');

  const courseId = Number($('qrCourseSelect').value);
  const section = $('qrSectionSelect').value;
  const classType = $('qrClassTypeSelect').value;
  const date = $('qrDateInput').value;

  let valid = true;
  if (!courseId) {
    setFieldError('qrCourseError', myCourses.length ? 'Choose a course.' : 'No courses are assigned to you yet.');
    valid = false;
  }
  if (!section) {
    setFieldError('qrSectionError', 'Choose a section.');
    valid = false;
  }
  if (!classType) {
    setFieldError('qrClassTypeError', 'Choose lecture or laboratory.');
    valid = false;
  }
  if (!date) {
    setFieldError('qrDateError', 'Choose a date.');
    valid = false;
  } else if (date > todayISO()) {
    setFieldError('qrDateError', 'QR attendance cannot be started for a future date.');
    valid = false;
  }
  if (!valid) return;

  $('qrStartBtn').disabled = true;
  const res = await api('POST', '/api/lecturer/qr/sessions', {
    course_id: courseId,
    section,
    class_type: classType,
    date
  });
  $('qrStartBtn').disabled = false;

  if (!res.ok) {
    showMessage($('qrMessage'), res.data.message || 'Could not start the QR session.', 'error');
    return;
  }

  if (res.data.session.status === 'expired') {
    showMessage($('qrMessage'), 'This class has an expired QR session. End it to save attendance.', 'error');
  } else {
    showMessage($('qrMessage'), 'QR session ready. Project the code for your students.', 'success');
  }
  applyQrState(res.data);
});

$('qrEndBtn').addEventListener('click', async () => {
  if (!qrSession) return;
  if (!confirm('End this QR session? Students who have not scanned will be marked Absent.')) return;

  $('qrEndBtn').disabled = true;
  const res = await api('POST', '/api/lecturer/qr/sessions/' + qrSession.id + '/close');
  $('qrEndBtn').disabled = false;

  if (!res.ok) {
    showMessage($('qrSessionMessage'), res.data.message || 'Could not end the session.', 'error');
    return;
  }

  resetQrView();
  showMessage($('qrMessage'), `Session closed: ${res.data.present} present, ${res.data.absent} absent.`, 'success');
  await loadRecords();
});

$('qrProjectorBtn').addEventListener('click', () => {
  if (!qrSession) return;
  window.open('projector.html?session=' + encodeURIComponent(qrSession.id), '_blank', 'noopener');
});
