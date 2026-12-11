/* run-tests.mjs — تست‌های پذیرش:
   ۱) راه‌حل هر مرحله باید PASS شود؛ starterSQL (جواب نمونهٔ غلط) باید FAIL شود.
   ۲) هر سؤال کوئری‌نویسی آزمون باید با راه‌حلش PASS شود.
   ۳) چک لهجه (LIMIT/NOW/...) باید رد شود.
   ۴) seedها قطعی باشند (دو بار اجرا = یک نتیجه).
   ۵) ریست DB بعد از DROP/DELETE همه‌چیز را برگرداند.
   ۶) جدول پوشش سیلابس → تولید LEVELS.md.
   اجرا: node tests/run-tests.mjs */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const initSqlJs = require(path.join(ROOT, 'vendor/sqljs/sql-wasm.js'));

const { Engine } = await import(path.join(ROOT, 'src/core/engine-wasm.js'));
const { validateLevel, checkDialect, compareResults } = await import(path.join(ROOT, 'src/core/validator.js'));

let passCount = 0, failCount = 0;
const failures = [];
function report(name, ok, detail = '') {
  if (ok) passCount++;
  else { failCount++; failures.push({ name, detail }); console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const engine = new Engine();
await engine.init({ sqlJsFactory: initSqlJs, wasmPath: path.join(ROOT, 'vendor/sqljs/sql-wasm.wasm') });
const seeds = {};
for (const name of ['certdb', 'shopdb', 'workshopdb']) {
  seeds[name] = fs.readFileSync(path.join(ROOT, `content/seeds/${name}.sql`), 'utf8');
}
engine.setSeeds(seeds);

// ۱) seed قطعی
{
  const a = engine.createFresh('certdb').raw.exec('SELECT * FROM Certificate ORDER BY CertID')[0].values;
  const b = engine.createFresh('certdb').raw.exec('SELECT * FROM Certificate ORDER BY CertID')[0].values;
  report('seed قطعی (دو اجرا یکسان)', JSON.stringify(a) === JSON.stringify(b));
}

// ۲) مرحله‌ها
const worldFiles = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w9'];
const worlds = [];
const levels = [];
for (const w of worldFiles) {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, `content/levels/en/${w}.json`), 'utf8'));
  for (const lv of j.levels) lv.world = lv.world || j.world;
  worlds.push(j);
  levels.push(...j.levels);
}

console.log(`\n=== تست ${levels.length} مرحله ===`);
for (const lv of levels) {
  // راه‌حل باید PASS شود
  const v = validateLevel(lv, engine, lv.solution);
  report(`solution PASS: ${lv.id}`, v.pass, JSON.stringify(v.messages.map(m => m.text)));
  // starter (جواب غلط نمونه) باید FAIL شود
  if (lv.starterSQL && lv.starterSQL.trim()) {
    const w = validateLevel(lv, engine, lv.starterSQL);
    report(`starter FAIL: ${lv.id}`, !w.pass, w.pass ? 'starter ناخواسته PASS شد!' : '');
  }
}

// ۳) چک لهجه
console.log('\n=== تست چک لهجه ===');
for (const [text, found] of [
  ['SELECT * FROM Person LIMIT 5', true],
  ["SELECT GETDATE() -- fine\nSELECT NOW()", true],
  ['CREATE TABLE a (id int AUTO_INCREMENT)', true],
  ["SELECT IFNULL(City,'x') FROM Person", true],
  ["SELECT UCASE(FullName) FROM Person", true],
  ['SELECT MID(FullName,1,3) FROM Person', true],
  ['CREATE OR REPLACE VIEW v AS SELECT 1', true],
  ['SELECT TOP 3 * FROM Person', false],
  ['SELECT ISNULL(City, NULL) FROM Person', false],
  ["SELECT * FROM Person WHERE [Date] > GETDATE()", false],
]) {
  const hits = checkDialect(text);
  report(`dialect: ${text.slice(0, 42).replace(/\n/g, ' ')}... → ${found ? 'رد' : 'تأیید'}`, (hits.length > 0) === found, `hits=${hits.length}`);
}

