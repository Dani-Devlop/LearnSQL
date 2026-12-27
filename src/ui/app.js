/* app.js — کنترلر اصلی صفحهٔ یادگیری (index.html) */

import { Engine } from '../core/engine-wasm.js';
import { ServerEngine } from '../core/engine-server.js';
import { validateLevel } from '../core/validator.js';
import { t, getLang, initI18n, setLang, fetchLocalized, LANGS } from '../core/i18n.js';
import { createEditor } from './editor.js?v=18';
import { renderGrid, renderDiff, setSchemaFormatter } from './grid.js';
import { renderTree } from './level-tree.js';
import { showLevelIntro, toast, confirmDialog, showWorldComplete, showGlossary, showTour, showPathPicker } from './dialogs.js?v=18';
import { renderVisualization } from './visualizations/viz.js';
import { resetSchemaViz } from './visualizations/schema-viz.js';
import { runCoach, typeIntoEditor } from './coach.js';
import { snapshotDb, diffSnapshots, renderFeedback } from './run-feedback.js';
import {
  progress, onChange, recordSolved, userLevel, xpInLevel,
  worldComplete, exportJSON, importJSON, resetAll, computeLocks,
  save, setLastLevel, isStoragePersistent, setLevelHash, rePersist,
} from '../state/progress.js';

const $ = (sel) => document.querySelector(sel);

const worldTitle = (w) => t('world.' + w);

let engine = null;
let serverEngine = null;
let levels = [];
let current = null;
let editor = null;
let hintIdx = 0;
let glossary = [];
let schemaNotes = {};

async function boot() {
  rePersist(); // اگر پیشرفت از پشتیبانِ URL/کوکی آمده، فوراً در localStorage هم بنویس
  const loading = $('#loading');
  await initI18n(progress.lang);
  loading.querySelector('.loading-text').textContent = t('loading.wasm');

  const SQL = window.initSqlJs;
  engine = new Engine();
  engine.onWasmProgress = (txt) => { loading.querySelector('.loading-text').textContent = txt; };
  await engine.init({ sqlJsFactory: SQL, wasmPath: 'vendor/sqljs/sql-wasm.wasm' });

  const seeds = {};
  for (const name of ['certdb', 'shopdb', 'workshopdb']) {
    const r = await fetch(`content/seeds/${name}.sql`);
    seeds[name] = await r.text();
  }
  engine.setSeeds(seeds);
  engine.ensureDb('certdb');
  engine.ensureDb('shopdb');
  engine.currentDb = 'certdb';

  serverEngine = new ServerEngine();

  // مرحله‌ها (به زبان انتخاب‌شده، با fallback انگلیسی)
  const worldFiles = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'];
  levels = [];
  for (const w of worldFiles) {
    const j = await fetchLocalized(`content/levels/{lang}/${w}.json`);
    if (!j) continue;
    for (const lv of j.levels) lv.world = lv.world || j.world;
    levels.push(...j.levels);
  }

  glossary = (await fetchLocalized('content/glossary/{lang}.json')) || [];

  // توضیح جدول‌های هر دیتابیس (نقشهٔ اسکیما به زبان ساده)
  schemaNotes = (await fetchLocalized('content/schema-notes/{lang}.json')) || {};

  applyTheme(progress.theme);
  wireHeader();
  wireButtons();
  editor = createEditor($('#editor'), {
    value: '',
    schemaProvider: currentSchemaForHints,
    onRun: () => runSQL(),
    onSubmit: () => submitAnswer(),
    placeholder: t('app.editorPh'),
  });

  onChange(() => updateHeaderStats());
  renderTreeEl();
  updateHeaderStats();
  updateNav();
  setSchemaFormatter(null);

  loading.classList.add('hidden');
  $('#app').classList.remove('hidden');

  // deep-link: ?level= در آدرس > مرحلهٔ داخل #hash (اگر کهنه نباشد) > آخرین مرحلهٔ باز‌شده > اولین مرحلهٔ باز
  const want = new URLSearchParams(location.search).get('level');
  let hashId = '';
  try { hashId = decodeURIComponent((location.hash || '').slice(1).split('?')[0] || ''); } catch { hashId = (location.hash || '').slice(1).split('?')[0] || ''; }
  const hashLv = hashId ? levels.find(l => l.id === hashId) : null;
  // اگر مرحلهٔ داخل hash قبلاً حل شده و کاربر بعدش جای دیگری بوده، یعنی hash کهنه است → نادیده گرفته می‌شود
  const hashStale = !!(hashLv && progress.solved[hashLv.id] && progress.last && progress.last !== hashLv.id);
  const target =
    (want && levels.find(l => l.id === want)) ||
    (hashLv && !hashStale ? hashLv : null) ||
    (progress.last && levels.find(l => l.id === progress.last)) ||
    firstUnlocked();
  if (target) selectLevel(target);
  else showLevelIntro($('#level-dialog'), levels[0], { onStart: () => selectLevel(levels[0]) });

  // اگر مرورگر اجازهٔ ذخیره‌سازی پایدار ندهد، به کاربر می‌گوییم پیشرفت داخل آدرس صفحه نگه داشته می‌شود
  if (!isStoragePersistent()) {
    setTimeout(() => toast(t('prog.storageLimited'), 'banner'), 900);
  }

  if (!progress.seenTour) {
    progress.seenTour = true;
    persistProgress();
    setTimeout(() => showTour({
      onDone: (reason) => {
        if (reason === 'dismiss') {
          // کاربر با کلیک بیرون تور تور را بست — می‌خواهد خودش با صفحه کار کند؛
          // انتخابگر مسیر را خودکار رویش باز نکنیم (با دکمهٔ 🧭 در دسترس است)
          progress.seenPath = true;
          persistProgress();
        } else {
          maybeShowPathPicker();
        }
      },
      ctx: { editor, runSQL },
    }), 350);
  } else if (!progress.seenPath) {
    setTimeout(() => maybeShowPathPicker(), 350);
  }
}

