// Päivämäärät kokonaislukuina: päiviä 1.1.1970 (UTC) alkaen. Ei aikavyöhykkeitä.
const MS = 86400000;

export function dateOf(y, m, d) {
  return Math.round(Date.UTC(y, m - 1, d) / MS);
}

export function dayNum(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return dateOf(y, m, d);
}

export function iso(day) {
  return new Date(day * MS).toISOString().slice(0, 10);
}

export function ymd(day) {
  const t = new Date(day * MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function yearOf(day) {
  return ymd(day).y;
}

/** Vuoden päivä 1–366. */
export function doy(day) {
  return day - dateOf(yearOf(day), 1, 1) + 1;
}

export function daysInYear(y) {
  return dateOf(y + 1, 1, 1) - dateOf(y, 1, 1);
}

/** 'MM-DD' */
export function mmdd(day) {
  return iso(day).slice(5);
}

/** Suomalainen esitys d.m.yyyy */
export function fi(day) {
  if (day == null) return null;
  const { y, m, d } = ymd(day);
  return `${d}.${m}.${y}`;
}
