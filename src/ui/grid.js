/* grid.js — نمایش جدول نتیجه + مقایسهٔ diff (سطر به سطر رنگی) + فرمت اعشار مطابق نوع ستون */

import { t } from '../core/i18n.js';

let schemaInfo = null;
export function setSchemaFormatter(info) { schemaInfo = info || null; }

function fmtCell(v, col) {
  if (v === null || v === undefined) return '<span class="null-cell">NULL</span>';
  if (schemaInfo && col && schemaInfo[String(col).toLowerCase()]) {
    const t = schemaInfo[String(col).toLowerCase()];
    if (/decimal|numeric|money/i.test(t) && typeof v === 'number') {
      const m = t.match(/\(\s*\d+\s*,\s*(\d+)\s*\)/);
      const s = m ? parseInt(m[1], 10) : 2;
      return Number(v).toFixed(s);
    }
  }
  if (typeof v === 'number') return String(v);
  return String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function renderGrid(container, { columns, rows }, { title = '' } = {}) {
  container.innerHTML = '';
  if (!columns) {
    container.innerHTML = `<div class="grid-empty">${t('grid.empty')}</div>`;
    return;
  }
  if (title) {
    const titleEl = document.createElement('div');
    titleEl.className = 'grid-title';
    titleEl.textContent = title;
    container.appendChild(titleEl);
  }
  const wrap = document.createElement('div');
  wrap.className = 'grid-scroll';
  const table = document.createElement('table');
  table.className = 'result-grid';
  table.dir = 'ltr';
  const thead = document.createElement('thead');
  const trh = document.createElement('tr');
  const thN = document.createElement('th');
  thN.textContent = '#';
  trh.appendChild(thN);
  for (const c of columns) {
    const th = document.createElement('th');
    th.textContent = c;
    trh.appendChild(th);
  }
  thead.appendChild(trh);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    const tdN = document.createElement('td');
    tdN.className = 'row-num';
    tdN.textContent = i + 1;
    tr.appendChild(tdN);
    r.forEach((v, j) => {
      const td = document.createElement('td');
      td.innerHTML = fmtCell(v, columns[j]);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = columns.length + 1;
    td.className = 'grid-empty';
    td.textContent = t('grid.noRows');
    tr.appendChild(td);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

const STATUS = {
  ok: () => ({ label: t('grid.ok'), cls: 'ok' }),
  wrong: () => ({ label: t('grid.wrong'), cls: 'wrong' }),
  extra: () => ({ label: t('grid.extra'), cls: 'extra' }),
  missing: () => ({ label: t('grid.missing'), cls: 'missing' }),
};

export function renderDiff(container, diff, userCols, expCols) {
  container.innerHTML = '';
  if (diff && diff.reason) {
    container.innerHTML = `<div class="diff-reason">${diff.reason}</div>`;
  }
  if (diff && diff.columnInfo) {
    const d = document.createElement('div');
    d.className = 'diff-cols';
    d.innerHTML = `<div><b>${t('grid.yourCols')}</b> ${diff.columnInfo.user.join(', ')}</div>
                   <div><b>${t('grid.expect')}</b> ${diff.columnInfo.expected.join(', ')}</div>`;
    container.appendChild(d);
  }
  const pairs = (diff && diff.rowPairs) || [];
  if (!pairs.length && !(diff && diff.reason)) {
    container.innerHTML = `<div class="grid-empty">${t('grid.same')}</div>`;
    return;
  }
  const wrap = document.createElement('div');
  wrap.className = 'grid-scroll';
  const table = document.createElement('table');
  table.className = 'result-grid diff-grid';
  table.dir = 'ltr';
  const maxCols = Math.max(
    userCols ? userCols.length : 0,
    expCols ? expCols.length : 0,
  );
  const thead = document.createElement('thead');
  const trh = document.createElement('tr');
  trh.innerHTML = `<th>${t('grid.thStatus')}</th><th>${t('grid.thRow')}</th><th>${t('grid.thYours')}</th><th>${t('grid.thExpect')}</th>`;
  thead.appendChild(trh);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  pairs.forEach((p, i) => {
    const st = p.equal ? STATUS.ok() : (p.extra ? STATUS.extra() : (p.missing ? STATUS.missing() : STATUS.wrong()));
    const tr = document.createElement('tr');
    tr.className = 'diff-row ' + st.cls;
    const tdS = document.createElement('td');
    tdS.textContent = st.label;
    tr.appendChild(tdS);
    const tdI = document.createElement('td');
    tdI.textContent = i + 1;
    tr.appendChild(tdI);
    const tdU = document.createElement('td');
    tdU.innerHTML = p.user ? p.user.map(v => fmtCell(v)).join(' | ') : '—';
    tr.appendChild(tdU);
    const tdE = document.createElement('td');
    tdE.innerHTML = p.expected ? p.expected.map(v => fmtCell(v)).join(' | ') : '—';
    tr.appendChild(tdE);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
  if (maxCols > 0) { /* عرض ستون‌ها به CSS واگذار می‌شود */ }
}
