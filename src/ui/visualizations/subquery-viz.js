/* subquery-viz.js — انیمیشن SUBQUERY: اول کوئری داخلی اجرا و لیست‌اش نشان داده می‌شود، بعد سطرهای بیرونی با آن فیلتر می‌شوند */

import { t } from '../../core/i18n.js';
import { freshHandle, fetchRows, evalCondOnRow, cellHtml } from './viz.js';

export function renderSubquery(container, { level, engine, sql }) {
  const h = freshHandle(engine, level);
  const inner = extractInner(sql);
  if (!inner) {
    container.innerHTML = `<div class="viz-empty">${t('sq.noSub')}</div>`;
    return;
  }
  let innerRS;
  try { innerRS = fetchRows(h, inner, 12); } catch {
    container.innerHTML = `<div class="viz-empty">${t('sq.runFail')}</div>`;
    return;
  }
  const values = innerRS.rows.map(r => r[0]);
  const wrap = document.createElement('div');
  wrap.className = 'sq-viz';
  wrap.innerHTML = `
    <div class="sq-step">
      <div class="sq-step-label">${t('sq.step1')}</div>
      <div class="sq-inner-sql" dir="ltr">${escapeHtml(inner.trim())}</div>
      <div class="sq-chips" id="sq-chips"></div>
    </div>
    <div class="sq-step">
      <div class="sq-step-label">${t('sq.step2')}</div>
      <div id="sq-outer"></div>
    </div>`;
  container.appendChild(wrap);

  const chips = wrap.querySelector('#sq-chips');
  const outer = wrap.querySelector('#sq-outer');

  // استخراج سطرهای بیرونی
  const outerSql = sql.replace(/\(\s*SELECT[\s\S]*?\)\s*(?=\)|$|;)/gi, '').replace(/\bIN\s*\(\s*\)|\b>\s*\(\s*\)|\bNOT\s+IN\s*\(\s*\)/gi, '1=1');
  let outerRS = null;
  try {
    // بیرونی بدون فیلتر: جدول FROM اصلی را بگیر
    const fm = sql.match(/\bFROM\s+([#.\[\]\w"]+)(?:\s+(?:AS\s+)?([A-Za-z_][\w]*))?/i);
    if (fm) outerRS = fetchRows(h, `SELECT * FROM "${fm[1].replace(/["\[\]]/g, '')}"`, 10);
  } catch { outerRS = null; }

  let tm = 300;
  const delay = 200;
  values.forEach((v) => {
    setTimeout(() => {
      const chip = document.createElement('div');
      chip.className = 'sq-chip pop';
      chip.innerHTML = cellHtml(v);
      chips.appendChild(chip);
    }, tm);
    tm += delay;
  });

  tm += 300;
  if (outerRS && outerRS.rows.length) {
    const keyCol = guessKeyCol(outerRS.columns, innerRS.columns);
    const set = new Set(values.map(v => String(v).toLowerCase()));
    outerRS.rows.forEach((r) => {
      setTimeout(() => {
        const chip = document.createElement('div');
        const val = keyCol != null ? r[keyCol] : r[0];
        const inList = set.has(String(val).toLowerCase());
        chip.className = 'wv-line ' + (inList ? 'pass' : 'fail');
        chip.innerHTML = `<span class="wv-line-key">${outerRS.columns.slice(0, 2).map((c, j) => `${c}: ${cellHtml(r[j])}`).join(' | ')}</span>
          <span class="wv-reason">${inList ? t('sq.inList') : t('sq.notInList')}</span>`;
        outer.appendChild(chip);
      }, tm);
      tm += delay;
    });
  } else {
    const note = document.createElement('div');
    note.className = 'viz-empty';
    note.textContent = t('sq.noRows');
    outer.appendChild(note);
  }
}

function extractInner(sql) {
  const m = sql.match(/\(\s*(SELECT)/i);
  if (!m) return null;
  const open = sql.indexOf('(', m.index);
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") { // رشته‌ها را رد کن
      i++;
      while (i < sql.length) { if (sql[i] === "'" && sql[i + 1] === "'") { i++; } else if (sql[i] === "'") break; i++; }
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth === 0) return sql.slice(open + 1, i); }
  }
  return null;
}

function guessKeyCol(outerCols, innerCols) {
  const innerName = (innerCols[0] || '').toLowerCase();
  let idx = outerCols.findIndex(c => c.toLowerCase() === innerName);
  if (idx === -1) idx = outerCols.findIndex(c => innerName.includes(c.toLowerCase()) || c.toLowerCase().includes(innerName));
  return idx;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
