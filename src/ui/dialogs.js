/* dialogs.js — level dialog in plain language, interactive welcome tour, toast, confirmations, confetti, glossary, learning-path picker (SQL / SQL Server + roadmap) */

import { t, fetchLocalized, getLang } from '../core/i18n.js';
import { runCoach, typeIntoEditor } from './coach.js';

export function showLevelIntro(dialogEl, level, { onStart, schemaNotes, onTryExample, onShowAnimation } = {}) {
  dialogEl.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'level-dialog';
  const schemaHtml = (schemaNotes && ((schemaNotes.tables && schemaNotes.tables.length) || schemaNotes.intro)) ? `
    <div class="ld-schema">
      ${schemaNotes.intro ? `<p class="ld-schema-intro">${escapeHtml(schemaNotes.intro)}</p>` : ''}
      ${(schemaNotes.tables || []).map(tb => `
        <div class="schema-note">
          <div class="sn-name" dir="ltr">${escapeHtml(tb.name)}</div>
          <div class="sn-body">
            <div class="sn-row"><b>${t('ld.schemaWhat')}</b> ${escapeHtml(tb.what)}</div>
            ${tb.keys ? `<div class="sn-row"><b>${t('ld.schemaKeys')}</b> ${escapeHtml(tb.keys)}</div>` : ''}
            ${tb.links ? `<div class="sn-row"><b>${t('ld.schemaLinks')}</b> ${escapeHtml(tb.links)}</div>` : ''}
          </div>
        </div>`).join('')}
      ${(schemaNotes.relations || []).length ? `
        <div class="sn-rels">
          <div class="sn-rels-title">${t('ld.schemaRels')}</div>
          ${(schemaNotes.relations || []).map(r => `<div class="sn-rel">${escapeHtml(r)}</div>`).join('')}
        </div>` : ''}
    </div>` : '';
  const teachHtml = (level.teach && level.teach.length) ? `
    <div class="ld-teach">
      ${level.teach.map((b, bi) => `
        <div class="teach-block">
          <div class="teach-k">${escapeHtml(b.t)}</div>
          <p class="teach-d">${escapeHtml(b.d)}</p>
          ${b.x ? `
          <pre class="teach-x" dir="ltr">${escapeHtml(b.x)}</pre>
          ${onTryExample ? `<button class="btn-mini try-it" data-try="${bi}">${t('ld.tryIt')}</button>` : ''}` : ''}
        </div>`).join('')}
      ${level.visual && onShowAnimation ? `<button class="btn-mini try-it try-anim" id="ld-anim">${t('ld.seeAnim')}</button>` : ''}
    </div>` : '';
  const stepsHtml = (level.steps && level.steps.length) ? `
    <div class="ld-steps-wrap">
      <div class="ld-label">${t('ld.steps')}</div>
      <ol class="ld-steps">
        ${level.steps.map(s => `<li>${escapeHtml(s)}</li>`).join('')}
      </ol>
    </div>` : '';
  box.innerHTML = `
    <div class="ld-head">
      <span class="ld-world">${level.world}${level.bonus ? ' • bonus' : ''}</span>
      <h2>${escapeHtml(level.title)}</h2>
    </div>
    ${level.story ? `
    <div class="ld-what">
      <div class="ld-label">${t('ld.what')}</div>
      <p>${escapeHtml(level.story)}</p>
    </div>` : ''}
    ${teachHtml ? `
    <details class="ld-details">
      <summary>${t('ld.learn')}</summary>
      <div class="ld-details-body">${teachHtml}</div>
    </details>` : ''}
    <div class="ld-goal">
      <div class="ld-label">${t('ld.mission')}</div>
      <p>${escapeHtml(level.task)}</p>
      ${stepsHtml}
    </div>
    <div class="ld-eval"><b>✅ ${t('eval.passWhen')}</b> ${evalText(level)}</div>
    ${level.trap ? `<div class="ld-trap">${t('ld.trap', { text: level.trap })}</div>` : ''}
    <div class="ld-actions">
      <button class="btn btn-primary btn-big" id="ld-start">${t('ld.start')}</button>
      ${level.difficulty ? `<span class="ld-diff">${t('ld.diff', { dots: '●'.repeat(level.difficulty) + '○'.repeat(5 - level.difficulty) })}</span>` : ''}
    </div>
    <p class="ld-tip">${t('ld.tip')}</p>
    ${schemaHtml ? `
    <details class="ld-details">
      <summary>${t('ld.schema')}</summary>
      <div class="ld-details-body">${schemaHtml}</div>
    </details>` : ''}`;
  dialogEl.appendChild(box);
  box.querySelector('#ld-start').addEventListener('click', () => {
    onStart();
  });
  if (onTryExample) {
    box.querySelectorAll('.try-it[data-try]').forEach(btn => {
      btn.addEventListener('click', () => {
        const b = (level.teach || [])[Number(btn.dataset.try)];
        if (b && b.x) onTryExample(b.x);
      });
    });
  }
  const animBtn = box.querySelector('#ld-anim');
  if (animBtn && onShowAnimation) animBtn.addEventListener('click', onShowAnimation);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function evalText(level) {
  const v = level.validate || {};
  if (v.mode === 'schema') return t('eval.schema');
  if (v.mode === 'dbCreated') return t('eval.dbCreated');
  if (v.postCheck) return t('eval.postCheck');
  const order = v.ordered ? t('eval.ordered') : t('eval.unordered');
  return t('eval.result', { order, cols: v.checkColumnNames ? t('eval.cols') : '' });
}

/* ---------- تور خوش‌آمد تعاملی: کد جلوی چشمت تایپ می‌شود، اجرا می‌شود و نتیجه را زنده می‌بینی ---------- */

export function showTour({ onDone, ctx } = {}) {
  const editor = ctx && ctx.editor;
  const runSQL = ctx && ctx.runSQL;
  const mobile = () => window.matchMedia('(max-width: 1100px)').matches;

  const steps = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
    emoji: ['👋', '✍️', '▶', '📋', '🗺', '✔', '💡', '🚀'][n - 1],
    title: t(`tour.i${n}`),
    text: t(`tour.x${n}`),
    target: [null, '.editor-holder', '#btn-run', '#tab-result', '.panel-viz', '#btn-submit', '#btn-hint', null][n - 1],
    nextText: n === 1 ? t('tour.go') : (n === 8 ? t('tour.start') : undefined),
    action: n === 2 ? (async () => {
      if (!editor) return;
      await typeIntoEditor(editor, 'USE certdb;\nSELECT FullName, City FROM Person;', { cps: 40 });
    }) : (n === 3 ? (async () => {
      if (runSQL) { await runSQL(); await new Promise(r => setTimeout(r, 350)); }
    }) : (n === 5 ? (async () => {
      if (mobile()) {
        document.body.classList.add('viz-open');
        const bd = document.getElementById('drawer-backdrop');
        if (bd) bd.classList.remove('hidden');
        await new Promise(r => setTimeout(r, 460));
      }
    }) : undefined)),
  }));

  runCoach(steps, { onDone, skipText: t('tour.skip') });
}