function persistProgress() {
  save(); // ذخیرهٔ چندلایه در progress.js (localStorage + sessionStorage + کوکی + پشتیبان آدرس)
}

/** پاپ‌آپ انتخاب مسیر (SQL یا SQL Server) — فقط بار اول؛ بعداً با دکمهٔ 🧭 */
function maybeShowPathPicker() {
  if (progress.seenPath) return;
  progress.seenPath = true;
  persistProgress();
  openPathPicker();
}

async function openPathPicker() {
  const picker = await showPathPicker({ currentTrack: progress.track });
  if (!picker) return;
  picker.onPick((track) => {
    progress.track = track;
    persistProgress();
  });
}

function firstUnlocked() {
  const solved = (id) => !!progress.solved[id];
  const worlds = [...new Set(levels.map(l => l.world))];
  for (const w of worlds) {
    const ws = levels.filter(l => l.world === w);
    for (const lv of ws) if (!lv.bonus && !solved(lv.id)) return lv;
  }
  return levels[0];
}

function currentSchemaForHints() {
  if (!current) return {};
  try {
    const h = engine.dbs.get(current.db) || engine.createFresh(current.db, current.preSQL || null);
    const desc = h.ctx.registry.describe();
    const map = {};
    for (const tbl of desc) map[tbl.name] = tbl.columns.map(c => c.name);
    return map;
  } catch { return {}; }
}

/* ---------- هدر ---------- */
function closeOverlays() {
  document.body.classList.remove('tree-open', 'viz-open');
  $('#drawer-backdrop').classList.add('hidden');
  $('#more-menu')?.classList.add('hidden');
}