// ۴) راه‌حل‌های جایگزین
console.log('\n=== altSolutions قابل اجرا ===');
for (const lv of levels) {
  for (const alt of (lv.altSolutions || [])) {
    try {
      const h = engine.createFresh(lv.db, lv.preSQL || null);
      const r = engine.executeOn(alt.sql, h, { silent: true });
      report(`altSolution اجرا: ${lv.id}/${alt.title}`, !r.error, r.error?.raw);
    } catch (e) {
      report(`altSolution اجرا: ${lv.id}/${alt.title}`, false, String(e.message || e));
    }
  }
}

// ۵) آزمون: سؤال‌های کوئری‌نویسی
console.log('\n=== آزمون شبیه‌سازی‌شده ===');
const examQs = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/exam/en.json'), 'utf8'));
for (const q of examQs) {
  if (q.type === 'query') {
    const fakeLevel = { id: q.id, db: q.db, preSQL: q.preSQL || null, solution: q.solution, validate: {}, textRules: null };
    const v = validateLevel(fakeLevel, engine, q.solution);
    report(`exam solution PASS: ${q.id}`, v.pass, JSON.stringify(v.messages.map(m => m.text)));
  }
  if (q.type === 'output') {
    // گزینهٔ درست باید با اجرای واقعی showSQL برابر باشد
    const h = engine.createFresh(q.db, q.preSQL || null);
    const r = engine.executeOn(q.showSQL, h, { silent: true });
    let ok = !r.error && r.resultSets.length > 0;
    if (ok) {
      const got = r.resultSets[r.resultSets.length - 1];
      const exp = q.options[q.correct];
      const cmp = compareResults({ columns: got.columns, rows: got.rows }, { columns: exp.columns, rows: exp.rows }, { ordered: true });
      ok = cmp.pass;
    }
    report(`exam output گزینهٔ درست: ${q.id}`, ok, r.error?.raw || '');
  }
}

// ۶) ریست DB بعد از DROP/DELETE
console.log('\n=== ریست و ترمیم ===');
{
  engine.ensureDb('certdb');
  const h1 = engine.createFresh('certdb');
  h1.raw.exec('SELECT 1');
  engine.executeOn('DROP TABLE Certificate; DELETE FROM Person;', h1, { silent: true });
  const gone = h1.raw.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='Certificate'");
  report('DROP واقعاً انجام شده', gone.length === 0);
  const h2 = engine.createFresh('certdb');
  const back = h2.raw.exec("SELECT COUNT(*) FROM Certificate")[0].values[0][0];
  report('ریست DB همه‌چیز را برگرداند', back === 5);
}

