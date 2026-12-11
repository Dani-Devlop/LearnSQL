/* validator.js — اعتبارسنجی جواب کاربر:
   ۱) چک لهجه روی «متن کاربر» (نه SQL ترجمه‌شده)
   ۲) textRules هر مرحله (mustInclude / mustNotInclude / maxStatements)
   ۳) اجرا روی دیتابیس تازه + مقایسهٔ resultSet با خروجی راه‌حل (multiset/ordered)
   DOM-free؛ در Node هم اجرا می‌شود. */

import { normalizeSql, includesNormalized, countStatements } from './tokenizer.js';
import { typeKind } from './schema.js';
import { faError } from './error-fa.js';
import { t } from './i18n.js';

/* ---------- جدول تصحیح لهجه (بخش ۴ سند) ---------- */
export const DIALECT_FIXES = [
  { re: /\bLIMIT\b/i, found: 'LIMIT', fix: 'TOP', message: t('val.dialect.top'), example: 'SELECT TOP 3 * FROM Person' },
  { re: /\bAUTO_INCREMENT\b/i, found: 'AUTO_INCREMENT', fix: 'IDENTITY(1,1)', message: t('val.dialect.identity'), example: 'id int IDENTITY(1,1) PRIMARY KEY' },
  { re: /\bNOW\s*\(/i, found: 'NOW()', fix: 'GETDATE()', message: t('val.dialect.now'), example: "WHERE [Date] > GETDATE()" },
  { re: /\bIFNULL\s*\(/i, found: 'IFNULL', fix: 'ISNULL', message: t('val.dialect.isnull'), example: "ISNULL(City, 'Unknown')" },
  { re: /\bNVL\s*\(/i, found: 'NVL', fix: 'ISNULL', message: t('val.dialect.isnull'), example: "ISNULL(City, 'Unknown')" },
  { re: /\bUCASE\s*\(/i, found: 'UCASE', fix: 'UPPER', message: t('val.dialect.ucase'), example: 'UPPER(FullName)' },
  { re: /\bLCASE\s*\(/i, found: 'LCASE', fix: 'LOWER', message: t('val.dialect.lcase'), example: 'LOWER(FullName)' },
  { re: /\bMID\s*\(/i, found: 'MID', fix: 'SUBSTRING', message: t('val.dialect.mid'), example: 'SUBSTRING(FullName, 1, 4)' },
  { re: /CREATE\s+OR\s+REPLACE\s+VIEW/i, found: 'CREATE OR REPLACE VIEW', fix: 'CREATE/ALTER VIEW', message: t('val.dialect.view'), example: 'ALTER VIEW v AS SELECT ...' },
  { re: /\bFIRST\s*\(|\bLAST\s*\(/i, found: 'FIRST()/LAST()', fix: 'TOP 1 + ORDER BY', message: t('val.dialect.firstLast'), example: 'SELECT TOP 1 Score FROM Certificate ORDER BY Score DESC' },
  { re: /FORMAT\s*\(\s*[^,]+,\s*'[^']*Y/i, found: "FORMAT(x,'YYYY...')", fix: t('val.dialect.fixConvertReal'), message: t('val.dialect.formatPattern'), example: 'CONVERT(varchar(10), [Date], 120)' },
  { re: /`/, found: t('val.dialect.foundBacktick'), fix: t('val.dialect.fixBrackets'), message: t('val.dialect.backtick'), example: 'SELECT [Date] FROM Certificate' },
  { re: /\bREGEXP\b|\bRLIKE\b/i, found: 'REGEXP/RLIKE', fix: 'LIKE', message: t('val.dialect.regexp'), example: "WHERE City LIKE 'T%'" },
  { re: /\bENGINE\s*=\s*\w+/i, found: 'ENGINE=', fix: '—', message: t('val.dialect.engine'), example: '' },
  { re: /\bUNSIGNED\b/i, found: 'UNSIGNED', fix: '—', message: t('val.dialect.unsigned'), example: '' },
  { re: /\bDATE_FORMAT\s*\(/i, found: 'DATE_FORMAT', fix: 'CONVERT', message: t('val.dialect.dateFormat'), example: 'CONVERT(varchar(10), [Date], 120)' },
  { re: /\bCONCAT\s*\(/i, found: 'CONCAT', fix: t('val.dialect.fixConcatPlus'), message: t('val.dialect.concat'), example: "FirstName + ' ' + LastName" },
  { re: /\bIIF\s*\(/i, found: 'IIF', fix: 'CASE', message: t('val.dialect.iif'), example: "CASE WHEN Age >= 18 THEN 'Adult' ELSE 'Minor' END" },
];

export function checkDialect(userText) {
  const out = [];
  for (const f of DIALECT_FIXES) {
    if (f.re.test(userText)) out.push(f);
  }
  return out;
}

/* ---------- textRules ---------- */
export function checkTextRules(level, userText) {
  const errors = [];
  const rules = level.textRules || {};
  const norm = normalizeSql(userText);
  if (rules.mustInclude) {
    for (const p of rules.mustInclude) {
      if (!includesNormalized(norm, p)) errors.push(t('val.mustInclude', { p }));
    }
  }
  if (rules.mustNotInclude) {
    for (const p of rules.mustNotInclude) {
      if (includesNormalized(norm, p)) errors.push(t('val.mustNotInclude', { p, alt: p === 'LIMIT' ? t('val.mustNotInclude.altTop') : t('val.mustNotInclude.altForbidden') }));
    }
  }
  if (rules.maxStatements != null) {
    const c = countStatements(userText);
    if (c > rules.maxStatements) errors.push(t('val.maxStatements', { max: rules.maxStatements, c }));
  }
  return errors;
}

/* ---------- مقایسه resultSet ---------- */
function normCell(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Math.round(v * 1e9) / 1e9;
  const s = String(v);
  const asNum = Number(s);
  if (s.trim() !== '' && !isNaN(asNum) && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s.trim())) return Math.round(asNum * 1e9) / 1e9;
  return s;
}

function rowKey(cells) {
  return JSON.stringify(cells.map(normCell));
}

function cmpCells(a, b) {
  const na = normCell(a);
  const nb = normCell(b);
  if (na === null && nb === null) return true;
  if (na === null || nb === null) return false;
  return na === nb;
}

/** مقایسهٔ دو جدول نتیجه؛ خروجی: {pass, diff} */
export function compareResults(userRS, expRS, { ordered = false, checkColumnNames = false } = {}) {
  const diff = { rowPairs: [], columnInfo: null };
  if (!userRS) return { pass: false, diff: { ...diff, reason: t('val.noResult') } };
  if (!expRS) return { pass: false, diff: { ...diff, reason: t('val.internalNoRef') } };

  if (userRS.columns.length !== expRS.columns.length) {
    diff.columnInfo = { user: userRS.columns, expected: expRS.columns };
    return { pass: false, diff: { ...diff, reason: t('val.colCount', { u: userRS.columns.length, e: expRS.columns.length }) } };
  }
  if (checkColumnNames) {
    const ok = userRS.columns.every(c => expRS.columns.some(e => e.toLowerCase() === c.toLowerCase()));
    if (!ok) {
      diff.columnInfo = { user: userRS.columns, expected: expRS.columns };
      return { pass: false, diff: { ...diff, reason: t('val.colNames') } };
    }
  }

  const uRows = userRS.rows;
  const eRows = expRS.rows;
  if (uRows.length !== eRows.length) {
    diff.rowPairs = buildPairs(uRows, eRows);
    return { pass: false, diff: { ...diff, reason: t('val.rowCount', { u: uRows.length, e: eRows.length }) } };
  }

  if (ordered) {
    for (let i = 0; i < eRows.length; i++) {
      const eq = uRows[i].length === eRows[i].length && uRows[i].every((c, j) => cmpCells(c, eRows[i][j]));
      diff.rowPairs.push({ index: i, user: uRows[i], expected: eRows[i], equal: eq });
    }
    const pass = diff.rowPairs.every(p => p.equal);
    return { pass, diff };
  }

  // multiset: مرتب‌سازی روی کلید سلول‌ها
  const uSorted = uRows.map(rowKey).sort();
  const eSorted = eRows.map(rowKey).sort();
  const uArr = [...uRows].sort((a, b) => rowKey(a) < rowKey(b) ? -1 : 1);
  const eArr = [...eRows].sort((a, b) => rowKey(a) < rowKey(b) ? -1 : 1);
  let allEq = true;
  for (let i = 0; i < eArr.length; i++) {
    const eq = rowKey(uArr[i]) === rowKey(eArr[i]);
    if (!eq) allEq = false;
    diff.rowPairs.push({ index: i, user: uArr[i], expected: eArr[i], equal: eq });
  }
  void uSorted; void eSorted;
  return { pass: allEq, diff };
}

function buildPairs(uRows, eRows) {
  const pairs = [];
  const u = [...uRows], e = [...eRows];
  const usedU = new Array(u.length).fill(false);
  for (const er of e) {
    let matchIdx = -1;
    for (let i = 0; i < u.length; i++) {
      if (!usedU[i] && u[i].length === er.length && u[i].every((c, j) => cmpCells(c, er[j]))) { matchIdx = i; break; }
    }
    if (matchIdx >= 0) {
      usedU[matchIdx] = true;
      pairs.push({ user: u[matchIdx], expected: er, equal: true, missing: false, extra: false });
    } else {
      pairs.push({ user: null, expected: er, equal: false, missing: true, extra: false });
    }
  }
  for (let i = 0; i < u.length; i++) {
    if (!usedU[i]) pairs.push({ user: u[i], expected: null, equal: false, missing: false, extra: true });
  }
  return pairs;
}

/* ---------- اعتبارسنجی کامل مرحله ---------- */
export function validateLevel(level, engine, userSQL) {
  const res = { pass: false, stage: null, messages: [], diff: null, userResult: null, expected: null };

  // ۱) لهجه
  const d = checkDialect(userSQL);
  if (d.length) {
    res.stage = 'dialect';
    res.messages = d.map(x => ({ type: 'error', title: t('val.dialectTitle'), text: t('val.dialectFix', { msg: x.message, fix: x.example || x.fix }) }));
    return res;
  }

  // ۲) textRules
  const tr = checkTextRules(level, userSQL);
  if (tr.length) {
    res.stage = 'rules';
    res.messages = tr.map(m => ({ type: 'error', title: t('val.rulesTitle'), text: m }));
    return res;
  }

  // ۳) اجرا روی دیتابیس تازه
  if (level.validate.mode === 'dbCreated' && level.validate.expect?.name) {
    engine.dbs.delete(level.validate.expect.name);
  }
  const dbUser = engine.createFresh(level.db, level.preSQL || null);
  const runUser = engine.executeOn(userSQL, dbUser, { silent: false });
  if (runUser.error) {
    res.stage = 'run';
    res.messages = [{ type: 'error', title: runUser.error.title, text: `${runUser.error.why}${runUser.error.fix ? ' — ' + runUser.error.fix : ''}` }];
    return res;
  }

  // ۴) نتیجهٔ کاربر: یا postCheck یا آخرین SELECT
  let userRS = null;
  if (level.validate.postCheck) {
    const pc = dbUser.raw.exec(level.validate.postCheck);
    if (pc.length) userRS = { columns: pc[pc.length - 1].columns, rows: pc[pc.length - 1].values };
    res.messages.push({ type: 'info', text: t('val.postCheckInfo') });
  } else if (runUser.resultSets.length) {
    const last = runUser.resultSets[runUser.resultSets.length - 1];
    userRS = { columns: last.columns, rows: last.rows };
  }
  res.userResult = userRS;

  // ۵) نتیجهٔ مرجع از اجرای راه‌حل روی همان seed
  const dbSol = engine.createFresh(level.db, level.preSQL || null);
  const runSol = engine.executeOn(level.solution, dbSol, { silent: true });
  if (runSol.error) {
    res.stage = 'internal';
    res.messages = [{ type: 'error', title: t('val.solutionError'), text: runSol.error.raw }];
    return res;
  }
  let expRS = null;
  if (level.validate.postCheck) {
    const pc = dbSol.raw.exec(level.validate.postCheck);
    if (pc.length) expRS = { columns: pc[pc.length - 1].columns, rows: pc[pc.length - 1].values };
  } else if (runSol.resultSets.length) {
    const last = runSol.resultSets[runSol.resultSets.length - 1];
    expRS = { columns: last.columns, rows: last.rows };
  }
  res.expected = expRS;

  if (userRS === null && expRS === null) {
    // مرحلهٔ اجرایی بدون خروجی SELECT (مثل schemaCheck) → بررسی حالت
    return validateStateful(level, dbUser, dbSol, res, engine);
  }
  if (userRS === null) {
    res.stage = 'compare';
    res.diff = { reason: t('val.noSelectCompare') };
    return res;
  }

  // ۶) مقایسه
  const cmp = compareResults(userRS, expRS, {
    ordered: !!level.validate.ordered,
    checkColumnNames: !!level.validate.checkColumnNames,
  });
  res.stage = 'compare';
  res.pass = cmp.pass;
  res.diff = cmp.diff;
  if (cmp.pass) {
    res.messages = [{ type: 'success', text: pickSuccess(level) }];
  } else if (res.diff.reason) {
    res.messages = [{ type: 'error', title: t('val.diffTitle'), text: res.diff.reason }];
  }
  return res;
}

function validateStateful(level, dbUser, dbSol, res, engine) {
  const v = level.validate;
  if (v.mode === 'dbCreated') {
    const name = (v.expect && v.expect.name) || '';
    res.stage = 'state';
    res.pass = name ? engine.dbs.has(name) : true;
    res.messages = res.pass
      ? [{ type: 'success', text: pickSuccess(level) }]
      : [{ type: 'error', title: t('val.dbNotCreatedTitle'), text: t('val.dbNotCreated', { name }) }];
    return res;
  }
  if (v.mode === 'schema') {
    const problems = checkSchema(v.expect, dbUser.ctx.registry);
    res.stage = 'schema';
    res.pass = problems.length === 0;
    res.messages = res.pass
      ? [{ type: 'success', text: pickSuccess(level) }]
      : problems.map(p => ({ type: 'error', title: t('val.schemaTitle'), text: p }));
    return res;
  }
  // حالت پیش‌فرض: فقط عدم خطا کافی است؟ خیر — دیتابیس‌های دو سمت باید هم‌وضعیت باشند
  const cmp = compareTableState(dbUser, dbSol);
  res.stage = 'state';
  res.pass = cmp.pass;
  res.diff = cmp.diff;
  res.messages = res.pass
    ? [{ type: 'success', text: pickSuccess(level) }]
    : [{ type: 'error', title: t('val.stateDiffTitle'), text: cmp.diff.reason }];
  return res;
}

function checkSchema(expect, registry) {
  const problems = [];
  for (const ts of expect.tables || []) {
    const tbl = registry.getTable(ts.name);
    if (!tbl) { problems.push(t('val.schema.noTable', { name: ts.name })); continue; }
    for (const c of ts.columns || []) {
      const col = tbl.columns.find(x => x.name.toLowerCase() === c.name.toLowerCase());
      if (!col) { problems.push(t('val.schema.noColumn', { col: c.name, table: ts.name })); continue; }
      if (c.pk && !col.pk) problems.push(t('val.schema.needPk', { col: c.name }));
      if (c.notNull && !col.notNull) problems.push(t('val.schema.needNotNull', { col: c.name }));
      if (c.type && typeMatches(col.type, c.type) === false) problems.push(t('val.schema.needType', { col: c.name, type: c.type, now: col.type }));
      if (c.identity && !col.identity) problems.push(t('val.schema.needIdentity', { col: c.name }));
      if (c.references && (!col.references || col.references.table.toLowerCase() !== String(c.references.table).toLowerCase())) {
        problems.push(t('val.schema.needFk', { col: c.name, ref: c.references.table }));
      }
    }
  }
  return problems;
}

function typeMatches(actualType, wanted) {
  const a = typeKind(actualType);
  const w = typeKind(wanted);
  return a === w;
}

function compareTableState(dbUser, dbSol) {
  const tablesU = Object.keys(dbUser.ctx.registry.tables).sort();
  const tablesS = Object.keys(dbSol.ctx.registry.tables).sort();
  if (tablesU.join() !== tablesS.join()) {
    return { pass: false, diff: { reason: t('val.tablesDiff', { u: tablesU.join(t('val.listSep')), e: tablesS.join(t('val.listSep')) }) } };
  }
  for (const tn of tablesS) {
    const su = dumpTable(dbUser, tn);
    const ss = dumpTable(dbSol, tn);
    const cmp = compareResults(su, ss, { ordered: false });
    if (!cmp.pass) return { pass: false, diff: cmp.diff.reason ? cmp.diff : { reason: t('val.tableContentDiff', { name: tn }) } };
  }
  return { pass: true, diff: null };
}

function dumpTable(db, name) {
  const r = db.raw.exec(`SELECT * FROM "${name}"`);
  if (!r.length) return { columns: [], rows: [] };
  return { columns: r[0].columns, rows: r[0].values };
}

function pickSuccess(level) {
  const arr = [
    t('val.success.1'),
    t('val.success.2'),
    t('val.success.3'),
    t('val.success.4'),
  ];
  return arr[(level.id || '').length % arr.length];
}
