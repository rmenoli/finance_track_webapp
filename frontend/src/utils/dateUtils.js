/**
 * Formats a Date object as a local YYYY-MM-DD string (without UTC conversion).
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
export function formatLocalDate(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns true if the given YYYY-MM-DD date string is strictly after today
 * in the user's local timezone.
 * @param {string} dateString - Date string in YYYY-MM-DD format
 * @param {Date} [now=new Date()] - Reference current date/time
 * @returns {boolean}
 */
export function isFutureDate(dateString, now = new Date()) {
  return dateString > formatLocalDate(now);
}
