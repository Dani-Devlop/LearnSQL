/* viz.js — دیسپچر و کمکی‌های مشترک پنل بصری */

import { t } from '../../core/i18n.js';
import { stripComments } from '../../core/tokenizer.js';
import { renderSchema } from './schema-viz.js';
import { renderJoin } from './join-viz.js';
import { renderWhere } from './where-viz.js';
import { renderGroupBy } from './groupby-viz.js';
import { renderUnion } from './union-viz.js';
import { renderSubquery } from './subquery-viz.js';
import { renderExecOrder } from './execorder-viz.js';

const MAP = {
  'join-animation': renderJoin,
  'where-animation': renderWhere,
  'groupby-animation': renderGroupBy,
  'union-animation': renderUnion,
  'subquery-animation': renderSubquery,
  'execution-order-animation': renderExecOrder,
};

// کلید دیکشنری عنوان هر نوع انیمیشن؛ در لحظهٔ فراخوانی ترجمه می‌شود (دیکشنری async بار می‌شود)
const TITLE_KEYS = {
  'join-animation': 'join',
  'where-animation': 'where',
  'groupby-animation': 'groupby',
  'union-animation': 'union',
  'subquery-animation': 'subquery',
  'execution-order-animation': 'execorder',
};
const vizTitle = (kind) => t(kind && TITLE_KEYS[kind] ? 'viz.title.' + TITLE_KEYS[kind] : 'viz.title.schema');

export function renderVisualization(container, level, engine, userSQL, { replay = false, notes = null, animate = false } = {}) {
  container.innerHTML = '';
  const kind = level && MAP[level.visual] ? level.visual : null;
  const head = document.createElement('div');
  head.className = 'viz-head';
  head.innerHTML = `
    <span class="viz-title">${vizTitle(kind)}</span>
    <span class="viz-head-btns">
      <button class="btn-mini" id="viz-replay" title="${t('viz.replay')}">↻</button>
      <button class="btn-mini viz-close" id="viz-close" title="${t('viz.close')}">✕</button>
    </span>`;
  container.appendChild(head);
  const body = document.createElement('div');
  body.className = 'viz-body';
  container.appendChild(body);
  head.querySelector('#viz-replay').addEventListener('click', () => renderVisualization(container, level, engine, userSQL, { replay: true, notes }));
  head.querySelector('#viz-close').addEventListener('click', () => {
    document.body.classList.remove('viz-open');
    const bd = document.getElementById('drawer-backdrop');
    if (bd) bd.classList.add('hidden');
  });
  // live badge: the panel was just re-rendered after a run
  if (animate && !kind) {
    const live = document.createElement('span');
    live.className = 'viz-live';
    live.textContent = t('viz.live');
    head.querySelector('.viz-head-btns').prepend(live);
  }

  try {
    if (kind && MAP[kind]) return MAP[kind](body, { level, engine, sql: userSQL || '', replay });
    return renderSchema(body, { level, engine, sql: userSQL || '', notes, animate });
  } catch (e) {
    body.innerHTML = `<div class="viz-error">${t('viz.error', { msg: String(e.message || e) })}</div>`;
    return null;
  }
}

/* ---------- کمکی‌های مشترک ---------- */

