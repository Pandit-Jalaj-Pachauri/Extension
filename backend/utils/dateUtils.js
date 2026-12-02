/**
 * Date helpers using YYYY-MM-DD strings consistently.
 * When client passes explicit local date (YYYY-MM-DD), validate and honor it
 * so local-day boundaries match the user's browser timezone.
 */

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateString(str) {
  if (typeof str !== 'string' || !DATE_REGEX.test(str)) return false;
  const parsed = new Date(`${str}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(str);
}

function formatUTCDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayDateString(dateInput) {
  if (dateInput && isValidDateString(dateInput)) {
    return dateInput;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(dateStr, deltaDays) {
  const base = new Date(`${dateStr}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return formatUTCDate(base);
}

function getDateRange(endDateStr, daysCount) {
  const dates = [];
  for (let i = daysCount - 1; i >= 0; i -= 1) {
    dates.push(addDays(endDateStr, -i));
  }
  return dates;
}

function getDayName(dateStr) {
  const dt = new Date(`${dateStr}T00:00:00.000Z`);
  return dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

module.exports = {
  isValidDateString,
  formatUTCDate,
  getTodayDateString,
  addDays,
  getDateRange,
  getDayName
};