function wireHeader() {
  // کشوی مراحل (موبایل/تبلت)
  $('#menu-btn').addEventListener('click', () => {
    document.body.classList.toggle('tree-open');
    $('#drawer-backdrop').classList.toggle('hidden', !document.body.classList.contains('tree-open'));
  });
  $('#drawer-backdrop').addEventListener('click', closeOverlays);

  // تنظیمات
  const sheet = $('#settings-sheet');
  $('#settings-btn').addEventListener('click', () => sheet.classList.remove('hidden'));
  sheet.querySelector('[data-close]').addEventListener('click', () => sheet.classList.add('hidden'));
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.classList.add('hidden'); });

  // راهنمای تعاملی (تور)
  $('#help-btn').addEventListener('click', () => { closeOverlays(); showTour({ onDone: updateHeaderStats, ctx: { editor, runSQL } }); });

  $('#theme-btn').addEventListener('click', () => {
    progress.theme = progress.theme === 'dark' ? 'light' : 'dark';
    persistProgress();
    applyTheme(progress.theme);
  });
  $('#glossary-btn').addEventListener('click', () => { sheet.classList.add('hidden'); showGlossary(glossary); });
  $('#export-btn').addEventListener('click', () => { downloadText('learnsql-progress.json', exportJSON()); sheet.classList.add('hidden'); });
  $('#import-btn').addEventListener('click', () => {
    sheet.classList.add('hidden');
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.onchange = async () => {
      try {
        await importJSON(await inp.files[0].text());
        renderTreeEl(); updateHeaderStats();
        toast(t('toast.progressRestored'));
      } catch (e) { toast(t('toast.invalidFile', { msg: e.message }), 'error'); }
    };
    inp.click();
  });
  $('#reset-progress-btn').addEventListener('click', async () => {
    if (await confirmDialog({ title: t('confirm.resetTitle'), text: t('confirm.resetText'), okText: t('confirm.resetOk') })) {
      resetAll();
      location.reload();
    }
  });

  // انتخاب مسیر یادگیری (SQL یا SQL Server) + رودمپ
  $('#path-btn').addEventListener('click', () => { closeOverlays(); openPathPicker(); });

  // تغییر زبان
  const langMenu = $('#lang-menu');
  langMenu.innerHTML = LANGS.map(l =>
    `<button class="more-item lang-item" data-lang="${l.code}">${l.flag} ${l.name}${l.code === getLang() ? ' ✔' : ''}</button>`
  ).join('');
  $('#lang-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    langMenu.classList.toggle('hidden');
    if (!langMenu.classList.contains('hidden')) clampMenuInViewport(langMenu);
  });
  document.addEventListener('click', (e) => {
    if (!langMenu.classList.contains('hidden') && !langMenu.contains(e.target) && e.target.id !== 'lang-btn') {
      langMenu.classList.add('hidden');
    }
  });
  langMenu.querySelectorAll('button[data-lang]').forEach(b => {
    b.addEventListener('click', () => {
      const code = b.dataset.lang;
      if (code === getLang()) { langMenu.classList.add('hidden'); return; }
      progress.lang = code;
      persistProgress();
      location.reload();
    });
  });

  // دکمهٔ «⋯ بیشتر»
  const moreMenu = $('#more-menu');
  // منوی شناور هرگز نباید از لبه‌های صفحه بیرون بزند (موبایل: کاربر فقط «یه گوشه» می‌بیند
  // و تپ روی آیتم‌ها هم عملاً کار نمی‌کند) — بعد از باز شدن، داخل ویوپورت clamp می‌کنیم
  function clampMenuInViewport(menu) {
    menu.style.transform = '';
    menu.style.top = '';
    menu.style.bottom = '';
    const r = menu.getBoundingClientRect();
    let dx = 0;
    if (r.right > window.innerWidth - 8) dx = window.innerWidth - 8 - r.right;
    if (r.left + dx < 8) dx = 8 - r.left;
    if (dx) menu.style.transform = 'translateX(' + dx + 'px)';
    const r2 = menu.getBoundingClientRect();
    if (r2.top < 8) { // بالا جا نشد → به‌سمت پایین باز کن
      menu.style.bottom = 'auto';
      menu.style.top = 'calc(100% + 8px)';
    } else if (r2.bottom > window.innerHeight - 8) { // پایین جا نشد → به‌سمت بالا باز کن
      menu.style.top = 'auto';
      menu.style.bottom = 'calc(100% + 8px)';
    }
  }
  $('#btn-more').addEventListener('click', (e) => {
    e.stopPropagation();
    moreMenu.classList.toggle('hidden');
    if (!moreMenu.classList.contains('hidden')) clampMenuInViewport(moreMenu);
  });
  document.addEventListener('click', (e) => {
    if (!moreMenu.classList.contains('hidden') && !moreMenu.contains(e.target) && e.target.id !== 'btn-more') {
      moreMenu.classList.add('hidden');
    }
  });

  // دکمهٔ شناور انیمیشن (موبایل/تبلت)
  const fab = document.createElement('button');
  fab.className = 'viz-fab';
  fab.id = 'viz-fab';
  fab.innerHTML = t('fab.viz');
  fab.addEventListener('click', () => {
    document.body.classList.add('viz-open');
    $('#drawer-backdrop').classList.remove('hidden');
  });
  document.body.appendChild(fab);
  // در نمایش‌های باریک، دکمه انیمیشن به‌جای شناور بودن روی محتوا، داخل ردیف دکمه‌ها می‌نشیند
  try {
    const btnRow = document.querySelector('.editor-buttons');
    if (btnRow) btnRow.appendChild(fab);
  } catch { /* noop */ }
  $('#engine-toggle').addEventListener('change', async (e) => {
    const mode = e.target.value;
    progress.enginePref = mode;
    persistProgress();
    if (mode === 'server') {
      const ok = await serverEngine.ping();
      if (!ok) {
        toast(t('toast.serverDown'), 'banner');
        e.target.value = 'wasm';
        progress.enginePref = 'wasm';
        return;
      }
      toast(t('toast.connected'));
    } else {
      toast(t('toast.wasmMode'));
    }
  });
  $('#engine-toggle').value = progress.enginePref || 'wasm';
}

