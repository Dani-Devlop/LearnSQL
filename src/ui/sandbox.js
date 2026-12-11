/* sandbox.js — سندباکس آزاد: همهٔ DBها، بدون ارزیابی، با Reset و دانلود اسکریپت */

import { Engine } from '../core/engine-wasm.js';
import { t, initI18n } from '../core/i18n.js';
import { createEditor } from './editor.js';
import { renderGrid } from './grid.js';
import { renderVisualization } from './visualizations/viz.js';
import { progress } from '../state/progress.js';
import { toast } from './dialogs.js';

const $ = (s) => document.querySelector(s);

let engine = null;
let editor = null;
let sessionScript = [];

async function boot() {
  await initI18n(progress.lang);
  engine = new Engine();
  await engine.init({ sqlJsFactory: window.initSqlJs, wasmPath: 'vendor/sqljs/sql-wasm.wasm' });
  const seeds = {};
  for (const name of ['certdb', 'shopdb', 'workshopdb']) {
    seeds[name] = await (await fetch(`content/seeds/${name}.sql`)).text();
  }
  engine.setSeeds(seeds);
  const startDb = $('#db-select').value;
  engine.dbs.set(startDb, engine.createFresh(startDb));
  engine.currentDb = startDb;

  editor = createEditor($('#editor'), {
    schemaProvider,
    onRun: run,
    placeholder: t('sb.placeholder'),
  });

  $('#btn-run').addEventListener('click', run);
  $('#btn-reset').addEventListener('click', () => {
    const name = $('#db-select').value;
    engine.dbs.set(name, engine.createFresh(name));
    engine.currentDb = name;
    toast(t('sb.resetToast', { db: name }));
  });
  $('#db-select').addEventListener('change', () => {
    const name = $('#db-select').value;
    if (!engine.dbs.has(name) || !engine.dbs.get(name).ctx.registry.getTable) {
      engine.dbs.set(name, engine.createFresh(name));
    }
    engine.currentDb = name;
    toast(t('sb.dbCurrent', { name }));
  });
  $('#btn-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(editor.getValue()); toast(t('sb.copied')); } catch { toast(t('sb.copyFail'), 'error'); }
  });
  $('#btn-download').addEventListener('click', () => {
    const blob = new Blob([sessionScript.join('\nGO\n')], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'my-sandbox-script.sql';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
  });
  $('#sb-tabs').querySelectorAll('button[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      $('#sb-tabs').querySelectorAll('button[data-tab]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      $('#tab-' + btn.dataset.tab).classList.add('active');
    });
  });
  $('#theme-btn').addEventListener('click', () => {
    progress.theme = progress.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = progress.theme;
    try { localStorage.setItem('learnsql-v1', JSON.stringify(progress)); } catch { /* quota */ }
  });
  document.documentElement.dataset.theme = progress.theme || 'dark';

  // شیت انیمیشن در موبایل/تبلت
  const fab = document.createElement('button');
  fab.className = 'viz-fab';
  fab.innerHTML = t('fab.viz');
  fab.addEventListener('click', () => {
    document.body.classList.add('viz-open');
    $('#drawer-backdrop').classList.remove('hidden');
  });
  document.body.appendChild(fab);
  $('#drawer-backdrop').addEventListener('click', () => {
    document.body.classList.remove('viz-open');
    $('#drawer-backdrop').classList.add('hidden');
  });

  runSample();
}

function runSample() {
  editor.setValue(`${t('sb.sampleComment')}
USE shopdb;
SELECT TOP 5 c.CompanyName, COUNT(o.OrderID) AS OrderCount
FROM Customers c
LEFT JOIN Orders o ON c.CustomerID = o.CustomerID
GROUP BY c.CompanyName
ORDER BY OrderCount DESC;`);
  run();
}

function schemaProvider() {
  try {
    const h = engine.dbs.get(engine.currentDb);
    const desc = h.ctx.registry.describe();
    const map = {};
    for (const t of desc) map[t.name] = t.columns.map(c => c.name);
    return map;
  } catch { return {}; }
}

function run() {
  const text = editor.getValue();
  if (!text.trim()) return;
  const db = $('#db-select').value;
  if (!engine.dbs.has(db)) engine.dbs.set(db, engine.createFresh(db));
  const result = engine.execute(text, { db });
  if (result.currentDb) {
    $('#db-select').value = result.currentDb;
  }
  sessionScript.push(text);
  // رندر
  $('#tab-result').innerHTML = '';
  $('#tab-messages').innerHTML = '';
  $('#tab-translation').innerHTML = '';
  if (result.statements) {
    for (const st of result.statements) {
      const box = document.createElement('div');
      box.className = 'tr-box';
      box.innerHTML = `<div class="tr-title">${t('sb.translated')}</div><pre dir="ltr">${escapeHtml(st.translated || st.original)}</pre>
        ${(st.notes || []).map(n => `<div class="tr-note">${n.text}</div>`).join('')}`;
      $('#tab-translation').appendChild(box);
    }
  }
  for (const m of result.messages) {
    const el = document.createElement('div');
    el.className = 'msg ' + m.type;
    el.textContent = m.text;
    $('#tab-messages').appendChild(el);
  }
  for (const b of result.banners) {
    const el = document.createElement('div');
    el.className = 'msg banner';
    el.textContent = b.text;
    $('#tab-messages').appendChild(el);
  }
  if (result.error) {
    const el = document.createElement('div');
    el.className = 'msg error';
    el.textContent = `${result.error.title}: ${result.error.why} — ${result.error.fix}`;
    $('#tab-messages').appendChild(el);
  }
  if (result.resultSets.length) {
    renderGrid($('#tab-result'), result.resultSets[result.resultSets.length - 1], {});
  } else {
    renderGrid($('#tab-result'), { columns: null, rows: [] }, {});
  }
  $('#tab-result').classList.add('active');
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  $('#tab-result').classList.add('active');
  $('#sb-tabs').querySelectorAll('button[data-tab]').forEach(b => b.classList.remove('active'));
  $('#sb-tabs').querySelector('button[data-tab="result"]').classList.add('active');
  renderVisualization($('#viz-panel'), { db: $('#db-select').value }, engine, text);
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

boot().catch(e => {
  $('#app').innerHTML = `<div class="msg error">${t('sb.bootError', { msg: String(e.message || e) })}</div>`;
  console.error(e);
});
