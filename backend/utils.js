// utils.js
// Small shared constants and validators used by the route modules.

const SECTIONS = ['Section 1', 'Section 2'];
const CLASS_TYPES = ['Lecture', 'Laboratory'];
const STATUSES = ['Present', 'Absent'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function clean(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function positiveId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function formatDateDMY(value) {
  const [year, month, day] = String(value).split('-');
  return `${day}/${month}/${year}`;
}

module.exports = {
  SECTIONS,
  CLASS_TYPES,
  STATUSES,
  DAYS,
  clean,
  positiveId,
  isValidDate,
  isValidTime,
  todayISO,
  formatDateDMY
};