function applyTheme(themeName) {
  document.documentElement.dataset.theme = themeName;
}

function updateHeaderStats() {
  $('#xp-chip').innerHTML = t('hud.xp', { xp: progress.xp, level: userLevel(), inLevel: xpInLevel() });
  const s = progress.streak;
  $('#streak-chip').textContent = t('hud.streak', { n: s.count || 0 });
}

/* ---------- درخت ---------- */
function renderTreeEl() {
  renderTree($('#level-tree'), {
    levels,
    currentId: current?.id,
    onSelect: (lv) => selectLevel(lv),
    onWorldPractice: downloadWorldPractice,
    unlockedAll: new URLSearchParams(location.search).has('unlock'),
  });
}

/* ---------- ناوبری مرحلهٔ قبلی/بعدی (بالای عنوان + پایین صفحه) ---------- */
function updateNav() {
  const idx = current ? levels.findIndex(l => l.id === current.id) : -1;
  const unlockedAll = new URLSearchParams(location.search).has('unlock');
  let locked = new Set();
  try { locked = unlockedAll ? new Set() : computeLocks(levels); } catch { /* noop */ }
  const prev = idx > 0 ? levels[idx - 1] : null;
  const next = (idx >= 0 && idx < levels.length - 1) ? levels[idx + 1] : null;
  const nextLocked = !!(next && locked.has(next.id));
  for (const el of document.querySelectorAll('.lvnav-pos')) {
    el.textContent = idx >= 0 ? t('nav.pos', { i: idx + 1, n: levels.length }) : '';
  }
  for (const b of document.querySelectorAll('.lvnav-prev')) {
    b.disabled = !prev;
    b.onclick = prev ? () => selectLevel(prev) : null;
  }
  for (const b of document.querySelectorAll('.lvnav-next')) {
    b.classList.remove('glow');   // درخشش پاس‌شدن فقط تا رفتن به مرحلهٔ بعد بماند
    b.disabled = !next || nextLocked;
    b.title = nextLocked ? t('nav.lockedTip') : t('nav.nextTip');
    b.onclick = (next && !nextLocked) ? () => selectLevel(next) : null;
  }
}

/** مرحلهٔ تازه همیشه از ابتدای صفحهٔ خودش باز شود، نه از جای قبلیِ اسکرول (جایی که دکمهٔ ثبت بود) */
function scrollTopOfLevel() {
  const center = document.querySelector('.panel-center');
  if (center) center.scrollTop = 0;
  window.scrollTo(0, 0);
}

/* ---------- انتخاب مرحله ---------- */
function selectLevel(level) {
  current = level;
  hintIdx = 0;
  closeOverlays();
  resetSchemaViz();
  $('#level-dialog').classList.remove('hidden');
  showLevelIntro($('#level-dialog'), level, {
    onStart: () => { $('#level-dialog').classList.add('hidden'); editor.focus(); },
    schemaNotes: schemaNotes[level.db] || null,
    onTryExample: (sql) => tryExample(sql),
    onShowAnimation: () => { $('#level-dialog').classList.add('hidden'); document.body.classList.add('viz-open'); $('#drawer-backdrop').classList.remove('hidden'); },
  });
  editor.setValue(level.starterSQL || '');
  editor.refresh();
  resetTabs();
  buildAltSolutionsTab(level);
  resetDb(true);
  renderTreeEl();
  updateHeaderStats();
  renderVisualization($('#viz-panel'), level, engine, level.starterSQL || '', { notes: schemaNotes[level.db] || null });
  updateNav();
  setLastLevel(level.id); // آخرین مرحله ذخیره می‌شود؛ در حالت بدون حافظهٔ مرورگر، آدرس صفحه هم به‌روز می‌شود
  setLevelHash(level.id); // هش همیشه همراه پشتیبانِ ?p= باشد تا رفرش، پیشرفت را از دست ندهد
  $('#level-tabs').querySelector('[data-tab="result"]').click();
  scrollTopOfLevel();
}

