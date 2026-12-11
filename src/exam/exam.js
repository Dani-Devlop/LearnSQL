/* exam.js — آزمون شبیه‌سازی‌شده (۲۰ سؤال، تایمر، کارنامه)، حالت کاغذی، فلش‌کارت ۱۴ تله */

import { Engine } from '../core/engine-wasm.js';
import { validateLevel, compareResults, checkDialect } from '../core/validator.js';
import { t, initI18n, fetchLocalized, applyStatic, getLang } from '../core/i18n.js';
import { progress } from '../state/progress.js';
import { createEditor } from '../ui/editor.js';
import { renderGrid } from '../ui/grid.js';
import { toast } from '../ui/dialogs.js';

const $ = (s) => document.querySelector(s);
const EXAM_KEY = 'sql-academy-fa-exam-v1';

/* جداکنندهٔ برچسب‌ها: در فارسی ویرگول، در بقیهٔ زبان‌ها ویرگول لاتین */
const tagSep = () => (getLang() === 'fa' ? '\u060C ' : ', ');

const EXAM_SECONDS = 30 * 60;

let engine = null;
let questions = [];
let traps = [];
let levels = [];
let answers = {};
let currentIdx = 0;
let timerId = null;
let remain = EXAM_SECONDS;
let editors = {};

async function boot() {
  await initI18n(progress.lang);
  engine = new Engine();
  await engine.init({ sqlJsFactory: window.initSqlJs, wasmPath: 'vendor/sqljs/sql-wasm.wasm' });
  const seeds = {};
  for (const name of ['certdb', 'shopdb', 'workshopdb']) {
    seeds[name] = await (await fetch(`content/seeds/${name}.sql`)).text();
  }
  engine.setSeeds(seeds);
  questions = await fetchLocalized('content/exam/{lang}.json');
  traps = await (await fetch('content/traps.fa.json')).json();
  const worldFiles = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w9'];
  levels = [];
  for (const w of worldFiles) {
    const j = await fetchLocalized(`content/levels/{lang}/${w}.json`);
    if (!j) continue;
    for (const lv of j.levels) lv.world = lv.world || j.world;
    levels.push(...j.levels);
  }

  $('#btn-start-exam').addEventListener('click', () => startExam(false));
  $('#btn-paper').addEventListener('click', startPaper);
  $('#btn-flashcards').addEventListener('click', showFlashcards);
  $('#btn-finish').addEventListener('click', finishExam);
  $('#btn-exit').addEventListener('click', () => { clearSnapshot(); backToSetup(); });
  $('#btn-paper-exit').addEventListener('click', backToSetup);
  $('#theme-btn').addEventListener('click', () => {
    progress.theme = progress.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = progress.theme;
    localStorage.setItem('learnsql-v1', JSON.stringify(progress));
  });
  document.documentElement.dataset.theme = progress.theme || 'dark';

  const snap = loadSnapshot();
  if (snap && snap.remaining > 0) $('#btn-resume').classList.remove('hidden');
  $('#btn-resume').addEventListener('click', () => startExam(true));
}

/* ---------- آزمون ---------- */
function startExam(resume) {
  const snap = resume ? loadSnapshot() : null;
  answers = snap ? snap.answers : {};
  currentIdx = snap ? Math.min(snap.currentIdx || 0, questions.length - 1) : 0;
  remain = snap ? snap.remaining : EXAM_SECONDS;
  if (!snap) clearSnapshot();
  $('#exam-setup').classList.add('hidden');
  $('#exam-runner').classList.remove('hidden');
  buildNav();
  renderQuestion();
  startTimer();
}

function buildNav() {
  const nav = $('#exam-nav');
  nav.innerHTML = '';
  questions.forEach((q, i) => {
    const b = document.createElement('button');
    b.className = 'exam-dot' + (i === currentIdx ? ' current' : '') + (hasAnswer(q) ? ' answered' : '');
    b.textContent = i + 1;
    b.title = typeLabel(q);
    b.addEventListener('click', () => { currentIdx = i; renderQuestion(); buildNav(); });
    nav.appendChild(b);
  });
  const answered = questions.filter(hasAnswer).length;
  $('#exam-progress').textContent = t('ex.answered', { n: answered, total: questions.length });
}

function typeLabel(q) {
  return q.type === 'query' ? t('ex.typeQuery') : q.type === 'output' ? t('ex.typeOutput') : t('ex.typeMc');
}

function hasAnswer(q) {
  const a = answers[q.id];
  if (q.type === 'query') return a && String(a).trim().length > 0;
  return a !== undefined && a !== null && a !== '';
}

