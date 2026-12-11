/* progress.js — پیشرفت کاربر در localStorage: XP، سطح، streak روزانه، ستاره‌ها، مدال هر World، زبان، مسیر، Export/Import JSON */

import { t } from '../core/i18n.js';

const KEY = 'learnsql-v1';

const listeners = [];

export const progress = load();

function load() {
  let st = null;
  try { st = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { st = null; }
  if (!st) st = {};
  return {
    solved: st.solved || {},          // id → {stars, attempts, hintsUsed, usedSolution, solvedAt, runs}
    xp: st.xp || 0,
    streak: st.streak || { last: null, count: 0 },
    theme: st.theme || 'dark',
    enginePref: st.enginePref || 'wasm',
    seenIntro: st.seenIntro || false,
    seenTour: st.seenTour || false,
    seenPath: st.seenPath || false,
    lang: st.lang || null,            // زبان رابط (en/fa/es/fr/de/ru/zh)
    track: st.track || null,          // مسیر یادگیری: 'sql' | 'sqlserver'
  };
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch { /* quota */ }
  for (const fn of listeners) fn();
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
  localStorage.removeItem(KEY);
  const st = load();
  Object.keys(progress).forEach(k => delete progress[k]);
  Object.assign(progress, st);
  save();
}
