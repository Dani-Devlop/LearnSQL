/* run-feedback.js — بازخورد فوری اجرا:
   بعد از زدن «اجرا» (نه «ثبت جواب») کاربر باید بلافاصله ببیند:
   - اگر کد اشتباه بود → کارت خطای قرمز واضح (چه اشتباهی، چرا، چطور درستش کند)
   - اگر درست بود → کارت سبز موفقیت + پیش‌نمایش زندهٔ جدولی که تغییر کرده
     (سطرهای جدید سبز، سلول‌های تغییر کرده زرد، تعداد حذف‌شده‌ها) */

/** عکس فوری از همهٔ جدول‌های دیتابیس: name → { cols, rows: [[...]] } */
export function snapshotDb(handle, maxRows = 400) {
  const snap = new Map();
  try {
    for (const t of handle.ctx.registry.describe()) {
      let rows = [];
      try {
        const r = handle.raw.exec(`SELECT * FROM "${t.name}" LIMIT ${maxRows}`);
        rows = (r.length) ? r[r.length - 1].values : [];
      } catch { rows = []; }
      snap.set(t.name.toLowerCase(), {
        name: t.name,
        cols: t.columns.map(c => c.name),
        rows: rows.map(r => r.map(v => (v == null ? null : (typeof v === 'number' ? v : String(v))))),
      });
    }
  } catch { /* خالی */ }
  return snap;
}