function renderQuestion() {
  const q = questions[currentIdx];
  const box = $('#exam-question');
  box.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'eq-head';
  head.innerHTML = `<span class="eq-type">${typeLabel(q)}</span> <span class="eq-tags">${(q.tags || []).join(tagSep())}</span>`;
  const prompt = document.createElement('p');
  prompt.className = 'eq-prompt';
  prompt.textContent = q.prompt;
  box.append(head, prompt);

  if (q.type === 'query') {
    const ed = document.createElement('div');
    ed.className = 'eq-editor';
    box.appendChild(ed);
    editors[q.id] = createEditor(ed, {
      value: answers[q.id] || q.starter || t('ex.answerHere'),
      onRun: () => {},
      placeholder: t('ex.queryPh'),
    });
  } else if (q.type === 'output') {
    const sqlBox = document.createElement('pre');
    sqlBox.className = 'eq-sql';
    sqlBox.dir = 'ltr';
    sqlBox.textContent = q.showSQL;
    box.appendChild(sqlBox);
    const opts = document.createElement('div');
    opts.className = 'eq-options';
    q.options.forEach((op, i) => {
      const wrap = document.createElement('label');
      wrap.className = 'eq-option' + (answers[q.id] === i ? ' selected' : '');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = q.id;
      radio.checked = answers[q.id] === i;
      radio.addEventListener('change', () => { answers[q.id] = i; saveSnapshot(); buildNav(); renderQuestion(); });
      const grid = document.createElement('div');
      grid.className = 'eq-opt-grid';
      renderGrid(grid, { columns: op.columns, rows: op.rows }, {});
      wrap.append(radio, grid);
      opts.appendChild(wrap);
    });
    box.appendChild(opts);
  } else {
    const opts = document.createElement('div');
    opts.className = 'eq-mcq';
    q.options.forEach((op, i) => {
      const wrap = document.createElement('label');
      wrap.className = 'eq-option' + (answers[q.id] === i ? ' selected' : '');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = q.id;
      radio.checked = answers[q.id] === i;
      radio.addEventListener('change', () => { answers[q.id] = i; saveSnapshot(); buildNav(); renderQuestion(); });
      const span = document.createElement('span');
      span.textContent = op;
      wrap.append(radio, span);
      opts.appendChild(wrap);
    });
    box.appendChild(opts);
  }

  const navBtns = document.createElement('div');
  navBtns.className = 'eq-nav-btns';
  const prev = document.createElement('button');
  prev.className = 'btn';
  prev.textContent = t('ex.prev');
  prev.disabled = currentIdx === 0;
  prev.addEventListener('click', () => { if (currentIdx > 0) { currentIdx--; renderQuestion(); buildNav(); } });
  const next = document.createElement('button');
  next.className = 'btn btn-primary';
  next.textContent = currentIdx === questions.length - 1 ? t('ex.last') : t('ex.next');
  next.disabled = currentIdx === questions.length - 1;
  next.addEventListener('click', () => { if (currentIdx < questions.length - 1) { currentIdx++; renderQuestion(); buildNav(); } });
  navBtns.append(prev, next);
  box.appendChild(navBtns);
}

function startTimer() {
  clearInterval(timerId);
  updateTimerUI();
  timerId = setInterval(() => {
    remain--;
    updateTimerUI();
    saveSnapshot();
    if (remain <= 0) {
      clearInterval(timerId);
      toast(t('ex.timeUp'), 'banner');
      finishExam();
    }
  }, 1000);
}

