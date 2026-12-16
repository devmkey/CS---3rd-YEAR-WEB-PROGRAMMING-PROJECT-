// projector.js
// Big classroom display for an active QR attendance session.
// Shows class details and counts only - never student information.

const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(window.location.search);
const sessionId = Number(params.get('session'));

let sessionSeconds = 0;
let tokenSeconds = 0;

function formatDate(value) {
  const [year, month, day] = String(value).split('-');
  return `${day}/${month}/${year}`;
}

function formatCountdown(total) {
  const safe = Math.max(0, Math.floor(total));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

function renderCountdowns() {
  $('projectorTimer').textContent = formatCountdown(sessionSeconds);
  $('projectorRefresh').textContent = Math.max(0, tokenSeconds);
}

function showError(message) {
  $('projectorError').textContent = message;
  $('projectorError').classList.remove('d-none');
}

function applyState(data) {
  const s = data.session;
  sessionSeconds = s.seconds_remaining;
  tokenSeconds = s.token_seconds_remaining;

  $('projectorCourse').textContent = `${s.course_code} - ${s.course_name}`;
  $('projectorMeta').textContent = `${s.section} \u00b7 ${s.class_type} \u00b7 ${formatDate(s.date)}`;
  $('projectorPresent').textContent = s.present_count;
  $('projectorTotal').textContent = s.total_students;

  const percentage = s.total_students ? Math.round((s.present_count / s.total_students) * 100) : 0;
  $('projectorProgressBar').style.width = percentage + '%';
  $('projectorProgress').setAttribute('aria-valuenow', String(percentage));

  const badge = $('projectorStatus');
  if (s.status === 'active') {
    badge.textContent = 'Live';
    badge.className = 'badge badge-status-active';
  } else if (s.status === 'expired') {
    badge.textContent = 'Expired';
    badge.className = 'badge badge-status-expired';
  } else {
    badge.textContent = 'Ended';
    badge.className = 'badge badge-status-closed';
  }

  if (s.status === 'active' && data.qr_svg) {
    $('projectorQr').innerHTML = data.qr_svg;
    $('projectorQrHint').textContent = 'Scan with ARU SAMS \u00b7 Code refreshes every 30 seconds';
  } else {
    $('projectorQr').innerHTML = `<div class="projector-qr-placeholder">${s.status === 'closed' ? 'Session ended' : 'Session expired'}</div>`;
    $('projectorQrHint').textContent =
      s.status === 'closed' ? 'This attendance session is closed.' : 'This attendance session has expired.';
  }

  renderCountdowns();
}

async function poll() {
  try {
    const response = await fetch('/api/lecturer/qr/sessions/' + sessionId);
    if (response.status === 401) {
      window.location.href = '/login.html';
      return;
    }

    const data = await response.json().catch(() => ({}));
    if (response.status === 403) {
      showError('This display is only available to teachers.');
      return;
    }
    if (!response.ok || !data.ok) {
      showError(data.message || 'Could not load this session.');
      return;
    }

    $('projectorError').classList.add('d-none');
    applyState(data);
  } catch (err) {
    showError('Cannot reach the server. Is it running?');
  }
}

(async function init() {
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    showError('No session selected. Open this page from the teacher dashboard.');
    return;
  }

  try {
    const response = await fetch('/api/me');
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.user) {
      window.location.href = '/login.html';
      return;
    }
    if (data.user.role !== 'lecturer') {
      showError('This display is only available to teachers.');
      return;
    }
  } catch (err) {
    showError('Cannot reach the server. Is it running?');
    return;
  }

  await poll();
  setInterval(poll, 3000);
  setInterval(() => {
    if (sessionSeconds > 0) sessionSeconds--;
    if (tokenSeconds > 0) tokenSeconds--;
    renderCountdowns();
  }, 1000);
})();