// ۷) پوشش سیلابس → LEVELS.md
console.log('\n=== پوشش سیلابس ===');
const SYLLABUS = [
  ['DDL: CREATE', ['CREATE']], ['DDL: ALTER', ['ALTER']], ['DDL: DROP', ['DROP']],
  ['DML: INSERT', ['INSERT']], ['DML: UPDATE', ['UPDATE']], ['DML: DELETE', ['DELETE']],
  ['DQL: SELECT', ['SELECT']], ['DQL: WHERE', ['WHERE']], ['DQL: AND', ['AND']], ['DQL: OR', ['OR']], ['DQL: NOT', ['NOT']],
  ['DQL: LIKE', ['LIKE']], ['DQL: IS NULL', ['IS NULL']], ['DQL: BETWEEN', ['BETWEEN']], ['DQL: IN', ['IN']], ['DQL: TOP', ['TOP']],
  ['DQL: ORDER BY', ['ORDER BY']], ['DQL: GROUP BY', ['GROUP BY']], ['DQL: AS', ['AS']], ['DQL: UNION', ['UNION']], ['DQL: CASE', ['CASE']],
  ['Aggregate: SUM', ['SUM']], ['Aggregate: COUNT', ['COUNT']], ['Aggregate: AVG', ['AVG']], ['Aggregate: MIN', ['MIN']], ['Aggregate: MAX', ['MAX']],
  ['Constraints: PRIMARY KEY', ['PRIMARY KEY']], ['Constraints: FOREIGN KEY', ['FOREIGN KEY']], ['Constraints: NOT NULL', ['NOT NULL']],
  ['JOIN: INNER', ['INNER JOIN']], ['JOIN: LEFT', ['LEFT JOIN']], ['JOIN: RIGHT', ['RIGHT JOIN']], ['JOIN: FULL OUTER', ['FULL OUTER']],
  ['سایر: USE', ['USE']], ['سایر: VIEW', ['VIEW']], ['سایر: STORED PROCEDURE', ['STORED PROCEDURE']],
  ['سایر: DATA TYPES', ['DATA TYPES']], ['سایر: IDENTITY', ['IDENTITY']], ['سایر: SUBQUERY', ['SUBQUERY']],
];
const coverageRows = [];
let missing = 0;
for (const [item, keys] of SYLLABUS) {
  const hits = levels.filter(l => (l.syllabusTags || []).some(t => keys.some(k => t.toUpperCase().includes(k))));
  coverageRows.push({ item, levels: hits.map(h => h.id) });
  if (!hits.length) { missing++; console.error(`  ✗ پوشش‌ناقص: ${item}`); }
}
// ۱۴ تله: هر تله یک تمرین اختصاصی
const TRAP_COVERAGE = [
  ['تله ۱: ترتیب اجرا', 'w9-01'], ['تله ۲: alias در WHERE', 'w9-02'], ['تله ۳: WHERE/HAVING', 'w9-03'],
  ['تله ۴: DELETE/TRUNCATE/DROP', 'w9-04'], ['تله ۵: شکل‌های COUNT', 'w9-05'], ['تله ۶: AVG int + CAST', 'w9-06'],
  ['تله ۷: BETWEEN شامل مرز', 'w9-07'], ['تله ۸: NULL و IS NULL', 'w9-08'], ['تله ۹: NOT IN با NULL', 'w9-09'],
  ['تله ۱۰: قواعد UNION', 'w9-10'], ['تله ۱۱: ON vs WHERE', 'w9-11'], ['تله ۱۲: PK/FK', 'w9-12'],
  ['تله ۱۳: IDENTITY_INSERT', 'w8-06'], ['تله ۱۴: ORDER BY در VIEW', 'w8-04'],
];
for (const [item, id] of TRAP_COVERAGE) {
  const hit = levels.filter(l => l.id === id);
  coverageRows.push({ item, levels: hit.map(h => h.id) });
  if (!hit.length) { missing++; console.error(`  ✗ پوشش‌ناقص: ${item}`); }
}
report('پوشش کامل سیلابس (هیچ ردیف خالی)', missing === 0, `${missing} ردیف خالی`);

// تله‌ها هرکدام حداقل یک تمرین
const trapLevels = ['w9-01','w9-02','w9-03','w9-04','w9-05','w9-06','w9-07','w9-08','w9-09','w9-10','w9-11','w9-12','w8-04','w8-06'];
report('۱۴ تله هرکدام تمرین اختصاصی', trapLevels.every(id => levels.some(l => l.id === id)));

// تولید LEVELS.md
const md = [];
md.push('# LEVELS.md — فهرست مراحل و پوشش سیلابس\n');
md.push(`تولید خودکار توسط tests/run-tests.mjs — مجموعاً ${levels.length} مرحله + آزمون ۲۰ سؤالی.\n`);
md.push('| آیتم سیلابس | مراحل مربوط |');
md.push('|---|---|');
for (const r of coverageRows) {
  md.push(`| ${r.item} | ${r.levels.join('، ') || '—'} |`);
}
md.push('\n## فهرست کامل مراحل\n');
md.push('| شناسه | World | عنوان | تگ‌ها | سختی | امتحان |');
md.push('|---|---|---|---|---|---|');
for (const lv of levels) {
  md.push(`| ${lv.id}${lv.bonus ? ' (bonus)' : ''} | ${lv.world} | ${lv.title} | ${(lv.syllabusTags || []).join('، ')} | ${lv.difficulty || ''} | ${'★'.repeat(lv.examWeight || 0)} |`);
}
md.push('\n## آزمون\n');
md.push('| سؤال | نوع | تگ‌ها |');
md.push('|---|---|---|');
for (const q of examQs) {
  md.push(`| ${q.id} | ${q.type} | ${(q.tags || []).join('، ')} |`);
}
fs.writeFileSync(path.join(ROOT, 'LEVELS.md'), md.join('\n') + '\n');
console.log(`\nLEVELS.md تولید شد (${levels.length} مرحله، ${examQs.length} سؤال).`);

console.log(`\n===== نتیجه: ${passCount} پاس / ${failCount} شکست =====`);
if (failCount > 0) {
  console.error('شکست‌ها:');
  for (const f of failures) console.error(' - ' + f.name + (f.detail ? ' :: ' + f.detail : ''));
  process.exit(1);
}