function faTime(s) {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function updateTimerUI() {
  const el = $('#exam-timer');
  el.textContent = faTime(remain);
  el.classList.toggle('warn', remain < 5 * 60);
}

function saveSnapshot() {
  try {
    localStorage.setItem(EXAM_KEY, JSON.stringify({
      answers, currentIdx, remaining: remain, startedAt: Date.now(),
    }));
  } catch { /* ignore */ }
}

function loadSnapshot() {
  try { return JSON.parse(localStorage.getItem(EXAM_KEY) || 'null'); } catch { return null; }
}

function clearSnapshot() { localStorage.removeItem(EXAM_KEY); }

function backToSetup() {
  clearInterval(timerId);
  $('#exam-runner').classList.add('hidden');
  $('#paper-mode').classList.add('hidden');
  $('#exam-report').classList.add('hidden');
  $('#exam-setup').classList.remove('hidden');
}

async function finishExam() {
  clearInterval(timerId);
  // جواب کوئری‌ها را ذخیره کن
  for (const q of questions) {
    if (q.type === 'query' && editors[q.id]) answers[q.id] = editors[q.id].getValue();
  }
  const report = grade();
  showReport(report);
}

/* ---------- تصحیح ---------- */
function grade() {
  const per = [];
  for (const q of questions) {
    let correct = false;
    let detail = '';
    if (q.type === 'query') {
      const ans = answers[q.id] || '';
      if (!String(ans).trim()) {
        detail = t('ex.noAnswer');
      } else if (checkDialect(ans).length) {
        correct = false;
        detail = t('ex.badDialect');
      } else {
        try {
          const dbU = engine.createFresh(q.db, q.preSQL || null);
          const runU = engine.executeOn(ans, dbU, { silent: true });
          if (runU.error) { detail = t('ex.yourError') + ' ' + runU.error.raw; }
          else {
            const dbS = engine.createFresh(q.db, q.preSQL || null);
            const runS = engine.executeOn(q.solution, dbS, { silent: true });
            const u = runU.resultSets.length ? runU.resultSets[runU.resultSets.length - 1] : null;
            const s = runS.resultSets.length ? runS.resultSets[runS.resultSets.length - 1] : null;
            const cmp = u && s ? compareResults(u, s, { ordered: !!q.ordered, checkColumnNames: false }) : { pass: false, diff: {} };
            correct = cmp.pass;
            detail = correct ? t('ex.outputOk') : t('ex.outputDiff');
          }
        } catch (e) { detail = t('ex.errPrefix') + ' ' + String(e.message || e); }
      }
    } else {
      correct = answers[q.id] === q.correct;
      detail = correct ? t('ex.mcCorrect') : t('ex.mcCorrectIs', { n: q.correct + 1 });
    }
    per.push({ q, correct, detail, answer: q.type === 'query' ? (answers[q.id] || t('ex.empty')) : answers[q.id] });
  }
  const score = per.filter(p => p.correct).length;
  return { per, score };
}

/* ---------- کارنامه ---------- */
function showReport(report) {
  $('#exam-runner').classList.add('hidden');
  $('#exam-report').classList.remove('hidden');
  clearSnapshot();
  const box = $('#exam-report');
  const score = report.score;
  const gradeText = score >= 18 ? t('ex.great') : score >= 14 ? t('ex.good') : score >= 10 ? t('ex.mid') : t('ex.weak');
  const tagStats = {};
  for (const p of report.per) {
    for (const tg of (p.q.tags || [t('ex.untagged')])) {
      tagStats[tg] = tagStats[tg] || { ok: 0, total: 0 };
      tagStats[tg].total++;
      if (p.correct) tagStats[tg].ok++;
    }
  }
  const weakTags = Object.entries(tagStats).filter(([, v]) => v.ok / v.total < 0.5).map(([tg]) => tg);
  const suggestions = [];
  for (const tg of weakTags) {
    const cands = levels.filter(l => (l.syllabusTags || []).includes(tg)).sort((a, b) => (a.difficulty || 0) - (b.difficulty || 0)).slice(0, 3);
    for (const c of cands) suggestions.push({ tag: tg, level: c });
  }

  box.innerHTML = `
    <h2>${t('ex.reportTitle')}</h2>
    <div class="report-score">
      <div class="score-num">${score} / ${questions.length}</div>
      <div class="score-note">${gradeText}</div>
    </div>
    <h3>${t('ex.tagBreakdown')}</h3>
    <div class="report-tags">
      ${Object.entries(tagStats).map(([tg, v]) => `
        <div class="report-tag ${v.ok / v.total < 0.5 ? 'weak' : ''}">
          <span>${tg}</span><span>${v.ok}/${v.total}</span>
        </div>`).join('')}
    </div>
    ${weakTags.length ? `
      <h3>${t('ex.retrainMap')}</h3>
      <p class="muted">${t('ex.weakIn', { tags: weakTags.join(tagSep()) })}</p>
      <div class="report-suggest">
        ${suggestions.map(s => `<a class="suggest-link" href="index.html?level=${s.level.id}">${s.level.id} — ${s.level.title} <span class="muted">(${s.tag})</span></a>`).join('')}
      </div>` : `<p class="ok-note">${t('ex.allOk')}</p>`}
    <h3>${t('ex.answerKey')}</h3>
    <div class="answer-key">
      ${report.per.map((p, i) => `
        <div class="key-item ${p.correct ? 'ok' : 'no'}">
          <div class="key-head">${t('ex.qResult', { n: i + 1, type: typeLabel(p.q), status: p.correct ? t('ex.correct') : t('ex.wrong') })}</div>
          <div class="key-prompt">${p.q.prompt}</div>
          ${p.q.type === 'query'
            ? `<div class="key-yours"><b>${t('ex.yours')}</b><pre dir="ltr">${escapeHtml(String(p.answer))}</pre>
               <b>${t('ex.expected')}</b><pre dir="ltr">${escapeHtml(p.q.solution)}</pre></div>`
            : `<div class="key-yours">${t('ex.yourChoice', { y: typeof p.answer === 'number' ? (p.answer + 1) : t('ex.notAnsweredMc'), n: p.q.correct + 1 })}</div>`}
          <div class="key-explain">${p.detail} ${p.q.explanation || ''}</div>
        </div>`).join('')}
    </div>
    <div class="report-actions">
      <button id="btn-again" class="btn btn-primary">${t('ex.again')}</button>
      <a href="index.html" class="btn">${t('ex.backToLearn')}</a>
    </div>`;
  box.querySelector('#btn-again').addEventListener('click', () => { $('#exam-report').classList.add('hidden'); $('#exam-setup').classList.remove('hidden'); });
}

/* ---------- حالت کاغذی ---------- */
function startPaper() {
  $('#exam-setup').classList.add('hidden');
  $('#paper-mode').classList.remove('hidden');
  const list = $('#paper-list');
  list.innerHTML = '';
  questions.forEach((q, i) => {
    const item = document.createElement('div');
    item.className = 'paper-item';
    item.innerHTML = `
      <div class="key-head">${t('ex.question', { n: i + 1, type: typeLabel(q), tags: (q.tags || []).join(tagSep()) })}</div>
      <div class="key-prompt">${q.prompt}</div>
      ${q.type === 'query' ? '<div class="paper-space">...</div>' : ''}
      <button class="btn reveal">${t('ex.reveal')}</button>
      <div class="paper-answer hidden"></div>`;
    item.querySelector('.reveal').addEventListener('click', async () => {
      const ans = item.querySelector('.paper-answer');
      ans.classList.remove('hidden');
      if (q.type === 'query') {
        ans.innerHTML = `<b>${t('ex.expected')}</b><pre dir="ltr">${escapeHtml(q.solution)}</pre><div class="run-here"></div>`;
        try {
          const h = engine.createFresh(q.db, q.preSQL || null);
          const r = engine.executeOn(q.solution, h, { silent: false });
          const holder = ans.querySelector('.run-here');
          if (r.resultSets.length) {
            const g = document.createElement('div');
            renderGrid(g, r.resultSets[r.resultSets.length - 1], { title: t('ex.liveRun') });
            holder.appendChild(g);
          } else {
            holder.innerHTML = `<div class="muted">${t('ex.noSelect')}</div>`;
          }
        } catch (e) {
          ans.querySelector('.run-here').textContent = t('ex.liveFail') + ' ' + String(e.message || e);
        }
      } else if (q.type === 'output') {
        ans.innerHTML = `<b>${t('ex.expected')}</b> ${t('ex.correctIs', { n: q.correct + 1 })}`;
        const g = document.createElement('div');
        renderGrid(g, { columns: q.options[q.correct].columns, rows: q.options[q.correct].rows }, {});
        ans.appendChild(g);
        ans.insertAdjacentHTML('beforeend', `<div class="key-explain">${q.explanation || ''}</div>`);
      } else {
        ans.innerHTML = `<b>${t('ex.expected')}</b> ${t('ex.correctIs', { n: q.correct + 1 })} — ${q.options[q.correct]}<div class="key-explain">${q.explanation || ''}</div>`;
      }
    });
    list.appendChild(item);
  });
}

/* ---------- فلش‌کارت ---------- */
function showFlashcards() {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  let idx = 0;
  const render = () => {
    const tr = traps[idx];
    wrap.innerHTML = `
      <div class="modal flashcard-modal">
        <div class="flash-card" id="flash-card" tabindex="0">
          <div class="flash-front"><span class="fc-num">${t('ex.trapN', { n: tr.n })}</span><h3>${tr.title}</h3><p>${tr.front}</p><span class="fc-hint">${t('ex.clickToFlip')}</span></div>
          <div class="flash-back"><h4 dir="ltr">${tr.code || ''}</h4><p>${tr.back}</p></div>
        </div>
        <div class="modal-actions">
          <button class="btn" id="fc-prev">${t('ex.prev')}</button>
          <span class="muted">${idx + 1}/${traps.length}</span>
          <button class="btn btn-primary" id="fc-next">${t('ex.next')}</button>
          <button class="btn" id="fc-close">${t('settings.close')}</button>
        </div>`;
    const card = wrap.querySelector('#flash-card');
    card.addEventListener('click', () => card.classList.toggle('flipped'));
    wrap.querySelector('#fc-prev').addEventListener('click', () => { idx = (idx - 1 + traps.length) % traps.length; render(); });
    wrap.querySelector('#fc-next').addEventListener('click', () => { idx = (idx + 1) % traps.length; render(); });
    wrap.querySelector('#fc-close').addEventListener('click', () => wrap.remove());
  };
  render();
  document.body.appendChild(wrap);
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

boot().catch(e => {
  document.body.innerHTML = `<div class="msg error">${t('ex.loadError', { msg: String(e.message || e) })}</div>`;
  console.error(e);
});
