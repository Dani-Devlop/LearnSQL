/* functions.js — توابع اسکالر T-SQL که در SQLite ثبت می‌شوند تا بدون ترجمهٔ متنی کار کنند:
   GETDATE, SYSDATETIME, LEN, ISNULL, DATEADD, DATEDIFF, DATEPART, YEAR/MONTH/DAY,
   TSQLLIKE (پشتیبانی wildcard های T-SQL شامل [charlist]) و SCOPE_IDENTITY (با ctx). */

import { t } from './i18n.js';

export function pad2(n) { return String(n).padStart(2, '0'); }

export function parseDate(s) {
  if (s == null) return null;
  const str = String(s).trim();
  let m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/);
  if (!m) m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2}):(\d{1,2}))?/);
  if (!m) return null;
  const d = new Date(
    parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10),
    m[4] ? parseInt(m[4], 10) : 0, m[5] ? parseInt(m[5], 10) : 0, m[6] ? parseInt(m[6], 10) : 0
  );
  return isNaN(d.getTime()) ? null : d;
}

export function fmtDate(d, withTime) {
  if (!d) return null;
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  if (!withTime) return base;
  return `${base} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function nowString(withTime = true) {
  return fmtDate(new Date(), withTime);
}

const ADD_UNITS = {
  year: ['FullYear', 1], yy: ['FullYear', 1], yyyy: ['FullYear', 1],
  quarter: ['Month', 3], qq: ['Month', 3], q: ['Month', 3],
  month: ['Month', 1], mm: ['Month', 1], m: ['Month', 1],
  day: ['Date', 1], dd: ['Date', 1], d: ['Date', 1], dayofyear: ['Date', 1], y: ['Date', 1],
  week: ['Date', 7], wk: ['Date', 7], ww: ['Date', 7],
  hour: ['Hours', 1], hh: ['Hours', 1],
  minute: ['Minutes', 1], mi: ['Minutes', 1], n: ['Minutes', 1],
  second: ['Seconds', 1], ss: ['Seconds', 1], s: ['Seconds', 1],
};

function dateAdd(part, n, dateStr) {
  const d = parseDate(dateStr);
  if (!d) return null;
  const key = String(part || '').toLowerCase();
  const u = ADD_UNITS[key];
  if (!u) throw new Error(t('fn.badUnit', { fn: 'DATEADD', part }));
  const [field, mult] = u;
  if (field === 'FullYear' || field === 'Month' || field === 'Date') d['set' + field](d['get' + field]() + Number(n) * mult);
  else d['set' + field](d['get' + field]() + Number(n) * mult);
  const withTime = String(dateStr).length > 10;
  return fmtDate(d, withTime);
}

function dateDiff(part, startStr, endStr) {
  const key = String(part || '').toLowerCase();
  const a = parseDate(startStr);
  const b = parseDate(endStr);
  if (!a || !b) return null;
  switch (key) {
    case 'year': case 'yy': case 'yyyy': return b.getFullYear() - a.getFullYear();
    case 'quarter': case 'qq': case 'q': return (b.getFullYear() - a.getFullYear()) * 4 + (Math.floor(b.getMonth() / 3) - Math.floor(a.getMonth() / 3));
    case 'month': case 'mm': case 'm': return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
    case 'day': case 'dd': case 'd': case 'dayofyear': case 'y': {
      const da = new Date(a.getFullYear(), a.getMonth(), a.getDate());
      const db = new Date(b.getFullYear(), b.getMonth(), b.getDate());
      return Math.round((db - da) / 86400000);
    }
    case 'week': case 'wk': case 'ww': {
      const sa = new Date(a.getFullYear(), a.getMonth(), a.getDate());
      const sb = new Date(b.getFullYear(), b.getMonth(), b.getDate());
      const days = Math.round((sb - sa) / 86400000);
      return Math.floor(days / 7);
    }
    case 'hour': case 'hh': return Math.floor((b - a) / 3600000);
    case 'minute': case 'mi': case 'n': return Math.floor((b - a) / 60000);
    case 'second': case 'ss': case 's': return Math.floor((b - a) / 1000);
    default: throw new Error(t('fn.badUnit', { fn: 'DATEDIFF', part }));
  }
}

function datePart(part, dateStr) {
  const key = String(part || '').toLowerCase();
  const d = parseDate(dateStr);
  if (!d) return null;
  switch (key) {
    case 'year': case 'yy': case 'yyyy': return d.getFullYear();
    case 'quarter': case 'qq': case 'q': return Math.floor(d.getMonth() / 3) + 1;
    case 'month': case 'mm': case 'm': return d.getMonth() + 1;
    case 'day': case 'dd': case 'd': return d.getDate();
    case 'dayofyear': case 'y': {
      const start = new Date(d.getFullYear(), 0, 1);
      return Math.round((d - start) / 86400000) + 1;
    }
    case 'weekday': case 'dw': return d.getDay() + 1; // DATEFIRST=7 پیش‌فرض: یکشنبه=1
    case 'week': case 'wk': case 'ww': {
      const start = new Date(d.getFullYear(), 0, 1);
      const dayOfYear = Math.round((d - start) / 86400000);
      const jan1 = new Date(d.getFullYear(), 0, 1).getDay();
      return Math.floor((dayOfYear + jan1) / 7) + 1;
    }
    case 'hour': case 'hh': return d.getHours();
    case 'minute': case 'mi': case 'n': return d.getMinutes();
    case 'second': case 'ss': case 's': return d.getSeconds();
    default: throw new Error(t('fn.badUnit', { fn: 'DATEPART', part }));
  }
}

/** تطبیق الگوی T-SQL: % _ [chars] [^chars] — حساس به بزرگی حروف مثل collation پیش‌فرض SQL Server */
export function tsqlLike(text, pattern) {
  const t = text == null ? null : String(text);
  if (t === null) return false; // NULL LIKE ... همیشه unknown/نادرست
  const p = String(pattern);
  let re = '^';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '%') { re += '[\\s\\S]*'; continue; }
    if (c === '_') { re += '[\\s\\S]'; continue; }
    if (c === '[') {
      const close = p.indexOf(']', i + 1);
      if (close === -1) { re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); continue; }
      let body = p.slice(i + 1, close);
      let neg = false;
      if (body.startsWith('^')) { neg = true; body = body.slice(1); }
      else if (body.startsWith('!')) { neg = true; body = body.slice(1); }
      const esc = body.replace(/[\\\]]/g, '\\$&');
      re += (neg ? '[^' : '[') + esc + ']';
      i = close;
      continue;
    }
    re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  re += '$';
  try {
    return new RegExp(re, 'i').test(t);
  } catch {
    return false;
  }
}

/** ثبت همهٔ توابع روی دیتابیس sql.js */
export function registerFunctions(rawDb, ctx) {
  rawDb.create_function('GETDATE', () => nowString(true));
  rawDb.create_function('SYSDATETIME', () => nowString(true));
  rawDb.create_function('GETUTCDATE', () => fmtDate(new Date(Date.now() - new Date().getTimezoneOffset() * 60000), true));
  rawDb.create_function('CURRENT_USER', () => 'sa');
  rawDb.create_function('LEN', (s) => (s == null ? null : String(s).length));
  rawDb.create_function('TSQLISNULL', (a, b) => (a === null || a === undefined ? b : a));
  rawDb.create_function('DATEADD', (p, n, d) => dateAdd(p, n, d));
  rawDb.create_function('DATEDIFF', (p, a, b) => dateDiff(p, a, b));
  rawDb.create_function('DATEPART', (p, d) => datePart(p, d));
  rawDb.create_function('YEAR', (d) => datePart('year', d));
  rawDb.create_function('MONTH', (d) => datePart('month', d));
  rawDb.create_function('DAY', (d) => datePart('day', d));
  rawDb.create_function('TSQLLIKE', (t, p) => (tsqlLike(t, p) ? 1 : 0));
  rawDb.create_function('SCOPE_IDENTITY', () => (ctx && ctx.getScopeIdentity ? ctx.getScopeIdentity() : null));
  rawDb.create_function('IDENT_CURRENT', (t) => (ctx && ctx.getIdentityFor ? ctx.getIdentityFor(t) : null));
}