function resetDb(silent = false) {
  if (!current) return;
  const h = engine.createFresh(current.db, current.preSQL || null);
  engine.dbs.set(current.db, h);
  engine.currentDb = current.db;
  setSchemaFormatter(columnTypes());
  resetSchemaViz();
  if (!silent) toast(t('toast.dbReset', { db: current.db }));
  renderVisualization($('#viz-panel'), current, engine, editor.getValue(), { notes: schemaNotes[current.db] || null, animate: true });
}

/** teach-example button: "try it now" — closes the dialog, puts the snippet in the editor and runs it */
function tryExample(sql) {
  $('#level-dialog').classList.add('hidden');
  editor.setValue(sql);
  editor.focus();
  runSQL();
  toast(t('toast.tryIt'), 'info');
}

function columnTypes() {
  try {
    const h = engine.dbs.get(current.db);
    const desc = h.ctx.registry.describe();
    const map = {};
    for (const tbl of desc) for (const c of tbl.columns) map[c.name.toLowerCase()] = c.type;
    return map;
  } catch { return null; }
}

/* ---------- اجرا و ثبت ---------- */
async function runSQL() {
  const text = editor.getValue();
  if (!text.trim()) { toast(t('toast.emptyRun'), 'error'); return; }
  resetTabs();
  const db = current ? current.db : engine.currentDb || 'certdb';
  // snapshot before the run (for row highlights and the schema diff animation)
  let before = null;
  try { before = snapshotDb(engine.dbs.get(db)); } catch { before = null; }
  let result;
  if (progress.enginePref === 'server') {
    result = await serverEngine.execute(text, { db });
    if (result.error && result.error.unreachable) {
      toast(t('toast.serverFallback'), 'banner');
      result = engine.execute(text, { db });
    }
  } else {
    result = engine.execute(text, { db });
  }
  let after = null;
  try { after = snapshotDb(engine.dbs.get(result.currentDb || db)); } catch { after = null; }
  const diff = diffSnapshots(before, after);
  renderRunResult(result, diff);
  const vizInfo = renderVisualization($('#viz-panel'), current, engine, text, { notes: schemaNotes[(result.currentDb || db)] || null, animate: true });
  renderTreeEl();
  // تب «دیتابیس من» را تازه کن تا جدول‌ها و داده‌ها بعد از اجرا به‌روز باشند
  renderDbView();
  // on narrow screens auto-open the diagram when the database structure changed
  if (vizInfo && vizInfo.structuralChange && window.matchMedia('(max-width: 1100px)').matches) {
    document.body.classList.add('viz-open');
    $('#drawer-backdrop').classList.remove('hidden');
  }
}

function renderRunResult(result, diff) {
  if (result.statements && result.statements.length) {
    renderTranslation($('#tab-translation'), result.statements);
  }
  if (result.banners.length) {
    const b = $('#tab-messages');
    for (const x of result.banners) b.appendChild(msgEl('banner', x.text));
  }
  for (const m of result.messages) $('#tab-messages').appendChild(msgEl(m.type, m.text));

  const fb = renderFeedback(result.error ? $('#tab-messages') : $('#tab-result'), {
    result, diff,
    escapeHtml,
    fmtCell: (v, col) => fmtCellSafe(v, col),
    labels: {
      errorTitle: t('fb.errorTitle'),
      why: t('fb.why'),
      fix: t('fb.fix'),
      errorHint: t('fb.errorHint'),
      okTitle: t('fb.okTitle'),
      done: t('fb.done'),
      selectHint: t('fb.selectHint'),
      created: t('fb.created'),
      added: t('fb.added'),
      removed: t('fb.removed'),
      updated: t('fb.updated'),
      preview: t('fb.preview'),
      dropped: t('fb.dropped'),
      emptyTable: t('fb.emptyTable'),
    },
  });

  if (result.resultSets.length) {
    renderGrid($('#tab-result'), lastSet(result), { title: result.resultSets.length > 1 ? t('result.multi', { n: result.resultSets.length }) : '' });
  }

  if (fb.isError) {
    $('#level-tabs').querySelector('[data-tab="messages"]').click();
    const ed = document.querySelector('.editor-holder');
    if (ed) { ed.classList.remove('flash-err'); void ed.offsetWidth; ed.classList.add('flash-err'); }
    toast(t('toast.errorShown'), 'error');
  } else {
    $('#level-tabs').querySelector('[data-tab="result"]').click();
  }
}

