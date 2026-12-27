/* progress.js — پیشرفت کاربر: XP، سطح، streak روزانه، ستاره‌ها، مدال هر World، زبان، مسیر، Export/Import JSON
   ذخیره‌سازی چندلایه: localStorage + sessionStorage + کوکی + پشتیبانِ داخل آدرس صفحه (#...?p=...)
   چون در بعضی مرورگرها/محیط‌ها (ناشناس، iframe محدود، پاک‌سازی خودکار حافظه) localStorage
   یا کلاً در دسترس نیست یا با رفرش خالی می‌شود؛ با این لایه‌ها پیشرفت با رفرش از دست نمی‌رود. */

import { t } from '../core/i18n.js';

const KEY = 'learnsql-v1';

const listeners = [];

/* ---------- لایه‌های ذخیره‌سازی (همهٔ دسترسی‌ها داخل try؛ دسترسی مستقیم به localStorage/cookie
   در محیط‌های محدود SecurityError می‌دهد و نباید اپ را بترکاند) ---------- */

function readLS() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
function writeLS(json) {
  try { localStorage.setItem(KEY, json); return true; } catch { return false; }
}
function readSS() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}
function writeSS(json) {
  try { sessionStorage.setItem(KEY, json); return true; } catch { return false; }
}
function readCookie() {
  try {
    const row = document.cookie.split('; ').find(r => r.startsWith(KEY + '='));
    return row ? JSON.parse(decodeURIComponent(row.slice(KEY.length + 1))) : null;
  } catch { return null; }
}
function writeCookie(json) {
  try {
    const payload = encodeURIComponent(json);
    if (payload.length > 3800) return false; // بزرگ‌تر از سقف کوکی
    document.cookie = `${KEY}=${payload};path=/;max-age=31536000;SameSite=Lax`;
    return true;
  } catch { return false; }
}
function clearCookie() {
  try { document.cookie = `${KEY}=;path=/;max-age=0;SameSite=Lax`; } catch { /* noop */ }
}

/* پشتیبانِ داخل آدرس صفحه: وقتی هیچ ذخیره‌سازی پایداری کار نمی‌کند، پیشرفت به‌صورت فشرده
   داخل خود URL نگه داشته می‌شود (#<مرحله>?p=<base64>) تا با رفرش هم از دست نرود. */
function b64encode(s) { try { return btoa(unescape(encodeURIComponent(s))); } catch { return ''; } }
function b64decode(s) { try { return decodeURIComponent(escape(atob(s))); } catch { return ''; } }

function readHashBackup() {
  try {
    const h = (location.hash || '').slice(1);
    const m = /[?&]p=([^&]+)/.exec(h);
    if (!m) return null;
    const j = b64decode(m[1]);
    return j ? JSON.parse(j) : null;
  } catch { return null; }
}

function hashLevelId() {
  try { return (location.hash || '').slice(1).split('?')[0] || ''; } catch { return ''; }
}

function writeHashBackup(json) {
  try {
    const id = progress.last || hashLevelId() || '';
    const newHash = '#' + id + '?p=' + b64encode(json);
    if (('#' + (location.hash || '').slice(1)) !== newHash) history.replaceState(null, '', newHash);
  } catch { /* noop */ }
}

