/* groupby-viz.js — انیمیشن GROUP BY: سطرها به سطل گروه‌ها می‌روند، مقدار تجمیع ساخته می‌شود، HAVING سطل‌ها را فیلتر می‌کند */

import { t } from '../../core/i18n.js';
import { parseQueryParts, freshHandle, fetchRows, cellHtml } from './viz.js';

export function renderGroupBy(container, { level, engine, sql }) {
  const parts = parseQueryParts(sql);
  if (!parts.groupBy) {
    container.innerHTML = `<div class="viz-empty">${t('gb.needGroup')}</div>`;
    return;
  }
  const h = freshHandle(engine, level);
  const table = parts.fromTable;
  if (!table) {
    container.innerHTML = `<div class="viz-empty">${t('gb.noFrom')}</div>`;
    return;
  }
  const all = fetchRows(h, `SELECT * FROM "${table}"`, 12);
  const gCols = parts.groupBy.split(',').map(s => s.trim().split('.').pop()).filter(Boolean);

  // گروه‌بندی JS
  const buckets = new Map();
  all.rows.forEach((r, i) => {
    const key = gCols.map(c => {
      const idx = all.columns.findIndex(x => x.toLowerCase() === c.toLowerCase());
      return idx >= 0 ? String(r[idx]) : '?';
    }).join(' | ');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
  });

  // نتیجهٔ واقعی برای مقادیر تجمیع
  let realRows = { columns: [], rows: [] };
  try { realRows = fetchRows(h, sql, 0); } catch { /* ignore */ }

  // فیلتر HAVING روی سطل‌ها (با اجرای واقعی کوئری)
  let havingPass = null;
  if (parts.having) {
    const filtered = new Set();
    for (const rr of realRows.rows) {
      const key = gCols.map(c => {
        let idx = realRows.columns.findIndex(x => x.toLowerCase() === c.toLowerCase());
        if (idx < 0) { idx = realRows.columns.findIndex(x => x.toLowerCase().includes(c.toLowerCase())); }
        return idx >= 0 ? String(rr[idx]) : '?';
      }).join(' | ');
      filtered.add(key);
    }
    havingPass = filtered;
  }

  const wrap = document.createElement('div');
  wrap.className = 'gb-viz';
  wrap.innerHTML = `
    <div class="gb-rows"><div class="wv-label">${t('gb.inputRows', { table })}</div><div id="gb-src"></div></div>
    <div class="gb-buckets"><div class="wv-label">${t('gb.byCols', { cols: gCols.join(t('gb.colSep')) })}</div><div id="gb-list"></div></div>`;
  container.appendChild(wrap);

  const src = wrap.querySelector('#gb-src');
  const list = wrap.querySelector('#gb-list');
  const bucketEls = new Map();
  for (const [key, rowsIdx] of buckets) {
    const el = document.createElement('div');
    el.className = 'gb-bucket';
    el.innerHTML = `<div class="gb-bucket-key" dir="ltr">${key}</div><div class="gb-bucket-count">${t('gb.zeroRows')}</div><div class="gb-agg"></div>`;
    list.appendChild(el);
    bucketEls.set(key, el);
  }

  let tm = 250;
  const delay = 260;
  all.rows.forEach((r, i) => {
    const key = gCols.map(c => {
      const idx = all.columns.findIndex(x => x.toLowerCase() === c.toLowerCase());
      return idx >= 0 ? String(r[idx]) : '?';
    }).join(' | ');
    setTimeout(() => {
      const chip = document.createElement('div');
      chip.className = 'gb-chip';
      chip.innerHTML = all.columns.slice(0, 3).map((c, j) => `<span>${cellHtml(r[j])}</span>`).join('');
      src.appendChild(chip);
      const b = bucketEls.get(key);
      if (b) {
        const countEl = b.querySelector('.gb-bucket-count');
        const cur = b.querySelectorAll('.gb-dot').length;
        const dot = document.createElement('span');
        dot.className = 'gb-dot';
        b.appendChild(dot);
        countEl.textContent = faNum(cur + 1) + ' ' + t('gb.rows');
        b.classList.add('active');
      }
    }, tm);
    tm += delay;
  });

  setTimeout(() => {
    // مقادیر تجمیع واقعی روی هر سطل
    for (const [key, el] of bucketEls) {
      const idx = findAggRow(realRows, gCols, key);
      if (idx >= 0) {
        const aggParts = realRows.columns.map((c, j) => {
          if (gCols.some(g => c.toLowerCase() === g.toLowerCase())) return null;
          return `${c}=${cellHtml(realRows.rows[idx][j])}`;
        }).filter(Boolean);
        const aggEl = el.querySelector('.gb-agg');
        aggEl.innerHTML = aggParts.map(x => `<span class="gb-agg-item" dir="ltr">${x}</span>`).join(' ');
        el.classList.add('aggregated');
      }
      if (havingPass && !havingPass.has(key)) {
        el.classList.add('having-fail');
        const badge = document.createElement('div');
        badge.className = 'gb-having-badge';
        badge.textContent = t('gb.havingRejected', { cond: parts.having.trim() });
        el.appendChild(badge);
      } else if (havingPass) {
        el.classList.add('having-pass');
        const badge = document.createElement('div');
        badge.className = 'gb-having-badge pass';
        badge.textContent = t('gb.havingPass');
        el.appendChild(badge);
      }
    }
  }, tm + 200);
}

function findAggRow(realRows, gCols, key) {
  if (!realRows.rows.length) return -1;
  for (let i = 0; i < realRows.rows.length; i++) {
    const k = gCols.map(c => {
      let idx = realRows.columns.findIndex(x => x.toLowerCase() === c.toLowerCase());
      if (idx < 0) idx = realRows.columns.findIndex(x => x.toLowerCase().includes(c.toLowerCase()));
      return idx >= 0 ? String(realRows.rows[i][idx]) : '?';
    }).join(' | ');
    if (k === key) return i;
  }
  return -1;
}

function faNum(n) {
  return String(n);
}
