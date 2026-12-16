// student.js
// Student dashboard: own attendance per subject and per session.

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function formatDate(value) {
  const [year, month, day] = String(value).split('-');
  return `${day}/${month}/${year}`;
}

async function api(method, url) {
  const response = await fetch(url, { method });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok && data.ok === true, status: response.status, data };
}

let courses = [];
let qrScanner = null;
let qrScanBusy = false;

// ---------- session guard ----------
(async function init() {
  const res = await api('GET', '/api/me');
  if (!res.ok || !res.data.user) {
    window.location.href = '/login.html';
    return;
  }
  if (res.data.user.role !== 'student') {
    window.location.href = res.data.user.role === 'admin' ? '/admin.html' : '/lecturer.html';
    return;
  }

  $('studentName').textContent = res.data.user.fullName;

  // A QR scanned with the phone camera can open student.html#qr=TOKEN.
  const hashToken = parseQrToken(window.location.hash);
  if (hashToken) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    await submitQrToken(hashToken);
  }

  await loadAttendance();
})();

$('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login.html';
});

// ---------- per-subject summary ----------
async function loadAttendance() {
  const res = await api('GET', '/api/student/attendance');

  if (!res.ok) {
    $('pageMessage').textContent = res.data.message || 'Could not load your attendance.';
    $('pageMessage').className = 'form-message text-start error';
    $('coursesTable').innerHTML = '<tr><td colspan="8" class="text-center text-muted">Could not load your attendance.</td></tr>';
    return;
  }

  courses = res.data.courses;
  const overall = res.data.overall;

  $('overallPercentage').textContent = overall.percentage + '%';
  $('overallPresent').textContent = overall.present;
  $('overallAbsent').textContent = overall.absent;
  $('overallTotal').textContent = overall.total;
  $('subjectCount').textContent = courses.length;

  if (courses.length === 0) {
    $('coursesTable').innerHTML = '<tr><td colspan="8" class="text-center text-muted">No attendance saved for you yet.</td></tr>';
    return;
  }

  $('coursesTable').innerHTML = courses.map((c, i) => {
    const color = c.percentage < 75 ? 'bg-danger' : c.percentage < 85 ? 'bg-warning' : 'bg-success';
    return `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(c.course_code)}</td>
        <td>${escapeHtml(c.course_name)}</td>
        <td>${c.present_count}</td>
        <td>${c.absent_count}</td>
        <td>${c.total}</td>
        <td>
          <div class="d-flex align-items-center gap-2 min-w-150">
            <div class="progress flex-grow-1" style="height: 8px;">
              <div class="progress-bar ${color}" style="width: ${c.percentage}%"></div>
            </div>
            <span class="small ${c.percentage < 75 ? 'text-danger fw-bold' : 'text-muted'}">${c.percentage}%</span>
          </div>
        </td>
        <td class="actions">
          <button type="button" class="btn btn-sm btn-outline-primary" data-action="details" data-id="${c.course_id}">View</button>
        </td>
      </tr>`;
  }).join('');
}

