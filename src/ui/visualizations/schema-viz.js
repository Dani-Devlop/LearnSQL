/* schema-viz.js — live schema diagram (redesigned for clarity):
   - deterministic card grid: every table is a card with a title bar, PK 🔑 / FK 🔗 badges
     and clean column rows — big enough to read on a phone;
   - FK relationships are drawn as SOLID accent-colored curves with an arrowhead plus a
     label in the middle (`fromCol → toCol`), anchored column-to-column and
     direction-aware (works when cards stack vertically on narrow screens too);
   - hovering a card highlights only its own FK curves;
   - keeps the live diff: new table pops in green, dropped table fades as a ghost,
     new columns flash, row-count badges pulse with +N / -N. */

import { t } from '../../core/i18n.js';

let lastSnap = null; // { db, tables: Map name -> {cols, rows} }

export function resetSchemaViz() { lastSnap = null; }

function snapshotTables(handle) {
  const snap = new Map();
  try {
    for (const tb of handle.ctx.registry.describe()) {
      let rows = 0;
      try {
        const r = handle.raw.exec(`SELECT COUNT(*) FROM "${tb.name}"`);
        rows = (r.length && r[0].values.length) ? Number(r[0].values[0][0]) || 0 : 0;
      } catch { rows = 0; }
      snap.set(tb.name.toLowerCase(), {
        name: tb.name,
        rows,
        cols: tb.columns.map(c => ({
          name: c.name, type: c.type, pk: !!c.pk, identity: !!c.identity, fk: !!c.fk,
        })),
      });
    }
  } catch { /* empty db */ }
  return snap;
}

