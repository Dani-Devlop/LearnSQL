/* schema-viz.js — دیاگرام زندهٔ اسکیما با هایلایت ستون‌های درگیر در کوئری کاربر */

import { t } from '../../core/i18n.js';
import { replaceOutsideStrings } from '../../core/tokenizer.js';

export function renderSchema(container, { level, engine, sql, notes = null }) {
  const handle = engine.createFresh(level.db, level.preSQL || null);
  const tables = handle.ctx.registry.describe();
  if (!tables.length) {
    container.innerHTML = `<div class="viz-empty">${t('viz.emptyDb')}</div>`;
    if (notes && notes.intro) {
      const hint = document.createElement('div');
      hint.className = 'schema-notes';
      hint.innerHTML = `<div class="schema-notes-title">${t('viz.schemaMapShort')}</div><p class="sn-intro">${escapeHtml(notes.intro)}</p>`;
      container.appendChild(hint);
    }
    return;
  }
  const used = collectUsedColumns(sql, tables);

  const wrap = document.createElement('div');
  wrap.className = 'schema-wrap';
  // چیدمان: جدول‌ها در دو ردیف flex
  const grid = document.createElement('div');
  grid.className = 'schema-grid';
  const positions = [];
  for (const t of tables) {
    const box = document.createElement('div');
    box.className = 'schema-table';
    box.dataset.table = t.name.toLowerCase();
    const title = document.createElement('div');
    title.className = 'st-title';
    title.textContent = t.name;
    box.appendChild(title);
    for (const c of t.columns) {
      const row = document.createElement('div');
      const isUsed = used.has((t.name + '.' + c.name).toLowerCase()) || used.has(c.name.toLowerCase());
      row.className = 'st-col' + (isUsed ? ' used' : '') + (c.pk ? ' pk' : '');
      row.dataset.key = (t.name + '.' + c.name).toLowerCase();
      row.innerHTML = `<span class="col-name">${c.name}</span>
        <span class="col-type">${c.identity ? 'IDENTITY ' : ''}${c.type}</span>`;
      box.appendChild(row);
    }
    grid.appendChild(box);
    positions.push({ name: t.name, el: box });
  }
  wrap.appendChild(grid);

  // خطوط FK با SVG
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'schema-lines');
  wrap.appendChild(svg);
  container.appendChild(wrap);

  // توضیح فارسی نقشه: هر جدول چیکار می‌کند و جدول‌ها چطور به هم وصل‌اند
  if (notes && ((notes.tables && notes.tables.length) || notes.intro)) {
    const box = document.createElement('details');
    box.className = 'schema-notes';
    box.open = true;
    const present = new Set(tables.map(t => t.name.toLowerCase()));
    const roleLines = (notes.tables || []).filter(t => present.has(t.name.toLowerCase()));
    box.innerHTML = `
      <summary class="schema-notes-title">${t('viz.schemaMap')}</summary>
      <div class="schema-notes-body">
        ${notes.intro ? `<p class="sn-intro">${escapeHtml(notes.intro)}</p>` : ''}
        ${roleLines.length ? roleLines.map(t => `
          <div class="sn-line"><b dir="ltr">${escapeHtml(t.name)}</b><span> — ${escapeHtml(t.what)}</span></div>`).join('')
          : `<div class="sn-line sn-muted">${t('viz.createSelf')}</div>`}
        ${(notes.relations || []).length && roleLines.length ? `
          <div class="sn-rels-title">${t('ld.schemaRels')}</div>
          ${notes.relations.map(r => `<div class="sn-rel">${escapeHtml(r)}</div>`).join('')}` : ''}
      </div>`;
    container.appendChild(box);
  }

  requestAnimationFrame(() => {
    const wr = wrap.getBoundingClientRect();
    svg.setAttribute('width', wr.width);
    svg.setAttribute('height', wr.height);
    for (const t of tables) {
      for (const fk of t.fks) {
        const fromEl = grid.querySelector(`[data-key="${t.name.toLowerCase()}.${fk.from.toLowerCase()}"]`);
        const toEl = grid.querySelector(`[data-key="${fk.to.toLowerCase()}.${(fk.toCol || '').toLowerCase()}"]`)
          || grid.querySelector(`[data-table="${fk.to.toLowerCase()}"] .st-title`);
        if (!fromEl || !toEl) continue;
        const a = fromEl.getBoundingClientRect();
        const b = toEl.getBoundingClientRect();
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const x1 = a.left - wr.left + a.width, y1 = a.top - wr.top + a.height / 2;
        const x2 = b.left - wr.left, y2 = b.top - wr.top + b.height / 2;
        const mx = (x1 + x2) / 2;
        line.setAttribute('d', `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`);
        line.setAttribute('class', 'fk-line');
        svg.appendChild(line);
      }
    }
  });
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function collectUsedColumns(sql, tables) {
  const used = new Set();
  if (!sql) return used;
  const noStr = sql.replace(/'(?:[^']|'')*'/g, "''");
  for (const t of tables) {
    for (const c of t.columns) {
      const re = new RegExp(`\\b${t.name}\\s*\\.\\s*${c.name}\\b`, 'i');
      if (re.test(noStr)) used.add((t.name + '.' + c.name).toLowerCase());
      else if (new RegExp(`\\b${c.name}\\b`, 'i').test(noStr)) used.add(c.name.toLowerCase());
    }
  }
  return used;
}