function fmtCellSafe(v, col) {
  try {
    const map = columnTypes() || {};
    const ty = map[String(col || '').toLowerCase()];
    if (v === null || v === undefined) return '<span class="null-cell">NULL</span>';
    if (ty && /decimal|numeric|money/i.test(ty) && typeof v === 'number') {
      const m = ty.match(/\(\s*\d+\s*,\s*(\d+)\s*\)/);
      return Number(v).toFixed(m ? parseInt(m[1], 10) : 2);
    }
    if (typeof v === 'number') return String(v);
    return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  } catch { return String(v); }
}

function lastSet(result) {
  return result.resultSets[result.resultSets.length - 1];
}

function msgEl(type, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + type;
  el.textContent = text;
  return el;
}

function renderTranslation(container, statements) {
  container.innerHTML = '';
  const note = document.createElement('div');
  note.className = 'msg info';
  note.textContent = t('bg.note');
  container.appendChild(note);
  if (!statements.length) { container.innerHTML += `<div class="grid-empty">${t('bg.nothing')}</div>`; return; }
  for (const st of statements) {
    const box = document.createElement('div');
    box.className = 'tr-box';
    box.innerHTML = `
      <div class="tr-title">${st.kind === 'sqlite' ? t('bg.executed') : t('bg.meta', { kind: st.kind })}</div>
      <pre dir="ltr">${escapeHtml(st.translated || st.original)}</pre>
      ${st.notes && st.notes.length ? st.notes.map(n => `<div class="tr-note">${n.text}</div>`).join('') : ''}`;
    container.appendChild(box);
  }
}

async function submitAnswer() {
  if (!current) return;
  const text = editor.getValue();
  if (!text.trim()) { toast(t('toast.emptySubmit'), 'error'); return; }
  resetTabs();
  if (progress.enginePref === 'server') {
    const ok = await confirmDialog({
      title: t('confirm.serverTitle'),
      text: t('confirm.serverText'),
    });
    if (!ok) return;
  }
  const v = validateLevel(current, engine, text);
  renderComparison(v);
  for (const m of v.messages) $('#tab-messages').appendChild(msgEl(m.type, m.text));
  if (v.stage === 'dialect' || v.stage === 'rules') $('#level-tabs').querySelector('[data-tab="messages"]').click();
  else $('#level-tabs').querySelector('[data-tab="compare"]').click();

  if (v.pass) {
    const sol = progress.solved[current.id];
    const stars = computeStars();
    const wasFirst = !sol;
    recordSolved(current.id, { stars, usedSolution: usedSolutionFlag, hintsUsed: hintIdx, firstTry: wasFirst });
    usedSolutionFlag = false;
    toast(pickPassToast(stars), 'success');
    renderTreeEl(); updateHeaderStats();
    // قفل مرحلهٔ بعدی باز می‌شود؛ دکمهٔ «بعدی» هم بدرخشد تا راه ادامه دیده شود
    updateNav();
    document.querySelectorAll('.lvnav-next').forEach(b => { if (!b.disabled) b.classList.add('glow'); });
    // پایان world؟
    const wt = worldTitle(current.world);
    if (worldComplete(levels, current.world) && !sessionShownWorlds.has(current.world)) {
      sessionShownWorlds.add(current.world);
      setTimeout(() => showWorldComplete(wt), 400);
    }
  } else {
    toast(t('toast.notPassed'), 'error');
  }
  renderTreeEl();
}

let usedSolutionFlag = false;
const sessionShownWorlds = new Set();

function computeStars() {
  const s = progress.solved[current.id];
  let stars = 3;
  if (hintIdx > 0) stars--;
  if (usedSolutionFlag) stars--;
  const attemptsBefore = s ? s.attempts : 0;
  if (attemptsBefore > 0 || hintIdx > 0) stars = Math.min(stars, 2);
  if (usedSolutionFlag) stars = Math.min(stars, 1);
  return Math.max(1, stars);
}