export function renderSchema(container, { level, engine, sql, notes = null, animate = false } = {}) {
  const handle = engine.dbs.get(level.db) || engine.createFresh(level.db, level.preSQL || null);
  const snap = snapshotTables(handle);
  const tables = [...snap.values()];

  const prev = (animate && lastSnap && lastSnap.db === level.db) ? lastSnap.tables : null;

  if (!tables.length) {
    container.innerHTML = `<div class="viz-empty">${t('viz.emptyDb')}</div>`;
    if (prev && prev.size) {
      const ghost = document.createElement('div');
      ghost.className = 'schema-grid';
      for (const [, tb] of prev) {
        const g = document.createElement('div');
        g.className = 'schema-table st-gone';
        g.innerHTML = `<div class="st-title">${escapeHtml(tb.name)}</div>
          <div class="st-gone-label">${t('viz.dropped')}</div>`;
        ghost.appendChild(g);
      }
      container.appendChild(ghost);
      setTimeout(() => ghost.remove(), 1600);
    }
    if (notes && notes.intro) {
      const hint = document.createElement('div');
      hint.className = 'schema-notes';
      hint.innerHTML = `<div class="schema-notes-title">${t('viz.schemaMapShort')}</div><p class="sn-intro">${escapeHtml(notes.intro)}</p>`;
      container.appendChild(hint);
    }
    lastSnap = { db: level.db, tables: snap };
    return { structuralChange: prev && prev.size > 0 };
  }

  const used = collectUsedColumns(sql, tables);
  const changes = diffVsPrev(prev, snap);
  const fkPairs = collectFkPairs(handle, tables);

  const wrap = document.createElement('div');
  wrap.className = 'schema-wrap';
  const grid = document.createElement('div');
  grid.className = 'schema-grid';
  for (const tb of tables) {
    const isNew = changes.newTables.has(tb.name.toLowerCase());
    const box = document.createElement('div');
    box.className = 'schema-table' + (isNew ? ' st-new' : '');
    box.dataset.table = tb.name.toLowerCase();
    const delta = changes.rowDelta.get(tb.name.toLowerCase());
    const title = document.createElement('div');
    title.className = 'st-title';
    title.innerHTML = `<span class="st-name">${escapeHtml(tb.name)}</span>
      <span class="st-rows${delta ? (delta > 0 ? ' up' : ' down') : ''}" title="${escapeHtml(t('viz.rows'))}">${delta
        ? (delta > 0 ? `+${delta}` : delta) : ''} ${t('viz.rows').replace('{n}', tb.rows)}</span>`;
    box.appendChild(title);
    for (const c of tb.cols) {
      const row = document.createElement('div');
      const isUsed = used.has((tb.name + '.' + c.name).toLowerCase()) || used.has(c.name.toLowerCase());
      const colNew = changes.newCols.get(tb.name.toLowerCase())?.has(c.name.toLowerCase());
      row.className = 'st-col' + (isUsed ? ' used' : '') + (c.pk ? ' pk' : '') + (c.fk ? ' fkc' : '') + (colNew ? ' st-col-new' : '');
      row.dataset.key = (tb.name + '.' + c.name).toLowerCase();
      const badges = (c.pk ? '<span class="st-badge bpk">PK</span>' : '') + (c.fk ? '<span class="st-badge bfk">FK</span>' : '');
      row.innerHTML = `<span class="col-name">${escapeHtml(c.name)}${badges}</span>
        <span class="col-type">${c.identity ? 'IDENTITY ' : ''}${escapeHtml(c.type)}</span>`;
      box.appendChild(row);
    }
    grid.appendChild(box);
  }

  for (const g of changes.goneTables) {
    const ghost = document.createElement('div');
    ghost.className = 'schema-table st-gone';
    ghost.innerHTML = `<div class="st-title">${escapeHtml(g.name)}</div>
      <div class="st-gone-label">${t('viz.dropped')} ✕</div>`;
    grid.appendChild(ghost);
    setTimeout(() => { ghost.style.opacity = '0'; ghost.style.transform = 'scale(.85)'; }, 900);
    setTimeout(() => ghost.remove(), 1800);
  }

  wrap.appendChild(grid);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'schema-lines');
  svg.innerHTML = `<defs><marker id="fkArrow" viewBox="0 0 10 10" refX="8.5" refY="5"
      markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" class="fk-arrow"></path></marker></defs>`;
  wrap.appendChild(svg);
  container.appendChild(wrap);

  if (notes && ((notes.tables && notes.tables.length) || notes.intro)) {
    const box = document.createElement('details');
    box.className = 'schema-notes';
    box.open = true;
    const present = new Set(tables.map(tb => tb.name.toLowerCase()));
    const roleLines = (notes.tables || []).filter(tb => present.has(tb.name.toLowerCase()));
    box.innerHTML = `
      <summary class="schema-notes-title">${t('viz.schemaMap')}</summary>
      <div class="schema-notes-body">
        ${notes.intro ? `<p class="sn-intro">${escapeHtml(notes.intro)}</p>` : ''}
        ${roleLines.length ? roleLines.map(tb => `
          <div class="sn-line"><b dir="ltr">${escapeHtml(tb.name)}</b><span> — ${escapeHtml(tb.what)}</span></div>`).join('')
          : `<div class="sn-line sn-muted">${t('viz.createSelf')}</div>`}
        ${(notes.relations || []).length && roleLines.length ? `
          <div class="sn-rels-title">${t('ld.schemaRels')}</div>
          ${notes.relations.map(r => `<div class="sn-rel">${escapeHtml(r)}</div>`).join('')}` : ''}
      </div>`;
    container.appendChild(box);
  }

  requestAnimationFrame(() => {
    setTimeout(() => {
      const wr = wrap.getBoundingClientRect();
      if (!wr.width) return;
      svg.setAttribute('width', wr.width);
      svg.setAttribute('height', wr.height);
      for (const pair of fkPairs) {
        const fromEl = grid.querySelector(`[data-key="${pair.fromTable.toLowerCase()}.${pair.fromCol.toLowerCase()}"]`)
          || grid.querySelector(`[data-table="${pair.fromTable.toLowerCase()}"] .st-title`);
        const toEl = grid.querySelector(`[data-key="${pair.toTable.toLowerCase()}.${pair.toCol.toLowerCase()}"]`)
          || grid.querySelector(`[data-table="${pair.toTable.toLowerCase()}"] .st-title`);
        if (!fromEl || !toEl) continue;
        drawFkLine(svg, grid, wr, pair, fromEl, toEl, changes);
      }
      wireHover(grid, svg);
    }, animate ? 420 : 30);
  });

  lastSnap = { db: level.db, tables: snap };
  return { structuralChange: changes.structural, changes };
}

/** همهٔ رابطه‌های FK با نام جدول‌ها (handle.ctx.registry.describe بر اساس نام واقعی) */
function collectFkPairs(handle, tables) {
  const present = new Set(tables.map(tb => tb.name.toLowerCase()));
  const pairs = [];
  try {
    for (const tb of handle.ctx.registry.describe()) {
      if (!present.has(tb.name.toLowerCase())) continue;
      for (const fk of tb.fks) {
        if (!present.has(String(fk.to).toLowerCase())) continue;
        pairs.push({ fromTable: tb.name, fromCol: fk.from, toTable: String(fk.to), toCol: String(fk.toCol || 'id') });
      }
    }
  } catch { /* no fks */ }
  return pairs;
}