/** کدام جدول‌ها با این اسکریپت تغییر می‌کنند؟ (بر اساس متن دستورها) */
export function findAffectedTables(statements) {
  const out = [];
  const seen = new Set();
  const push = (name) => {
    if (!name) return;
    const clean = String(name).replace(/["\[\]`]/g, '').replace(/^dbo\./i, '').trim();
    const k = clean.toLowerCase();
    if (k && !seen.has(k)) { seen.add(k); out.push(clean); }
  };
  for (const st of statements || []) {
    const sql = String(st.original || '');
    const m =
      sql.match(/\bINSERT\s+INTO\s+([#.\[\]\w"]+)/i) ||
      sql.match(/\bUPDATE\s+([#.\[\]\w"]+)/i) ||
      sql.match(/\bDELETE\s+FROM\s+([#.\[\]\w"]+)/i) ||
      sql.match(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([#.\[\]\w"]+)/i) ||
      sql.match(/\bALTER\s+TABLE\s+([#.\[\]\w"]+)/i) ||
      sql.match(/\bTRUNCATE\s+TABLE\s+([#.\[\]\w"]+)/i) ||
      sql.match(/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([#.\[\]\w"]+)/i);
    if (m) push(m[1]);
  }
  return out;
}

/** تفاوت دو عکس: چه سطرهایی آمد، کدام سلول‌ها عوض شد، چند سطر رفت */
export function diffSnapshots(before, after) {
  const out = {};
  if (!before || !after) return out;
  for (const [key, now] of after) {
    const old = before.get(key);
    if (!old) {
      out[key] = { name: now.name, created: true, added: now.rows, changedCells: [], removedCount: 0, rows: now.rows, cols: now.cols };
      continue;
    }
    const oldKeys = old.rows.map(r => JSON.stringify(r));
    const newKeys = now.rows.map(r => JSON.stringify(r));
    const oldKeySet = new Set(oldKeys);
    const newKeySet = new Set(newKeys);
    const addedIdx = [];
    now.rows.forEach((r, i) => { if (!oldKeySet.has(newKeys[i])) addedIdx.push(i); });
    let removedCount = 0;
    old.rows.forEach((r, i) => { if (!newKeySet.has(oldKeys[i])) removedCount++; });
    // اگر تعداد سطرها یکی است و ترتیب هم سرجایش است، سلول‌به‌سلول مقایسه می‌کنیم (حالت UPDATE)
    const changedCells = [];
    if (old.rows.length === now.rows.length && addedIdx.length === 0 && removedCount === 0) {
      for (let i = 0; i < now.rows.length; i++) {
        for (let j = 0; j < now.cols.length; j++) {
          if (j < old.rows[i].length && String(now.rows[i][j]) !== String(old.rows[i][j])) {
            changedCells.push([i, j]);
          }
        }
      }
    }
    if (addedIdx.length || removedCount || changedCells.length) {
      out[key] = { name: now.name, created: false, addedIdx, added: addedIdx.map(i => now.rows[i]), changedCells, removedCount, rows: now.rows, cols: now.cols };
    }
  }
  for (const [key, old] of (before || new Map())) {
    if (after && !after.has(key)) out[key] = { name: old.name, dropped: true };
  }
  return out;
}

/** کارت سبز/قرمز «چه اتفاقی افتاد» + پیش‌نمایش جدول تغییر کرده */
export function renderFeedback(container, { result, diff, escapeHtml, fmtCell, labels }) {
  const L = labels;
  const affected = findAffectedTables(result.statements);

  if (result.error) {
    const card = document.createElement('div');
    card.className = 'fb-card fb-err';
    card.innerHTML = `
      <div class="fb-head">✖ ${L.errorTitle}</div>
      <div class="fb-err-title" dir="ltr">${escapeHtml(result.error.title)}</div>
      <div class="fb-row"><b>${L.why}</b> ${escapeHtml(result.error.why)}</div>
      ${result.error.fix ? `<div class="fb-row"><b>${L.fix}</b> ${escapeHtml(result.error.fix)}</div>` : ''}
      <div class="fb-hint">${L.errorHint}</div>`;
    container.appendChild(card);
    return { isError: true, affected };
  }

  // خطا نداریم؛ اگر نتیجهٔ SELECT داشتیم خود گرید جدا رندر می‌شود، اینجا کارت موفقیت DML/DDL است
  if (!result.resultSets.length) {
    const card = document.createElement('div');
    card.className = 'fb-card fb-ok';
    const msgs = result.messages.filter(m => m.type !== 'info' || /دیتابیس جاری/.test(m.text) === false);
    const headline = (result.messages.filter(m => m.type === 'success').slice(-1)[0] || {}).text || L.done;
    card.innerHTML = `
      <div class="fb-head">✔ ${L.okTitle}</div>
      <div class="fb-ok-line">${escapeHtml(headline)}</div>
      ${msgs.filter(m => m !== (result.messages.filter(x => x.type === 'success').slice(-1)[0])).length
        ? `<div class="fb-msgs">${msgs.map(m => `<div class="fb-msg">${escapeHtml(m.text)}</div>`).join('')}</div>` : ''}
      ${!affected.length ? `<div class="fb-hint">${L.selectHint}</div>` : ''}`;
    container.appendChild(card);

    // پیش‌نمایش زندهٔ جدول‌های تغییر کرده
    for (const tbl of affected) {
      const d = diff[tbl.toLowerCase()];
      if (d && d.dropped) {
        const b = document.createElement('div');
        b.className = 'fb-card fb-warn';
        b.innerHTML = `<div class="fb-head">🗑</div><div class="fb-ok-line">${(L.dropped || '').replace('{t}', escapeHtml(d.name))}</div>`;
        container.appendChild(b);
        continue;
      }
      if (!d) continue;
      const box = document.createElement('div');
      box.className = 'fb-preview';
      const headBits = [];
      if (d.created) headBits.push((L.created || '').replace('{t}', `<b dir="ltr">${escapeHtml(d.name)}</b>`));
      if (d.added && d.added.length) headBits.push((L.added || '').replace('{n}', `<b>${d.added.length}</b>`));
      if (d.removedCount) headBits.push((L.removed || '').replace('{n}', `<b>${d.removedCount}</b>`));
      if (d.changedCells && d.changedCells.length) headBits.push((L.updated || '').replace('{n}', `<b>${d.changedCells.length}</b>`));
      box.innerHTML = `<div class="fb-preview-title">👁 ${(L.preview || '').replace('{t}', `<b dir="ltr">${escapeHtml(d.name)}</b>`)}</div>
        ${headBits.length ? `<div class="fb-preview-sub">${headBits.join(' • ')}</div>` : ''}`;
      box.appendChild(buildTable(d, fmtCell, L));
      container.appendChild(box);
    }
    return { isError: false, affected };
  }
  return { isError: false, affected };
}

function buildTable(d, fmtCell, L) {
  const wrap = document.createElement('div');
  wrap.className = 'grid-scroll';
  const table = document.createElement('table');
  table.className = 'result-grid fb-grid';
  table.dir = 'ltr';
  const thead = document.createElement('thead');
  const trh = document.createElement('tr');
  const thN = document.createElement('th');
  thN.textContent = '#';
  trh.appendChild(thN);
  for (const c of d.cols) {
    const th = document.createElement('th');
    th.textContent = c;
    trh.appendChild(th);
  }
  thead.appendChild(trh);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  const changedMap = new Set((d.changedCells || []).map(([i, j]) => i + ':' + j));
  d.rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    if (d.addedIdx && d.addedIdx.includes(i)) tr.className = 'row-new';
    const tdN = document.createElement('td');
    tdN.className = 'row-num';
    tdN.textContent = i + 1;
    tr.appendChild(tdN);
    r.forEach((v, j) => {
      const td = document.createElement('td');
      td.innerHTML = fmtCell(v, d.cols[j]);
      if (changedMap.has(i + ':' + j)) td.classList.add('cell-changed');
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  if (!d.rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = d.cols.length + 1;
    td.className = 'grid-empty';
    td.textContent = L.emptyTable;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}