/** پارس سادهٔ قطعات SELECT (برای کوئری‌های آموزشی؛ کامنت‌ها حذف می‌شوند) */
export function parseQueryParts(sqlRaw) {
  const s = stripComments(sqlRaw).replace(/;\s*$/, '').trim();
  const out = { select: '', from: '', join: null, joins: [], where: '', groupBy: '', having: '', orderBy: '', unions: null };
  // ترتیب از آخر به اول برای برش درست
  const orderByRe = /\bORDER\s+BY\b/i;
  const havingRe = /\bHAVING\b/i;
  const groupByRe = /\bGROUP\s+BY\b/i;
  const whereRe = /\bWHERE\b/i;
  const fromRe = /\bFROM\b/i;

  let rest = s;
  let m = rest.match(orderByRe);
  if (m) { out.orderBy = rest.slice(m.index + m[0].length); rest = rest.slice(0, m.index); }
  m = rest.match(havingRe);
  if (m) { out.having = rest.slice(m.index + m[0].length); rest = rest.slice(0, m.index); }
  m = rest.match(groupByRe);
  if (m) { out.groupBy = rest.slice(m.index + m[0].length); rest = rest.slice(0, m.index); }
  m = rest.match(whereRe);
  if (m) { out.where = rest.slice(m.index + m[0].length); rest = rest.slice(0, m.index); }
  m = rest.match(fromRe);
  if (m) { out.from = rest.slice(m.index + m[0].length); out.select = rest.slice(0, m.index).replace(/^\s*SELECT\s+/i, ''); }
  else out.select = rest.replace(/^\s*SELECT\s+/i, '');

  // JOIN اول
  const j2 = out.from.match(/\b(LEFT|RIGHT|FULL|INNER)\s+(?:OUTER\s+)?JOIN\s+([#.\[\]\w"]+)(?:\s+(?:AS\s+)?([A-Za-z_][\w]*))?\s+ON\s+([\s\S]+)$/i);
  if (j2) {
    out.join = { type: j2[1].toUpperCase(), table: cleanT(j2[2]), alias: j2[3] || j2[2], on: j2[4] };
    const leftPart = out.from.slice(0, j2.index).trim();
    const lm = leftPart.match(/^([#.\[\]\w"]+)(?:\s+(?:AS\s+)?([A-Za-z_][\w]*))?$/);
    if (lm) { out.fromTable = cleanT(lm[1]); out.fromAlias = lm[2] || lm[1]; }
    else { out.fromTable = leftPart; out.fromAlias = leftPart; }
    const onm = out.join.on.match(/^\s*([\w"'\[\]]+)\s*(\.\s*[\w"'\[\]]+)?\s*=\s*([\w"'\[\]]+)\s*(\.\s*[\w"'\[\]]+)?\s*$/);
    if (onm) {
      out.join.leftCol = (onm[2] || '.' + onm[1]).split('.').pop().replace(/["\[\]]/g, '');
      out.join.rightCol = (onm[4] || '.' + onm[3]).split('.').pop().replace(/["\[\]]/g, '');
    }
  } else {
    const fm = out.from.match(/^\s*([#.\[\]\w"]+)(?:\s+(?:AS\s+)?([A-Za-z_][\w]*))?/);
    if (fm) { out.fromTable = cleanT(fm[1]); out.fromAlias = fm[2] || fm[1]; }
  }

  // UNION ها
  if (/\bUNION\b/i.test(s)) {
    out.unions = s.split(/\bUNION\s+ALL\b/i).flatMap(part => part.split(/\bUNION\b/i)).map(x => x.trim()).filter(Boolean);
  }
  return out;
}

function cleanT(t) { return t.replace(/["\[\]]/g, '').replace(/^dbo\./i, ''); }

/** فرست (handle, db) برای سطح مرحله */
export function freshHandle(engine, level) {
  return engine.createFresh(level.db, level.preSQL || null);
}

/** rows(handle, sql, limit) */
export function fetchRows(handle, sql, limit = 8) {
  const q = limit ? `SELECT * FROM (${sql}) LIMIT ${limit}` : sql;
  const r = handle.raw.exec(q);
  if (!r.length) return { columns: [], rows: [] };
  return { columns: r[r.length - 1].columns, rows: r[r.length - 1].values };
}

const LIT = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};

/** شرط WHERE را روی یک سطر ارزیابی می‌کند با استفاده از موتور SQLite (جایگزینی ستون‌ها با لیترال) */
export function evalCondOnRow(handle, cond, columns, row) {
  const map = new Map();
  columns.forEach((c, i) => map.set(c.toLowerCase(), row[i]));
  const substituted = replaceOutsideStrings(cond, /([A-Za-z_][\w"'\[\]]*(?:\s*\.\s*[A-Za-z_][\w"'\[\]]*)?)/g, (m0) => {
    const segs = m0.split('.');
    const name = segs[segs.length - 1].replace(/["'\[\]\s]/g, '');
    if (map.has(name.toLowerCase())) return LIT(map.get(name.toLowerCase()));
    return m0;
  });
  try {
    const r = handle.raw.exec(`SELECT CASE WHEN (${substituted}) THEN 1 ELSE 0 END AS pass`);
    return !!(r.length && r[0].values[0] && r[0].values[0][0] === 1);
  } catch {
    return null; // نتوانست ارزیابی کند
  }
}

export function cellHtml(v) {
  if (v === null || v === undefined) return '<span class="null-cell">NULL</span>';
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