function pickPassToast(stars) {
  if (stars === 3) return t('toast.stars3');
  if (stars === 2) return t('toast.stars2');
  return t('toast.pass');
}

function renderComparison(v) {
  const c = $('#tab-compare');
  c.innerHTML = '';
  if (v.diff && v.diff.reason) c.appendChild(Object.assign(document.createElement('div'), { className: 'diff-reason', textContent: v.diff.reason }));
  renderDiff(c, v.diff, v.userResult?.columns, v.expected?.columns);
  if (v.userResult && v.pass) {
    renderGrid(c, v.userResult, { title: t('grid.yourPass') });
  }
}

/* ---------- دکمه‌های کمکی ---------- */
function wireButtons() {
  $('#btn-run').addEventListener('click', runSQL);
  $('#btn-submit').addEventListener('click', submitAnswer);
  $('#btn-hint').addEventListener('click', () => {
    if (!current || !current.hints || hintIdx >= current.hints.length) { toast(t('toast.noHints'), 'info'); return; }
    const h = $('#hint-area');
    const el = document.createElement('div');
    el.className = 'hint-item';
    el.textContent = t('hint.n', { n: hintIdx + 1, text: current.hints[hintIdx] });
    h.appendChild(el);
    hintIdx++;
    h.classList.remove('hidden');
  });
  $('#btn-solution').addEventListener('click', async () => {
    if (!current) return;
    const ok = await confirmDialog({
      title: t('confirm.solutionTitle'),
      text: t('confirm.solutionText'),
      okText: t('confirm.solutionOk'),
    });
    if (!ok) return;
    usedSolutionFlag = true;
    editor.setValue(current.solution);
    const h = $('#hint-area');
    h.innerHTML = `<div class="hint-item solution">${t('hint.solution')}</div>`;
    h.classList.remove('hidden');
  });
  $('#btn-reset').addEventListener('click', () => resetDb(false));
  $('#btn-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(editor.getValue());
      toast(t('toast.copied'));
    } catch { toast(t('toast.copyFail'), 'error'); }
  });
  $('#btn-download').addEventListener('click', () => {
    downloadText(`practice-${current?.id || 'query'}.sql`, editor.getValue());
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && e.shiftKey) { e.preventDefault(); submitAnswer(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runSQL(); }
  });
  // تب‌ها
  const tabs = $('#level-tabs');
  tabs.querySelectorAll('button[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      tabs.querySelectorAll('button[data-tab]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      $('#tab-' + btn.dataset.tab).classList.add('active');
      if (btn.dataset.tab === 'dbview') renderDbView();
    });
  });
}

function downloadWorldPractice(worldId, worldLevels) {
  const parts = [`-- practice.sql — World ${worldId}: ${worldTitle(worldId)}`,
    t('dl.runNote') + '\n'];
  for (const lv of worldLevels) {
    parts.push(`-- ===========================================================`);
    parts.push(`-- [${lv.id}] ${lv.title}`);
    parts.push(t('dl.goal', { task: lv.task }));
    if (lv.preSQL) {
      parts.push(t('dl.prep'));
      parts.push(lv.preSQL);
    }
    parts.push(t('dl.solution'));
    parts.push(lv.solution);
    parts.push('');
  }
  downloadText(`practice-${worldId}.sql`, parts.join('\n'));
  toast(t('toast.practiceDl'));
}