function probeLS() {
  try { const k = KEY + '::probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch { return false; }
}
function probeSS() {
  try { const k = KEY + '::probe'; sessionStorage.setItem(k, '1'); sessionStorage.removeItem(k); return true; } catch { return false; }
}
function probeCookie() {
  try {
    document.cookie = `${KEY}::probe=1;path=/;max-age=60;SameSite=Lax`;
    const ok = document.cookie.split('; ').some(r => r.startsWith(KEY + '::probe='));
    document.cookie = `${KEY}::probe=;path=/;max-age=0;SameSite=Lax`;
    return ok;
  } catch { return false; }
}

/** آیا حداقل یک ذخیره‌سازی پایدار (LS/SS/کوکی) در این مرورگر کار می‌کند؟ */
const PERSISTENT = probeLS() || probeSS() || probeCookie();
export function isStoragePersistent() { return PERSISTENT; }

/* ---------- بارگذاری: از همهٔ لایه‌ها می‌خوانیم و کامل‌ترین نسخه را برمی‌داریم ---------- */

function scoreOf(st) {
  if (!st || typeof st !== 'object' || !st.solved || typeof st.solved !== 'object') return -1;
  return Object.keys(st.solved).length * 1000 + (typeof st.xp === 'number' ? st.xp : 0);
}

function pickBest(cands) {
  let best = null, bestScore = -1;
  for (const st of cands) {
    const sc = scoreOf(st);
    if (sc > bestScore) { best = st; bestScore = sc; }
  }
  return best || {};
}

function load() {
  const best = pickBest([readLS(), readSS(), readCookie(), readHashBackup()]);
  return {
    solved: best.solved || {},        // id → {stars, attempts, hintsUsed, usedSolution, solvedAt, runs}
    xp: best.xp || 0,
    streak: best.streak || { last: null, count: 0 },
    theme: best.theme || 'dark',
    enginePref: best.enginePref || 'wasm',
    seenIntro: best.seenIntro || false,
    seenTour: best.seenTour || false,
    seenPath: best.seenPath || false,
    lang: best.lang || null,          // زبان رابط (en/fa/es/fr/de/ru/zh)
    track: best.track || null,        // مسیر یادگیری: 'sql' | 'sqlserver'
    last: best.last || null,          // آخرین مرحله‌ای که کاربر باز کرده (برای ادامه از همان‌جا)
  };
}

export const progress = load();

/** ذخیره در همهٔ لایه‌ها؛ اگر هیچ‌کدام نشد، داخل آدرس صفحه. */
export function save() {
  const json = JSON.stringify(progress);
  const okLS = writeLS(json);
  const okSS = writeSS(json);
  const okCK = writeCookie(json);
  if (!okLS && !okSS && !okCK) {
    // وقتی پیشرفت هنوز خالی است، URL را شلوغ نمی‌کنیم
    if (Object.keys(progress.solved).length > 0 || progress.xp > 0) writeHashBackup(json);
  }
  for (const fn of listeners) fn();
}

/** ثبت آخرین مرحلهٔ باز‌شده؛ در حالت بدون حافظهٔ مرورگر، آدرس صفحه هم به‌روز می‌شود. */
export function setLastLevel(id) {
  if (progress.last !== id) { progress.last = id; save(); }
}

export function onChange(fn) { listeners.push(fn); }

export function touchStreak() {
  const today = new Date().toISOString().slice(0, 10);
  const s = progress.streak;
  if (s.last === today) return;
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  s.count = (s.last === yesterday) ? s.count + 1 : 1;
  s.last = today;
  save();
}

/** ثبت حل یک مرحله. stars: تعداد ستاره (۱..۳)؛ firstTry: بدون submit ناموفق قبلی */
export function recordSolved(id, { stars = 1, usedSolution = false, hintsUsed = 0, firstTry = true } = {}) {
  const prev = progress.solved[id];
  const entry = prev || { stars: 0, attempts: 0, hintsUsed: 0, usedSolution: false, solvedAt: null };
  entry.solvedAt = prev ? prev.solvedAt : Date.now();
  entry.attempts += 1;
  entry.hintsUsed = Math.max(entry.hintsUsed, hintsUsed);
  if (usedSolution) entry.usedSolution = true;
  entry.stars = Math.max(entry.stars, stars);
  if (!prev) {
    progress.xp += 10 + stars * 5;
  } else {
    const gained = entry.stars - (prev.stars || 0);
    if (gained > 0) progress.xp += gained * 5;
  }
  progress.solved[id] = entry;
  touchStreak();
  save();
}

export function recordAttempt(id) {
  const e = progress.solved[id] || (progress.solved[id] = { stars: 0, attempts: 0, hintsUsed: 0, usedSolution: false, solvedAt: null });
  e.attempts += 1;
  save();
}

export function isSolved(id) { return !!progress.solved[id]; }

export function userLevel() { return Math.floor(progress.xp / 100) + 1; }
export function xpInLevel() { return progress.xp % 100; }

/** قفل تدریجی: داخل هر world مراحل به‌ترتیب باز می‌شوند؛ world بعدی وقتی باز است که world قبلی کامل (به‌جز bonus) حل شود */
export function computeLocks(levels) {
  const locked = new Set();
  const worlds = [];
  for (const lv of levels) {
    let w = worlds.find(x => x.id === lv.world);
    if (!w) { w = { id: lv.world, levels: [] }; worlds.push(w); }
    w.levels.push(lv);
  }
  let unlockedSoFar = true;
  for (const w of worlds) {
    if (!unlockedSoFar) { w.levels.forEach(l => locked.add(l.id)); continue; }
    let firstUnsolvedSeen = false;
    for (const lv of w.levels) {
      if (lv.bonus) continue;              // bonus داخل world باز است
      if (firstUnsolvedSeen) locked.add(lv.id);
      else if (!isSolved(lv.id)) firstUnsolvedSeen = true;
    }
    unlockedSoFar = w.levels.filter(l => !l.bonus).every(l => isSolved(l.id));
  }
  return locked;
}

export function worldComplete(levels, worldId) {
  return levels.filter(l => l.world === worldId && !l.bonus).every(l => isSolved(l.id));
}

export function worldStars(levels, worldId) {
  const ls = levels.filter(l => l.world === worldId && !l.bonus);
  return ls.reduce((s, l) => s + (progress.solved[l.id]?.stars || 0), 0);
}

export function exportJSON() {
  return JSON.stringify({ app: 'learnsql', version: 1, data: progress }, null, 2);
}

export function importJSON(text) {
  const obj = JSON.parse(text);
  if (!obj || !obj.data || !obj.data.solved) throw new Error(t('prog.badFile'));
  Object.assign(progress, obj.data);
  save();
}

export function resetAll() {
  // پشتیبان داخل آدرس هم باید پاک شود وگرنه در حالت بدون حافظه، همان پیشرفت قبلی برمی‌گردد
  try { history.replaceState(null, '', '#' + hashLevelId()); } catch { /* noop */ }
  try { localStorage.removeItem(KEY); } catch { /* noop */ }
  try { sessionStorage.removeItem(KEY); } catch { /* noop */ }
  clearCookie();
  const st = load();
  Object.keys(progress).forEach(k => delete progress[k]);
  Object.assign(progress, st);
  save();
}
