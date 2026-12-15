// register.js
// Student self-registration: the student ID must already exist in the
// students table (added by the admin), then the student chooses a password.

const form = document.getElementById('registerForm');
const studentIdInput = document.getElementById('studentId');
const passwordInput = document.getElementById('password');
const confirmInput = document.getElementById('confirmPassword');
const studentIdError = document.getElementById('studentIdError');
const passwordError = document.getElementById('passwordError');
const confirmError = document.getElementById('confirmPasswordError');
const formMessage = document.getElementById('formMessage');
const registerBtn = document.getElementById('registerBtn');

function clearErrors() {
  studentIdError.textContent = '';
  passwordError.textContent = '';
  confirmError.textContent = '';
  formMessage.textContent = '';
  formMessage.className = 'form-message';
}

function showMessage(text, type) {
  formMessage.textContent = text;
  formMessage.className = 'form-message ' + (type || '');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearErrors();

  const studentId = studentIdInput.value.trim().toUpperCase();
  const password = passwordInput.value;
  const confirmPassword = confirmInput.value;

  let valid = true;
  if (!studentId) {
    studentIdError.textContent = 'Student ID is required.';
    valid = false;
  } else if (!/^[A-Z0-9\/-]{2,20}$/.test(studentId)) {
    studentIdError.textContent = 'Use 2-20 letters, numbers, slashes or dashes.';
    valid = false;
  }
  if (!password) {
    passwordError.textContent = 'Password is required.';
    valid = false;
  } else if (password.length < 6) {
    passwordError.textContent = 'Password must be at least 6 characters.';
    valid = false;
  }
  if (password !== confirmPassword) {
    confirmError.textContent = 'Passwords do not match.';
    valid = false;
  }
  if (!valid) return;

  registerBtn.disabled = true;
  registerBtn.textContent = 'Creating...';

  try {
    const response = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_id: studentId, password, confirm_password: confirmPassword })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      showMessage(data.message || 'Registration failed. Please try again.', 'error');
      return;
    }

    form.reset();
    showMessage('Account created. You can now log in.', 'success');
    setTimeout(() => {
      window.location.href = '/login.html';
    }, 1200);
  } catch (err) {
    console.error(err);
    showMessage('Cannot reach the server. Is it running?', 'error');
  } finally {
    registerBtn.disabled = false;
    registerBtn.textContent = 'Create Account';
  }
});
