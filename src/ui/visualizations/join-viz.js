/* join-viz.js — انیمیشن JOIN: دو ستون سطر، خط‌کشی تطبیق، سطرهای بی‌نظیر با «روحِ NULL» */

import { t } from '../../core/i18n.js';
import { parseQueryParts, freshHandle, fetchRows, cellHtml } from './viz.js';

export function renderJoin(container, { level, engine, sql }) {
  const parts = parseQueryParts(sql);
  if (!parts.join) {
    container.innerHTML = `<div class="viz-empty">${t('jv.needJoin')}</div>`;
    return;
  }
  const h = freshHandle(engine, level);
  const jt = parts.join;
  const leftRows = fetchRows(h, `SELECT * FROM "${parts.fromTable}"`, 6);
  const rightRows = fetchRows(h, `SELECT * FROM "${jt.table}"`, 8);
  const leftKey = parts.join.leftCol;
  const rightKey = parts.join.rightCol;
  if (!leftKey || !rightKey || !leftRows.rows.length) {
    container.innerHTML = `<div class="viz-empty">${t('jv.noOn')}</div>`;
    return;
  }

  const type = jt.type;
  const wrap = document.createElement('div');
  wrap.className = 'join-viz';
  wrap.innerHTML = `
    <div class="join-cols">
      <div class="join-side" id="jv-left">
        <div class="jv-table-name">${parts.fromTable} <span class="jv-tag">${t('jv.left')}</span></div>
      </div>
      <div class="join-mid" id="jv-mid">
        <div class="jv-type">${type} JOIN</div>
        <div class="jv-lines-holder"></div>
      </div>
      <div class="join-side" id="jv-right">
        <div class="jv-table-name">${jt.table} <span class="jv-tag">${t('jv.right')}</span></div>
      </div>
    </div>
    <div class="join-result" id="jv-result"><span class="jv-hint">${t('jv.matching')}</span></div>`;
  container.appendChild(wrap);

  const leftCol = leftRows.columns.indexOf(leftKey) >= 0 ? leftKey : leftRows.columns[0];
  const rightCol = rightRows.columns.indexOf(rightKey) >= 0 ? rightKey : rightRows.columns[0];

  // ساخت سطرها
  const leftBox = wrap.querySelector('#jv-left');
  const rightBox = wrap.querySelector('#jv-right');
  const showCols = (cols) => cols.slice(0, 3);
  leftRows.rows.forEach((r, i) => {
    const el = document.createElement('div');
    el.className = 'jv-row';
    el.dataset.i = i;
    el.dataset.key = String(r[leftRows.columns.indexOf(leftCol)]);
    el.innerHTML = showCols(leftRows.columns).map((c, j) => `<span>${cellHtml(r[j])}</span>`).join('');
    leftBox.appendChild(el);
  });
  rightRows.rows.forEach((r, i) => {
    const el = document.createElement('div');
    el.className = 'jv-row';
    el.dataset.i = i;
    el.dataset.key = String(r[rightRows.columns.indexOf(rightCol)]);
    el.innerHTML = showCols(rightRows.columns).map((c, j) => `<span>${cellHtml(r[j])}</span>`).join('');
    rightBox.appendChild(el);
  });

  // تطبیق‌ها
  const matches = [];
  const unmatchedLeft = [];
  const unmatchedRight = new Set(rightRows.rows.map((_, i) => i));
  leftRows.rows.forEach((lr, li) => {
    const lk = String(lr[leftRows.columns.indexOf(leftCol)]);
    let matched = false;
    rightRows.rows.forEach((rr, ri) => {
      const rk = String(rr[rightRows.columns.indexOf(rightCol)]);
      if (lk !== 'null' && lk === rk) { matches.push([li, ri]); matched = true; unmatchedRight.delete(ri); }
    });
    if (!matched) unmatchedLeft.push(li);
  });

  const svgNS = 'http://www.w3.org/2000/svg';
  const holder = wrap.querySelector('.jv-lines-holder');
  const svg = document.createElementNS(svgNS, 'svg');
  svg.classList.add('jv-svg');
  holder.appendChild(svg);

  const stepDelay = 260;
  let tm = 400;
  matches.forEach(([li, ri], idx) => {
    setTimeout(() => {
      const l = leftBox.querySelector(`[data-i="${li}"]`);
      const r = rightBox.querySelector(`[data-i="${ri}"]`);
      if (l) l.classList.add('matched');
      if (r) r.classList.add('matched');
      drawLine(svg, holder, leftBox, rightBox, l, r);
      addResultRow(wrap, '#jv-result', t('jv.match', {
        left: `${parts.fromAlias || parts.fromTable}.${leftCol}`,
        lval: cellHtml(leftRows.rows[li][leftRows.columns.indexOf(leftCol)]),
        right: `${jt.table}.${rightCol}`,
        rval: cellHtml(rightRows.rows[ri][rightRows.columns.indexOf(rightCol)]),
      }), 'ok');
    }, tm);
    tm += stepDelay;
  });
  unmatchedLeft.forEach((li) => {
    setTimeout(() => {
      if (!['INNER'].includes(type)) {
        const l = leftBox.querySelector(`[data-i="${li}"]`);
        if (l) l.classList.add('unmatched-left');
        addResultRow(wrap, '#jv-result', t('jv.leftGhost', { key: cellHtml(leftRows.rows[li][leftRows.columns.indexOf(leftCol)]) }), 'ghost');
      } else {
        const l = leftBox.querySelector(`[data-i="${li}"]`);
        if (l) l.classList.add('dropped');
        addResultRow(wrap, '#jv-result', t('jv.leftDropped', { type, key: cellHtml(leftRows.rows[li][leftRows.columns.indexOf(leftCol)]) }), 'drop');
      }
    }, tm);
    tm += stepDelay;
  });
  [...unmatchedRight].forEach((ri) => {
    setTimeout(() => {
      if (['RIGHT', 'FULL'].includes(type)) {
        const r = rightBox.querySelector(`[data-i="${ri}"]`);
        if (r) r.classList.add('unmatched-right');
        addResultRow(wrap, '#jv-result', t('jv.rightGhost', { key: cellHtml(rightRows.rows[ri][rightRows.columns.indexOf(rightCol)]) }), 'ghost');
      } else {
        const r = rightBox.querySelector(`[data-i="${ri}"]`);
        if (r) r.classList.add('dropped');
        addResultRow(wrap, '#jv-result', t('jv.rightDropped', { type, key: cellHtml(rightRows.rows[ri][rightRows.columns.indexOf(rightCol)]) }), 'drop');
      }
    }, tm);
    tm += stepDelay;
  });
  setTimeout(() => {
    const hint = wrap.querySelector('.jv-hint');
    if (hint) hint.textContent = t('jv.result', { type, n: matches.length + (type !== 'INNER' ? unmatchedLeft.length : 0) + (['RIGHT', 'FULL'].includes(type) ? unmatchedRight.length : 0) }) + ' ' + t('jv.resultNote');
  }, tm);
}

function drawLine(svg, holder, leftBox, rightBox, l, r) {
  if (!l || !r) return;
  const svgNS = 'http://www.w3.org/2000/svg';
  const hr = holder.getBoundingClientRect();
  const lr = l.getBoundingClientRect();
  const rr = r.getBoundingClientRect();
  svg.setAttribute('width', hr.width);
  svg.setAttribute('height', hr.height);
  const line = document.createElementNS(svgNS, 'path');
  const x1 = lr.right - hr.left, y1 = lr.top - hr.top + lr.height / 2;
  const x2 = rr.left - hr.left, y2 = rr.top - hr.top + rr.height / 2;
  line.setAttribute('d', `M ${x1} ${y1} L ${x2} ${y2}`);
  line.setAttribute('class', 'jv-line');
  svg.appendChild(line);
}

function addResultRow(wrap, sel, text, cls) {
  const box = wrap.querySelector(sel);
  const hint = box.querySelector('.jv-hint');
  if (hint) hint.remove();
  const el = document.createElement('div');
  el.className = 'jv-result-row ' + cls;
  el.innerHTML = text;
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
}
