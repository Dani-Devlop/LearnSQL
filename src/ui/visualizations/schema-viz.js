/* schema-viz.js — live schema diagram:
   1) always shows the CURRENT database state (not the seed) — so the learner's
      CREATE/INSERT statements appear here immediately;
   2) after every run it diffs against the previous view and animates the change:
      new table pops in green, dropped table fades out as a ghost, new columns flash,
      row-count badges pulse with +N / -N. You literally watch SQL working. */

import { replaceOutsideStrings } from '../../core/tokenizer.js';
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
          name: c.name, type: c.type, pk: !!c.pk, identity: !!c.identity,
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
    title.innerHTML = `<span>${escapeHtml(tb.name)}</span>
      <span class="st-rows${delta ? (delta > 0 ? ' up' : ' down') : ''}" title="${escapeHtml(t('viz.rows'))}">${delta
        ? (delta > 0 ? `+${delta}` : delta) : ''} ${t('viz.rows').replace('{n}', tb.rows)}</span>`;
    box.appendChild(title);
    for (const c of tb.cols) {
      const row = document.createElement('div');
      const isUsed = used.has((tb.name + '.' + c.name).toLowerCase()) || used.has(c.name.toLowerCase());
      const colNew = changes.newCols.get(tb.name.toLowerCase())?.has(c.name.toLowerCase());
      row.className = 'st-col' + (isUsed ? ' used' : '') + (c.pk ? ' pk' : '') + (colNew ? ' st-col-new' : '');
      row.dataset.key = (tb.name + '.' + c.name).toLowerCase();
      row.innerHTML = `<span class="col-name">${escapeHtml(c.name)}</span>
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
      for (const tb of tables) {
        const src = handle.ctx.registry.describe().find(x => x.name === tb.name);
        if (!src) continue;
        for (const fk of src.fks) {
          const fromEl = grid.querySelector(`[data-key="${tb.name.toLowerCase()}.${fk.from.toLowerCase()}"]`);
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
          line.setAttribute('class', 'fk-line' + (changes.newTables.has(tb.name.toLowerCase()) || changes.newTables.has(fk.to.toLowerCase()) ? ' fk-line-new' : ''));
          svg.appendChild(line);
        }
      }
    }, animate ? 420 : 30);
  });

  lastSnap = { db: level.db, tables: snap };
  return { structuralChange: changes.structural, changes };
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