let toastTimer = null;
export function toast(message, type = 'success') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.className = 'toast show ' + type;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
}

export function confirmDialog({ title, text, okText, cancelText } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal">
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(text)}</p>
        <div class="modal-actions">
          <button class="btn btn-primary" data-ok>${escapeHtml(okText || t('ui.ok'))}</button>
          <button class="btn" data-cancel>${escapeHtml(cancelText || t('ui.cancel'))}</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    wrap.querySelector('[data-ok]').addEventListener('click', () => { wrap.remove(); resolve(true); });
    wrap.querySelector('[data-cancel]').addEventListener('click', () => { wrap.remove(); resolve(false); });
    wrap.addEventListener('click', (e) => { if (e.target === wrap) { wrap.remove(); resolve(false); } });
  });
}

/** confetti سبک پایان World */
export function confetti() {
  const host = document.createElement('div');
  host.className = 'confetti-host';
  const colors = ['#4ade80', '#fbbf24', '#60a5fa', '#f472b6', '#a78bfa'];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement('div');
    p.className = 'confetti-piece';
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = (Math.random() * 0.8) + 's';
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    host.appendChild(p);
  }
  document.body.appendChild(host);
  setTimeout(() => host.remove(), 3200);
}

export function showWorldComplete(levelTitle) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal center">
      <div class="medal">🏅</div>
      <h3>${t('world.doneT')}</h3>
      <p>${t('world.doneP', { title: levelTitle })}</p>
      <div class="modal-actions"><button class="btn btn-primary" data-ok>${t('world.ok')}</button></div>
    </div>`;
  document.body.appendChild(wrap);
  confetti();
  wrap.querySelector('[data-ok]').addEventListener('click', () => wrap.remove());
}

export function showGlossary(glossary) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  const items = glossary.map(g => {
    const local = g.local || g.fa || g.en;
    const showPair = (local !== g.en);
    return `
    <div class="gloss-item" data-search="${(g.en + ' ' + local + ' ' + (g.desc || '')).toLowerCase()}">
      <b dir="ltr">${escapeHtml(g.en)}</b> — <span>${showPair ? escapeHtml(local) : ''}</span>
      ${g.desc ? `<div class="gloss-desc">${escapeHtml(g.desc)}</div>` : ''}
    </div>`;
  }).join('');
  wrap.innerHTML = `
    <div class="modal gloss-modal">
      <h3>${t('gloss.title')}</h3>
      <input id="gloss-search" class="input" placeholder="${t('gloss.search')}" autocomplete="off">
      <div class="gloss-list">${items}</div>
      <div class="modal-actions"><button class="btn" data-close>${t('gloss.close')}</button></div>
    </div>`;
  document.body.appendChild(wrap);
  wrap.querySelector('#gloss-search').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    wrap.querySelectorAll('.gloss-item').forEach(el => {
      el.style.display = (!q || el.dataset.search.includes(q)) ? '' : 'none';
    });
  });
  wrap.querySelector('[data-close]').addEventListener('click', () => wrap.remove());
  wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
}

/* ---------- پاپ‌آپ انتخاب مسیر: SQL یا SQL Server + رودمپ ---------- */

const PRIMER_TABS = ['db', 'types', 'diff', 'roadmap'];

export async function showPathPicker({ currentTrack } = {}) {
  const primer = await fetchLocalized('content/primer/{lang}.json');
  if (!primer) return;
  const old = document.querySelector('.path-backdrop');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop path-backdrop';

  const esc = escapeHtml;
  const tabLabels = primer.tabs || {};
  const lang = getLang();

  function renderDb(p) {
    return `<div class="primer-sec">${(p.intro || []).map(x => `<p>${esc(x)}</p>`).join('')}
      ${(p.bullets || []).length ? `<ul class="primer-list">${p.bullets.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
  }
  function renderTypes(p) {
    return `<p class="primer-intro">${esc(p.intro || '')}</p>
      <div class="db-type-grid">${(p.items || []).map(it => `
        <div class="db-type-card">
          <div class="dbt-name">${esc(it.name)} <span dir="ltr" class="dbt-eng">${esc(it.eng || '')}</span></div>
          ${it.examples ? `<div class="dbt-row"><b>${esc(p.lblExamples || '')}</b> <span dir="ltr">${esc(it.examples)}</span></div>` : ''}
          ${it.use ? `<div class="dbt-row"><b>${esc(p.lblUse || '')}</b> ${esc(it.use)}</div>` : ''}
          ${it.example ? `<div class="dbt-row"><b>${esc(p.lblExample || '')}</b> ${esc(it.example)}</div>` : ''}
        </div>`).join('')}</div>`;
  }
  function renderDiff(p) {
    return `${(p.intro || []).map(x => `<p>${esc(x)}</p>`).join('')}
      <div class="diff-table-wrap"><table class="diff-table">
        <thead><tr><th>${esc(p.colAspect || '')}</th><th>SQL</th><th>SQL Server</th></tr></thead>
        <tbody>${(p.rows || []).map(r => `<tr><td>${esc(r.aspect)}</td><td dir="ltr">${esc(r.sql)}</td><td dir="ltr">${esc(r.ss)}</td></tr>`).join('')}</tbody>
      </table></div>
      ${p.note ? `<p class="primer-note">💡 ${esc(p.note)}</p>` : ''}`;
  }
  function renderTracks(p, active) {
    const tracks = p.tracks || {};
    return `<div class="track-grid">
      ${['sql', 'sqlserver'].map(key => {
        const tr = tracks[key] || {};
        const isOn = active === key;
        return `<div class="track-card ${isOn ? 'on' : ''}" data-track="${key}">
          <div class="track-title">${esc(tr.title || '')} ${isOn ? '✔' : ''}</div>
          <div class="track-sub">${esc(tr.sub || '')}</div>
          <ul class="primer-list">${(tr.points || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
          <button class="btn btn-primary track-pick" data-pick="${key}">${isOn ? (p.current || '') : (p.choose || '')}</button>
        </div>`;
      }).join('')}
    </div>
    <div class="roadmap-box">
      <div class="roadmap-title">${esc((p.tracks?.[active || 'sql'] || {}).roadmapTitle || '')}</div>
      <ol class="roadmap-steps">${((p.tracks?.[active || 'sql'] || {}).roadmap || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    </div>
    ${p.switchNote ? `<p class="primer-note">🔁 ${esc(p.switchNote)}</p>` : ''}`;
  }

  let activeTab = 'db';
  let activeTrack = currentTrack || 'sqlserver';

  function body() {
    if (activeTab === 'db') return renderDb(primer.db || {});
    if (activeTab === 'types') return renderTypes(primer.types || {});
    if (activeTab === 'diff') return renderDiff(primer.diff || {});
    return renderTracks(primer, activeTrack);
  }

  function render() {
    wrap.innerHTML = `
      <div class="modal path-modal">
        <h3>${esc(primer.title || '')}</h3>
        <div class="path-tabs">
          ${PRIMER_TABS.map(key => `<button class="path-tab ${key === activeTab ? 'active' : ''}" data-tab="${key}">${esc(tabLabels[key] || key)}</button>`).join('')}
        </div>
        <div class="path-body" id="path-body">${body()}</div>
        <div class="modal-actions">
          <button class="btn btn-primary" data-close>${esc(primer.close || 'Close')}</button>
        </div>
      </div>`;
    wrap.querySelectorAll('.path-tab').forEach(b => b.addEventListener('click', () => { activeTab = b.dataset.tab; render(); }));
    wrap.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => {
      activeTrack = b.dataset.pick;
      activeTab = 'roadmap';
      onTrack && onTrack(activeTrack);
      render();
    }));
    const closeBtn = wrap.querySelector('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', () => wrap.remove());
    wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
  }

  let onTrack = null;
  render();
  document.body.appendChild(wrap);
  return {
    onPick(fn) { onTrack = fn; },
    remove() { wrap.remove(); },
  };
}
