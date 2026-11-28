/** Local YYYY-MM-DD date string offset by optional days (defaults to today). */
export function localDateOffset(days = 0) {
  const d = new Date(Date.now() + days * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Local YYYY-MM month string for current calendar month. */
export function currentYearMonth() {
  return localDateOffset(0).slice(0, 7);
}

/** Current fiscal / academic year label (e.g. "2026-2027"). */
export function currentFiscalYear() {
  const now = new Date();
  const startYr = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${startYr}-${startYr + 1}`;
}

/** Local YYYY-MM-DDTHH:mm string offset by optional days. */
export function localDateTimeOffset(days = 7, time = '23:59') {
  return `${localDateOffset(days)}T${time}`;
}
