/* union-viz.js — انیمیشن UNION: دو جریان ادغام می‌شوند؛ سطرهای تکراری چشمک می‌زنند و فرو می‌ریزند */

import { t } from '../../core/i18n.js';
import { freshHandle, fetchRows, cellHtml } from './viz.js';

export function renderUnion(container, { level, engine, sql }) {
  const h = freshHandle(engine, level);
  const splits = splitOnUnion(sql);
  if (splits.length < 2) {
    container.innerHTML = `<div class="viz-empty">${t('uv.needUnion')}</div>`;
    return;
  }
  const streams = [];
  for (const q of splits) {
    try {
      const rs = fetchRows(h, q, 12);
      streams.push(rs);
    } catch {
      container.innerHTML = `<div class="viz-empty">${t('uv.runFail')}</div>`;
      return;
    }
  }

  const wrap = document.createElement('div');
  wrap.className = 'union-viz';
  const streamsHtml = streams.map((s, i) => `
    <div class="uv-stream" id="uv-s${i}">
      <div class="uv-name">${t('uv.selectN', { n: i + 1, count: s.rows.length })}</div>
    </div>`).join('');
  wrap.innerHTML = `
    <div class="uv-streams">${streamsHtml}</div>
    <div class="uv-merge">⇣ UNION${/UNION\s+ALL/i.test(sql) ? ' ALL' : ''} ⇣</div>
    <div class="uv-result"><div class="uv-name" id="uv-out-name"></div><div id="uv-out"></div></div>`;
  container.appendChild(wrap);

  // تکراری‌ها
  const seen = new Set();
  const items = [];
  streams.forEach((s, si) => {
    s.rows.forEach(r => {
      const key = JSON.stringify(r.map(v => v === null ? null : String(v).toLowerCase()));
      items.push({ si, row: r, key, dup: seen.has(key) });
      if (!/UNION\s+ALL/i.test(sql)) seen.add(key);
    });
  });

  let tm = 400;
  const delay = 200;
  items.forEach((it, idx) => {
    setTimeout(() => {
      const chip = document.createElement('div');
      chip.className = 'uv-chip' + (it.dup ? ' dup' : '');
      chip.innerHTML = it.row.slice(0, 2).map(v => `<span>${cellHtml(v)}</span>`).join('');
      chip.classList.add('fly');
      wrap.querySelector(`#uv-s${it.si}`).appendChild(chip);
      if (!it.dup || /UNION\s+ALL/i.test(sql)) {
        setTimeout(() => {
          chip.classList.add('arrive');
          wrap.querySelector('#uv-out').appendChild(chip);
          const outName = wrap.querySelector('#uv-out-name');
          outName.textContent = t('uv.result', { n: wrap.querySelectorAll('#uv-out .uv-chip').length });
        }, 420);
      } else {
        setTimeout(() => { chip.classList.add('vanish'); }, 450);
        const out = wrap.querySelector('#uv-out');
        const note = document.createElement('div');
        note.className = 'uv-dup-note';
        note.textContent = t('uv.dupRemoved', { val: cellHtml(it.row[0]) });
        out.appendChild(note);
        setTimeout(() => note.remove(), 1400);
      }
    }, tm);
    tm += delay;
  });
}

function splitOnUnion(sql) {
  return sql.replace(/;\s*$/, '')
    .split(/\bUNION\s+ALL\b/i)
    .flatMap(p => p.split(/\bUNION\b/i))
    .map(s => s.trim())
    .filter(Boolean);
}