function downloadText(name, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function resetTabs() {
  $('#tab-result').innerHTML = '';
  $('#tab-messages').innerHTML = '';
  $('#tab-translation').innerHTML = '';
  $('#tab-compare').innerHTML = '';
  $('#tab-dbview').innerHTML = '';
  $('#hint-area').classList.add('hidden');
  $('#hint-area').innerHTML = '';
}

/** تب «دیتابیس من» — کوئری فعلی کاربر + همهٔ جدول‌های دیتابیس با داده‌ها */
function renderDbView() {
  const pane = $('#tab-dbview');
  if (!pane) return;
  pane.innerHTML = '';
  if (!current) return;
  try {
    const h = engine.dbs.get(current.db);
    const desc = h ? h.ctx.registry.describe() : [];

    // ۱) کوئری فعلی کاربر
    const qCard = document.createElement('div');
    qCard.className = 'dbview-query';
    const qText = (editor ? editor.getValue() : '').trim();
    qCard.innerHTML = `
      <div class="dbview-card-title">${t('dbview.queryTitle')}</div>
      ${qText ? `<pre dir="ltr">${escapeHtml(qText)}</pre>` : `<div class="dbview-empty">${t('dbview.noQuery')}</div>`}`;
    pane.appendChild(qCard);

    // ۲) همهٔ جدول‌ها با داده‌ها
    const head = document.createElement('div');
    head.className = 'dbview-head';
    head.innerHTML = `<span>${t('dbview.title', { db: current.db, n: desc.length })}</span>`;
    pane.appendChild(head);

    if (!desc.length) {
      const e = document.createElement('div');
      e.className = 'dbview-empty';
      e.textContent = t('dbview.noTable');
      pane.appendChild(e);
      return;
    }
    for (const tb of desc) {
      const card = document.createElement('div');
      card.className = 'dbview-table';
      let data = null;
      try { data = h.raw.exec(`SELECT * FROM "${tb.name}" LIMIT 20`); } catch { data = null; }
      let total = 0;
      try {
        const c = h.raw.exec(`SELECT COUNT(*) FROM "${tb.name}"`);
        total = (c.length && c[0].values.length) ? Number(c[0].values[0][0]) || 0 : 0;
      } catch { total = 0; }
      const cols = (data && data.length) ? data[0].columns : tb.columns.map(x => x.name);
      const rows = (data && data.length) ? data[0].values : [];
      const title = document.createElement('div');
      title.className = 'dbview-card-title';
      title.innerHTML = `<b dir="ltr">${escapeHtml(tb.name)}</b>
        <span class="dbview-meta">${cols.length} ${t('dbview.cols')} · ${t('viz.rows').replace('{n}', total)}${total > 20 ? ' · ' + t('dbview.limit', { n: 20 }) : ''}</span>`;
      card.appendChild(title);
      const body = document.createElement('div');
      body.className = 'dbview-grid';
      card.appendChild(body);
      pane.appendChild(card);
      renderGrid(body, { columns: cols, rows });
    }
  } catch (e) {
    pane.innerHTML = `<div class="dbview-empty">${escapeHtml(String(e.message || e))}</div>`;
  }
}

/** تب «سه راه‌حل» برای مراحلی که altSolutions دارند (مثل مرحلهٔ اجباری زیرکوئری) */
function buildAltSolutionsTab(level) {
  const tabs = $('#level-tabs');
  const old = tabs.querySelector('[data-tab="altsolutions"]');
  if (old) old.remove();
  const paneOld = document.getElementById('tab-altsolutions');
  if (paneOld) paneOld.remove();
  if (!level.altSolutions || !level.altSolutions.length) return;
  const btn = document.createElement('button');
  btn.dataset.tab = 'altsolutions';
  btn.textContent = t('alts.tab');
  tabs.appendChild(btn);
  const pane = document.createElement('div');
  pane.id = 'tab-altsolutions';
  pane.className = 'tab-pane';
  pane.innerHTML = `<div class="alts-note">${t('alts.note')}</div>`;
  for (const alt of level.altSolutions) {
    const box = document.createElement('div');
    box.className = 'tr-box';
    box.innerHTML = `
      <div class="tr-title">${alt.title}</div>
      <pre dir="ltr">${escapeHtml(alt.sql)}</pre>
      ${alt.explain ? `<div class="tr-note">${alt.explain}</div>` : ''}
      <button class="btn-mini alts-run">${t('alts.run')}</button>`;
    box.querySelector('.alts-run').addEventListener('click', () => {
      editor.setValue(alt.sql);
      runSQL();
    });
    pane.appendChild(box);
  }
  document.querySelector('.tab-panes').appendChild(pane);
  btn.addEventListener('click', () => {
    tabs.querySelectorAll('button[data-tab]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    pane.classList.add('active');
  });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

window.addEventListener('hashchange', () => {
  const id = location.hash.slice(1).split('?')[0]; // پشتیبان پیشرفت (?p=...) داخل hash نادیده گرفته می‌شود
  const lv = levels.find(l => l.id === id);
  if (lv && lv.id !== current?.id) selectLevel(lv);
});

boot().catch(e => {
  const loading = $('#loading');
  loading.innerHTML = `<div class="loading-text error">${t('boot.error', { msg: String(e.message || e) })}</div>`;
  console.error(e);
});
