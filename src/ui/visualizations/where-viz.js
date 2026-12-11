/* where-viz.js — انیمیشن WHERE: سطرها یکی‌یکی از گیت رد می‌شوند؛ قبول‌ها سبز، ردها قرمز با دلیل */

import { t } from '../../core/i18n.js';
import { parseQueryParts, freshHandle, fetchRows, evalCondOnRow, cellHtml } from './viz.js';

export function renderWhere(container, { level, engine, sql }) {
  const parts = parseQueryParts(sql);
  const table = parts.fromTable || (parts.join ? parts.fromTable : null);
  if (!table) {
    container.innerHTML = `<div class="viz-empty">${t('wv.needFrom')}</div>`;
    return;
  }
  const h = freshHandle(engine, level);
  const all = fetchRows(h, `SELECT * FROM "${table}"`, 10);
  if (!all.rows.length) {
    container.innerHTML = `<div class="viz-empty">${t('wv.emptyTable')}</div>`;
    return;
  }
  const cond = parts.where;
  const wrap = document.createElement('div');
  wrap.className = 'where-viz';
  wrap.innerHTML = `
    <div class="wv-source"><div class="wv-label">${t('wv.input', { table })}</div><div id="wv-rows"></div></div>
    <div class="wv-gate">
      <div class="wv-gate-box">WHERE</div>
      <div class="wv-cond" dir="ltr">${cond ? escapeHtml(cond) : t('wv.noCond')}</div>
    </div>
    <div class="wv-out">
      <div class="wv-label">${t('wv.passed')}</div>
      <div id="wv-pass"></div>
      <div class="wv-label">${t('wv.failed')}</div>
      <div id="wv-fail"></div>
    </div>`;
  container.appendChild(wrap);

  const rowsBox = wrap.querySelector('#wv-rows');
  const passBox = wrap.querySelector('#wv-pass');
  const failBox = wrap.querySelector('#wv-fail');

  const results = all.rows.map((r) => {
    const pass = cond ? evalCondOnRow(h, cond, all.columns, r) : true;
    return { row: r, pass };
  });

  let tm = 300;
  const delay = 340;
  results.forEach((res, i) => {
    setTimeout(() => {
      const chip = document.createElement('div');
      chip.className = 'wv-chip entering';
      chip.innerHTML = all.columns.slice(0, 3).map((c, j) => `<span class="wv-cell">${c}: <b>${cellHtml(res.row[j])}</b></span>`).join('');
      rowsBox.appendChild(chip);
      setTimeout(() => {
        if (res.pass === null) {
          chip.classList.add('unknown');
          add(passBox, chip, 'unknown', t('wv.evalFail'), cellHtml(res.row[0]));
        } else if (res.pass) {
          chip.classList.add('pass');
          add(passBox, chip, 'pass', reasonFor(all, res.row, cond, true), cellHtml(res.row[0]));
        } else {
          chip.classList.add('fail');
          add(failBox, chip, 'fail', reasonFor(all, res.row, cond, false), cellHtml(res.row[0]));
        }
      }, 220);
    }, tm);
    tm += delay;
  });
}

function add(box, chip, cls, reason, keyVal) {
  const line = document.createElement('div');
  line.className = 'wv-line ' + cls;
  line.innerHTML = `<span class="wv-line-key">${keyVal}</span> <span class="wv-reason">${reason}</span>`;
  box.appendChild(line);
}

function reasonFor(all, row, cond, pass) {
  const first = cond ? cond.trim() : '';
  // اگر شرط ساده col op lit باشد دلیل دقیق بساز
  const m = first.match(/^([A-Za-z_][\w]*(?:\s*\.\s*[A-Za-z_][\w]*)?)\s*(=|<>|!=|>|<|>=|<=)\s*('(?:[^']|'')*'|[\d.]+)/);
  if (m) {
    const colName = m[1].split('.').pop();
    const op = m[2];
    const lit = m[3].replace(/'/g, '');
    const colIdx = all.columns.findIndex(c => c.toLowerCase() === colName.toLowerCase());
    const val = colIdx >= 0 ? row[colIdx] : null;
    const opName = { '=': t('wv.op.eq'), '<>': t('wv.op.neq'), '!=': t('wv.op.neq'), '>': t('wv.op.gt'), '<': t('wv.op.lt'), '>=': t('wv.op.ge'), '<=': t('wv.op.le') }[op];
    return pass
      ? t('wv.condPass', { col: colName, val, op: opName, lit })
      : t('wv.condFail', { col: colName, val, op: opName, lit });
  }
  return pass ? t('wv.rowPass') : t('wv.rowFail');
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