// ---------- session details ----------
$('coursesTable').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action="details"]');
  if (!button) return;

  const courseId = Number(button.dataset.id);
  const course = courses.find((c) => c.course_id === courseId);
  if (!course) return;

  const res = await api('GET', '/api/student/attendance/' + courseId);

  $('detailsCard').classList.remove('d-none');
  $('detailsTitle').textContent = `${course.course_code} - ${course.course_name}`;

  if (!res.ok) {
    $('detailsCount').textContent = '0';
    $('detailsTable').innerHTML = '<tr><td colspan="6" class="text-center text-muted">Could not load this subject.</td></tr>';
    return;
  }

  const records = res.data.records;
  $('detailsCount').textContent = records.length;

  if (records.length === 0) {
    $('detailsTable').innerHTML = '<tr><td colspan="6" class="text-center text-muted">No sessions saved.</td></tr>';
    return;
  }

  $('detailsTable').innerHTML = records.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${formatDate(r.date)}</td>
      <td>${escapeHtml(r.class_type)}</td>
      <td>${escapeHtml(r.section)}</td>
      <td><span class="badge ${r.status === 'Present' ? 'text-bg-success' : 'text-bg-danger'}">${escapeHtml(r.status)}</span></td>
      <td>${escapeHtml(r.lecturer_name)}</td>
    </tr>`).join('');

  $('detailsCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ============================================================
// QR attendance scanner
// ============================================================

// Accepts a full QR link (student.html#qr=TOKEN) or a raw token.
function parseQrToken(text) {
  const raw = String(text || '').trim();
  const match = raw.match(/#qr=([A-Za-z0-9_-]+)/) || raw.match(/[?&]qr=([A-Za-z0-9_-]+)/);
  if (match) return match[1];
  return /^[A-Za-z0-9_-]{16,80}$/.test(raw) ? raw : null;
}

function showScanError(text) {
  $('qrScanMessage').textContent = text;
  $('qrScanMessage').className = 'form-message text-start m-0 error';
  $('qrScanState').textContent = 'Error';
  $('qrScanState').className = 'badge text-bg-danger';
}

// Sends only the token: the student identity comes from the login session.
async function submitQrToken(token) {
  if (qrScanBusy) return false;
  qrScanBusy = true;
  $('qrScanState').textContent = 'Checking...';
  $('qrScanState').className = 'badge text-bg-secondary';

  try {
    const response = await fetch('/api/student/qr/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      showScanError(data.message || 'Could not record your attendance.');
      return false;
    }

    const course = data.course ? `${data.course.code} - ${data.course.name}` : 'this class';
    $('qrScanMessage').textContent = data.alreadyMarked
      ? `You are already marked Present for ${course}.`
      : `You are marked Present for ${course}.`;
    $('qrScanMessage').className = 'form-message text-start m-0 success';
    $('qrScanState').textContent = 'Present';
    $('qrScanState').className = 'badge text-bg-success';
    return true;
  } catch (err) {
    showScanError('Cannot reach the server. Is it running?');
    return false;
  } finally {
    qrScanBusy = false;
  }
}

async function stopScanner() {
  if (!qrScanner) return;
  const scanner = qrScanner;
  qrScanner = null;

  try { await scanner.stop(); } catch (err) { /* already stopped */ }
  try { scanner.clear(); } catch (err) { /* ignore */ }

  $('qrReader').hidden = true;
  $('qrScanStopBtn').classList.add('d-none');
  $('qrScanStartBtn').classList.remove('d-none');
}

async function startScanner() {
  if (qrScanner) return;

  if (typeof Html5Qrcode === 'undefined') {
    showScanError('The QR scanner library did not load. Reload the page and try again.');
    return;
  }

  $('qrReader').hidden = false;
  $('qrScanStartBtn').classList.add('d-none');
  $('qrScanStopBtn').classList.remove('d-none');
  $('qrScanState').textContent = 'Camera';
  $('qrScanState').className = 'badge text-bg-secondary';
  $('qrScanMessage').textContent = '';

  const scanner = new Html5Qrcode('qrReader');
  qrScanner = scanner;

  try {
    await scanner.start(
      { facingMode: 'environment' },
      {
        fps: 10,
        qrbox: (width, height) => {
          const size = Math.floor(Math.min(width, height) * 0.7);
          return { width: size, height: size };
        },
        experimentalFeatures: { useBarCodeDetectorIfSupported: true }
      },
      async (decodedText) => {
        const token = parseQrToken(decodedText);
        await stopScanner();
        if (!token) {
          showScanError('This QR code is not an ARU SAMS attendance code.');
          return;
        }
        if (await submitQrToken(token)) await loadAttendance();
      },
      () => { /* per-frame decode errors are normal */ }
    );
  } catch (err) {
    await stopScanner();
    const message = String((err && err.message) || err);
    if (/NotAllowed|Permission|denied/i.test(message)) {
      showScanError('Camera permission was denied. Allow camera access for this site and try again.');
    } else if (/NotFound|device not found|no camera/i.test(message)) {
      showScanError('No camera was found on this device.');
    } else {
      showScanError('Could not start the camera. On Android Chrome, open the site over HTTPS and allow camera access.');
    }
  }
}

$('qrScanStartBtn').addEventListener('click', startScanner);
$('qrScanStopBtn').addEventListener('click', () => {
  stopScanner();
});