/** یک منحنی FK با جهت درست (عمودی/افقی)، فلش و برچسب from→to */
function drawFkLine(svg, grid, wr, pair, fromEl, toEl, changes) {
  const a = relRect(fromEl, wr);
  const b = relRect(toEl, wr);
  const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  const bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  const dx = bc.x - ac.x, dy = bc.y - ac.y;
  let p1, p2, c1, c2;
  if (Math.abs(dy) >= Math.abs(dx)) {
    // اتصال عمودی (کارت‌ها زیر هم‌اند)
    if (dy > 0) { p1 = { x: ac.x, y: a.bottom }; p2 = { x: bc.x, y: b.top }; c1 = { x: ac.x, y: a.bottom + 34 }; c2 = { x: bc.x, y: Math.max(b.top - 34, p1.y + 8) }; }
    else { p1 = { x: ac.x, y: a.top }; p2 = { x: bc.x, y: b.bottom }; c1 = { x: ac.x, y: a.top - 34 }; c2 = { x: bc.x, y: Math.min(b.bottom + 34, p1.y - 8) }; }
  } else if (dx > 0) {
    // هدف سمت راست
    p1 = { x: a.right, y: ac.y }; p2 = { x: b.left, y: bc.y };
    c1 = { x: Math.min(a.right + 44, wr.width - 4), y: ac.y }; c2 = { x: Math.max(b.left - 44, 4), y: bc.y };
  } else {
    // هدف سمت چپ
    p1 = { x: a.left, y: ac.y }; p2 = { x: b.right, y: bc.y };
    c1 = { x: Math.max(a.left - 44, 4), y: ac.y }; c2 = { x: Math.min(b.right + 44, wr.width - 4), y: bc.y };
  }
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`);
  const isNew = changes.newTables && (changes.newTables.has(pair.fromTable.toLowerCase()) || changes.newTables.has(pair.toTable.toLowerCase()));
  path.setAttribute('class', 'fk-line' + (isNew ? ' fk-line-new' : ''));
  path.setAttribute('marker-end', 'url(#fkArrow)');
  path.dataset.a = pair.fromTable.toLowerCase();
  path.dataset.b = pair.toTable.toLowerCase();
  path.dataset.ka = (pair.fromTable + '.' + pair.fromCol).toLowerCase();
  path.dataset.kb = (pair.toTable + '.' + pair.toCol).toLowerCase();
  svg.appendChild(path);

  // برچسب وسط خط: PersonID → PersonID
  try {
    const len = path.getTotalLength();
    const mid = path.getPointAtLength(len * 0.5);
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', mid.x);
    label.setAttribute('y', mid.y - 5);
    label.setAttribute('class', 'fk-label');
    label.setAttribute('text-anchor', 'middle');
    label.dataset.a = pair.fromTable.toLowerCase();
    label.dataset.b = pair.toTable.toLowerCase();
    label.textContent = `${pair.fromCol} → ${pair.toTable}.${pair.toCol}`;
    svg.appendChild(label);
  } catch { /* svg metrics unavailable */ }
}

function relRect(el, wr) {
  const r = el.getBoundingClientRect();
  return { left: r.left - wr.left, right: r.right - wr.left, top: r.top - wr.top, bottom: r.bottom - wr.top, width: r.width, height: r.height };
}

/** هاور روی کارت جدول: فقط خط‌های همان جدول روشن، بقیه کم‌رنگ */
function wireHover(grid, svg) {
  const lines = () => [...svg.querySelectorAll('.fk-line, .fk-label')];
  grid.querySelectorAll('.schema-table').forEach(card => {
    card.addEventListener('mouseenter', () => {
      const name = card.dataset.table;
      lines().forEach(l => l.classList.toggle('fk-dim', !(l.dataset.a === name || l.dataset.b === name)));
    });
    card.addEventListener('mouseleave', () => {
      lines().forEach(l => l.classList.remove('fk-dim'));
    });
  });
}

function diffVsPrev(prev, snap) {
  const out = { newTables: new Set(), goneTables: [], newCols: new Map(), rowDelta: new Map(), structural: false };
  if (!prev) return out;
  for (const [key, tb] of snap) {
    const old = prev.get(key);
    if (!old) { out.newTables.add(key); out.structural = true; continue; }
    const oldCols = new Set(old.cols.map(c => c.name.toLowerCase()));
    const fresh = new Set();
    for (const c of tb.cols) {
      if (!oldCols.has(c.name.toLowerCase())) { fresh.add(c.name.toLowerCase()); out.structural = true; }
    }
    if (fresh.size) out.newCols.set(key, fresh);
    const d = tb.rows - old.rows;
    if (d !== 0) out.rowDelta.set(key, d);
  }
  for (const [key, tb] of prev) {
    if (!snap.has(key)) { out.goneTables.push(tb); out.structural = true; }
  }
  return out;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function collectUsedColumns(sql, tables) {
  const used = new Set();
  if (!sql) return used;
  const noStr = sql.replace(/'(?:[^']|'')*'/g, "''");
  for (const tb of tables) {
    for (const c of tb.cols) {
      const re = new RegExp(`\\b${tb.name}\\s*\\.\\s*${c.name}\\b`, 'i');
      if (re.test(noStr)) used.add((tb.name + '.' + c.name).toLowerCase());
      else if (new RegExp(`\\b${c.name}\\b`, 'i').test(noStr)) used.add(c.name.toLowerCase());
    }
  }
  return used;
}
