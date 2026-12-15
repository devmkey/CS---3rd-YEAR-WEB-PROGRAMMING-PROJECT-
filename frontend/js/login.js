// login.js
// Client-side validation + talking to the backend login API.

const form = document.getElementById('loginForm');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const usernameError = document.getElementById('usernameError');
const passwordError = document.getElementById('passwordError');
const formMessage = document.getElementById('formMessage');
const loginBtn = document.getElementById('loginBtn');

function clearErrors() {
  usernameError.textContent = '';
  passwordError.textContent = '';
  formMessage.textContent = '';
  formMessage.className = 'form-message';
}

function showMessage(text, type) {
  formMessage.textContent = text;
  formMessage.className = 'form-message ' + (type || '');
}

// Client-side validation (the server validates again).
function validate(username, password) {
  let valid = true;

  if (!username) {
    usernameError.textContent = 'Username is required.';
    valid = false;
  } else if (username.length > 50) {
    usernameError.textContent = 'Username is too long.';
    valid = false;
  }

  if (!password) {
    passwordError.textContent = 'Password is required.';
    valid = false;
  } else if (password.length > 100) {
    passwordError.textContent = 'Password is too long.';
    valid = false;
  }

  return valid;
}

function dashboardFor(role) {
  if (role === 'admin') return '/admin.html';
  if (role === 'student') return '/student.html';
  return '/lecturer.html';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearErrors();

  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (!validate(username, password)) {
    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = 'Logging in...';

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      showMessage(data.message || 'Login failed. Please try again.', 'error');
      return;
    }

    window.location.href = dashboardFor(data.user.role);
  } catch (err) {
    console.error(err);
    showMessage('Cannot reach the server. Is it running?', 'error');
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = 'Log in';
  }
});

// If a session already exists, go straight to the right dashboard.
(async function checkExistingSession() {
  try {
    const response = await fetch('/api/me');
    if (response.ok) {
      const data = await response.json();
      if (data.ok && data.user) {
        window.location.href = dashboardFor(data.user.role);
      }
    }
  } catch (err) {
    // Not logged in or server offline - the form stays visible.
  }
})();
