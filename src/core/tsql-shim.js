/* tsql-shim.js — لایهٔ ترجمهٔ T-SQL به SQLite برای حالت «موتور مرورگر».
   شفاف: هر بازنویسی در notes اعلام می‌شود و در تب «ترجمهٔ اجرا» دیده می‌شود.
   این ماژول DOM-free است (در Node هم برای تست‌ها اجرا می‌شود). */

import { stripComments, splitStatements, topSplit, firstKeyword } from './tokenizer.js';
import { parseCreateTable, cleanIdent, mapType, typeKind, SchemaRegistry } from './schema.js';
import { t } from './i18n.js';

export class TsqlError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.code = code;
    this.detail = detail || '';
    this.isTsql = true;
  }
}

/* ---------- کمکی‌های string-aware ---------- */

/** متن را به قطعه‌های کد و رشته تقسیم می‌کند تا regex فقط روی کد اعمال شود */
function splitStrings(text) {
  const parts = [];
  let i = 0, n = text.length, cur = '', isStr = false, curType = false;
  const flush = () => { if (cur) { parts.push({ str: curType, text: cur }); cur = ''; } };
  while (i < n) {
    if (!isStr && (text[i] === 'N' && text[i + 1] === "'")) {
      flush(); isStr = true; curType = true; cur = "N'"; i += 2;
      continue;
    }
    if (!isStr && text[i] === "'") {
      flush(); isStr = true; curType = true; cur = "'"; i++;
      continue;
    }
    if (isStr) {
      if (text[i] === "'" && text[i + 1] === "'") { cur += "''"; i += 2; continue; }
      cur += text[i];
      if (text[i] === "'") { flush(); isStr = false; }
      i++;
      continue;
    }
    cur += text[i]; i++;
  }
  flush();
  return parts;
}

function joinParts(parts) { return parts.map(p => p.text).join(''); }

/** regex replace فقط روی بخش‌های غیر رشته‌ای */
function replaceOutsideStrings(text, regex, replacer) {
  return joinParts(splitStrings(text).map(p => p.str ? p : { str: false, text: p.text.replace(regex, replacer) }));
}

function testOutsideStrings(text, regex) {
  return splitStrings(text).some(p => !p.str && regex.test(p.text));
}

/** یافتن پرانتز جفت‌کننده از یک اندیس */
function findMatchingParen(text, openIdx) {
  let depth = 0, i = openIdx;
  const parts = splitStrings(text);
  // map char index → isString
  let s = '';
  for (const p of parts) { for (const _ of p.text) s += p.str ? '1' : '0'; }
  while (i < text.length) {
    if (s[i] === '1') { i++; continue; }
    if (text[i] === '(') depth++;
    else if (text[i] === ')') { depth--; if (depth === 0) return i; }
    i++;
  }
  return -1;
}

/* ---------- توکنایزر سبک ---------- */
function tokenize(sql) {
  const tokens = [];
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    if (/\s/.test(ch)) { let j = i; while (j < n && /\s/.test(sql[j])) j++; tokens.push({ type: 'ws', text: sql.slice(i, j) }); i = j; continue; }
    if (ch === 'N' && sql[i + 1] === "'") {
      let j = i + 2; let s = "'";
      while (j < n) { if (sql[j] === "'" && sql[j + 1] === "'") { s += "''"; j += 2; continue; } s += sql[j]; if (sql[j] === "'") { j++; break; } j++; }
      tokens.push({ type: 'string', text: s }); i = j; continue;
    }
    if (ch === "'") {
      let j = i + 1; let s = "'";
      while (j < n) { if (sql[j] === "'" && sql[j + 1] === "'") { s += "''"; j += 2; continue; } s += sql[j]; if (sql[j] === "'") { j++; break; } j++; }
      tokens.push({ type: 'string', text: s }); i = j; continue;
    }
    if (ch === '"') {
      let j = i + 1; let s = '"';
      while (j < n) { s += sql[j]; if (sql[j] === '"') { j++; break; } j++; }
      tokens.push({ type: 'dstr', text: s }); i = j; continue;
    }
    if (ch === '[') {
      let j = i + 1; let s = '[';
      while (j < n) { s += sql[j]; if (sql[j] === ']') { j++; break; } j++; }
      tokens.push({ type: 'bracket', text: s }); i = j; continue;
    }
    if (ch === '@') {
      let j = i + 1; while (j < n && /[\w$#@]/.test(sql[j])) j++;
      tokens.push({ type: 'param', text: sql.slice(i, j) }); i = j; continue;
    }
    if (/[A-Za-z_#]/.test(ch)) {
      let j = i; while (j < n && /[\w$#@]/.test(sql[j])) j++;
      tokens.push({ type: 'word', text: sql.slice(i, j) }); i = j; continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i; while (j < n && /[0-9.]/.test(sql[j])) j++;
      tokens.push({ type: 'number', text: sql.slice(i, j) }); i = j; continue;
    }
    tokens.push({ type: 'punct', text: ch }); i++;
  }
  return tokens;
}

/** فرم کانونی: N'x'→'x'، [x]→"x" یا شناسهٔ ساده */
function canonicalize(stmt) {
  const tokens = tokenize(stmt);
  let out = '';
  for (const t of tokens) {
    if (t.type === 'bracket') {
      const inner = t.text.slice(1, -1);
      out += /^[\w$#]+$/.test(inner) && !/^\d/.test(inner) ? inner : `"${inner}"`;
    } else if (t.type === 'word' && /^(N)$/i.test(t.text)) {
      out += t.text;
    } else out += t.text;
  }
  return out;
}

/* ---------- مترجم ---------- */

export class DbCtx {
  constructor(name) {
    this.name = name;
    this.registry = new SchemaRegistry();
    this.vars = new Map();
    this.identityInsert = new Set();
    this.procs = new Map();
    this.lastIdentity = null;
    this.identityState = new Map(); // table → {seed, step, last}
  }
}

export class Shim {
  constructor() {
    this.version = '1.0';
  }

  /** ترجمهٔ یک statement. خروجی: {kind, sql?, meta?, notes[], post?} */
  translate(stmt, ctx) {
    const original = stmt;
    const stripped = stripComments(stmt);
    const canon = canonicalize(stripped).replace(/\s+/g, ' ').trim();
    const kw = firstKeyword(stripped);
    const notes = [];

    switch (kw) {
      case 'USE': {
        const m = canon.match(/^USE\s+([#.\[\]\w"]+)/i);
        if (!m) throw new TsqlError('SYNTAX', t('shim.useNoDb'));
        return { kind: 'use', meta: { db: cleanIdent(m[1]) }, original, notes };
      }
      case 'CREATE': {
        if (/^CREATE\s+DATABASE/i.test(canon)) {
          const m = canon.match(/^CREATE\s+DATABASE\s+([#.\[\]\w"]+)/i);
          if (!m) throw new TsqlError('SYNTAX', t('shim.createDbNeedsName'));
          notes.push({ level: 'info', text: t('shim.dbCreatedSim', { name: cleanIdent(m[1]) }) });
          return { kind: 'create-db', meta: { name: cleanIdent(m[1]) }, original, notes };
        }
        if (/^CREATE\s+(VIEW)/i.test(canon)) return this.translateView(canon, original, notes, ctx, false);
        if (/^CREATE\s+(PROCEDURE|PROC)\b/i.test(canon)) return this.translateCreateProc(canon, original, notes);
        if (/^CREATE\s+TABLE/i.test(canon)) return this.translateCreateTable(canon, original, notes, ctx);
        if (/^CREATE\s+INDEX/i.test(canon)) {
          notes.push({ level: 'info', text: t('shim.indexNotInSyllabus') });
        }
        break; // بقیه → sqlite
      }
      case 'ALTER': {
        if (/^ALTER\s+VIEW/i.test(canon)) return this.translateView(canon, original, notes, ctx, true);
        if (/^ALTER\s+TABLE/i.test(canon)) return this.translateAlterTable(canon, original, notes, ctx);
        break;
      }
      case 'DROP': {
        if (/^DROP\s+DATABASE/i.test(canon)) {
          const m = canon.match(/^DROP\s+DATABASE\s+([#.\[\]\w"]+)/i);
          notes.push({ level: 'warn', text: t('shim.dropDbWarn', { name: cleanIdent(m ? m[1] : '') }) });
          return { kind: 'drop-db', meta: { name: cleanIdent(m[1]) }, original, notes };
        }
        if (/^DROP\s+(PROCEDURE|PROC)\b/i.test(canon)) {
          const m = canon.match(/^DROP\s+(?:PROCEDURE|PROC)\s+([#.\[\]\w"]+)/i);
          return { kind: 'drop-proc', meta: { name: cleanIdent(m[1]) }, original, notes };
        }
        if (/^DROP\s+TABLE/i.test(canon)) {
          const m = canon.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([#.\[\]\w"]+)/i);
          return { kind: 'sqlite', sql: `DROP TABLE ${cleanIdent(m[1])}`, original, notes, post: { dropTable: cleanIdent(m[1]) } };
        }
        break;
      }
      case 'EXEC': case 'EXECUTE': {
        return this.translateExec(canon, original, notes);
      }
      case 'TRUNCATE': {
        const m = canon.match(/^TRUNCATE\s+TABLE\s+([#.\[\]\w"]+)/i);
        if (!m) throw new TsqlError('SYNTAX', t('shim.truncateNeedsTable'));
        const tbl = cleanIdent(m[1]);
        notes.push({ level: 'warn', text: t('shim.truncateNote') });
        return { kind: 'sqlite', sql: `DELETE FROM "${tbl}"`, original, notes, post: { resetIdentity: tbl } };
      }
      case 'DECLARE': {
        const m = canon.match(/^DECLARE\s+(@[\w$#@]+)\s+([A-Za-z_][\w]*[^=]*?)(?:\s*=\s*([\s\S]+))?$/i);
        if (!m) throw new TsqlError('SYNTAX', t('shim.declareSyntax'));
        return { kind: 'var-decl', meta: { name: m[1], expr: m[3] || null }, original, notes };
      }
      case 'SET': {
        if (/^SET\s+IDENTITY_INSERT/i.test(canon)) {
          const m = canon.match(/^SET\s+IDENTITY_INSERT\s+([#.\[\]\w"]+)\s+(ON|OFF)/i);
          if (!m) throw new TsqlError('SYNTAX', t('shim.identityInsertSyntax'));
          notes.push({ level: 'warn', text: m[2].toUpperCase() === 'ON'
            ? t('shim.identityInsertOn', { table: cleanIdent(m[1]) })
            : t('shim.identityInsertOff', { table: cleanIdent(m[1]) }) });
          return { kind: 'identity-insert', meta: { table: cleanIdent(m[1]), on: m[2].toUpperCase() === 'ON' }, original, notes };
        }
        const m = canon.match(/^SET\s+(@[\w$#@]+)\s*=\s*([\s\S]+)$/i);
        if (!m) throw new TsqlError('SYNTAX', t('shim.setSupported'));
        return { kind: 'var-set', meta: { name: m[1], expr: m[2] }, original, notes };
      }
      case 'RETURN': return { kind: 'return', original, notes };
      case 'SELECT': break; // پایین‌تر
    }

    /* ---- statementهای معمولی SQLite ---- */
    const res = this.translateSql(canon, original, notes, ctx);
    return res;
  }

  /* ---------- هستهٔ ترجمهٔ SQL ---------- */
  translateSql(canon, original, notes, ctx) {
    let sql = canon;
    let post = {};

    /* شناسه‌های dbo. حذف شوند */
    sql = replaceOutsideStrings(sql, /(^|[^.\w"'])dbo\s*\.\s*(?=[A-Za-z_#\[])/gi, '$1');
    if (/dbo\s*\./i.test(sql)) notes.push({ level: 'info', text: t('shim.dboRemoved') });

    /* LIKE با [charlist] → تابع TSQLLIKE */
    sql = this.rewriteLikeCharlist(sql, notes);

    /* ISNULL در SQLite کلمهٔ رزرو است؛ به تابع معادل تبدیل می‌شود */
    sql = replaceOutsideStrings(sql, /\bISNULL\s*\(/gi, 'TSQLISNULL(');

    /* پارامتر اول DATEADD/DATEDIFF/DATEPART که در T-SQL بدون کوتیشن است */
    sql = replaceOutsideStrings(sql, /\b(DATEADD|DATEDIFF|DATEPART)\s*\(\s*(year|yy|yyyy|quarter|qq|q|month|mm|m|day|dd|d|dayofyear|y|week|wk|ww|hour|hh|minute|mi|n|second|ss|s|weekday|dw)\b\s*,/gi,
      (m0, fn, part) => `${fn}('${part}',`);

    /* زیرکوئری‌های TOP دار */
    sql = this.wrapNestedTop(sql, notes);

    /* TOP بیرونی */
    const topInfo = this.extractTop(sql);
    if (topInfo) {
      sql = topInfo.sql;
      if (topInfo.percent) notes.push({ level: 'info', text: t('shim.topPercentCut', { n: topInfo.n }) });
      else if (topInfo.ties) notes.push({ level: 'info', text: t('shim.topTiesCut', { n: topInfo.n }) });
      else notes.push({ level: 'info', text: `TOP ${topInfo.n} → LIMIT ${topInfo.n}` });
    }

    /* ORDER BY: اصلاح ترتیب NULL مطابق SQL Server (NULL آخر در ASC، اول در DESC) */
    sql = this.fixOrderByNulls(sql, notes);

    if (topInfo && (topInfo.percent || topInfo.ties)) {
      post.topApply = { n: topInfo.n, percent: topInfo.percent, ties: topInfo.ties, orderCols: this.parseOrderCols(sql) };
      if (topInfo.ties) notes.push({ level: 'info', text: t('shim.withTiesNote') });
    }

    if (topInfo && !topInfo.percent && !topInfo.ties) {
      sql = `${sql} LIMIT ${topInfo.n}`;
    }

    /* SELECT ... INTO */
    const intoM = sql.match(/^SELECT\s+([\s\S]+?)\s+INTO\s+([#.\[\]\w"]+)\s+FROM\s+([\s\S]+)$/i);
    if (intoM) {
      const target = cleanIdent(intoM[2]);
      notes.push({ level: 'warn', text: t('shim.selectIntoNote', { table: target }) });
      sql = `CREATE TABLE "${target}" AS SELECT ${intoM[1]} FROM ${intoM[3]}`;
      return { kind: 'sqlite', sql, original, notes, post: { ctas: target } };
    }

    /* CAST AS DECIMAL(p,s) → ROUND (تا رفتار گردکردن SQL Server حفظ شود) */
    sql = sql.replace(/CAST\s*\(\s*([\s\S]+?)\s+AS\s+(DECIMAL|NUMERIC)\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*\)/gi,
      (m0, e, _t, p, s) => `ROUND(${e}, ${s})`);
    sql = sql.replace(/CAST\s*\(\s*([\s\S]+?)\s+AS\s+(DECIMAL|NUMERIC|MONEY)\s*\)/gi, (m0, e) => `CAST(${e} AS REAL)`);

    /* CONVERT → CAST (استایل‌ها با بنر اعلام می‌شوند) */
    sql = this.rewriteConvert(sql, notes);

    /* AVG روی ستون int در T-SQL خروجی int می‌دهد؛ شبیه‌سازی: CAST(AVG(...) AS INTEGER) */
    sql = this.rewriteAvgInt(sql, ctx, notes);

    /* درج IDENTITY */
    sql = this.handleInsertIdentity(sql, ctx, notes, post);

    return { kind: 'sqlite', sql, original, notes, post: Object.keys(post).length ? post : null };
  }

  /* ستون‌های ORDER BY سطح بالا (برای WITH TIES) */
  parseOrderCols(sql) {
    const parts = splitStrings(sql);
    let s = ''; for (const p of parts) { for (const _c of p.text) s += p.str ? '1' : '0'; }
    let found = -1, depth = 0, i = 0;
    while (i < sql.length - 8) {
      if (s[i] === '0' && /^ORDER\s+BY/i.test(sql.slice(i))) { found = i; break; }
      if (s[i] === '0' && sql[i] === '(') depth++;
      if (s[i] === '0' && sql[i] === ')') depth--;
      i++;
    }
    if (found === -1) return [];
    const clause = sql.slice(found).replace(/^ORDER\s+BY\s+/i, '').replace(/\s+LIMIT\s+\d+\s*$/i, '');
    const cols = [];
    for (const it of topSplit(clause, ',')) {
      const im = it.match(/^("?[\w$#]+"?(?:\s*\.\s*"?[\w$#]+"?)?)/);
      if (im) cols.push(im[1].split('.').pop().replace(/"/g, ''));
    }
    return cols;
  }

  /* TOP بیرونی */
  extractTop(sql) {
    const m = sql.match(/^SELECT\s+(DISTINCT\s+|ALL\s+)?TOP\s*(\(\s*(\d+)\s*\)|(\d+))(\s+PERCENT)?(\s+WITH\s+TIES)?/i);
    if (!m) return null;
    const n = parseInt(m[3] || m[4], 10);
    const percent = !!m[5];
    const ties = !!m[6];
    const rest = sql.slice(m[0].length);
    return { sql: `SELECT ${m[1] || ''}${rest}`, n, percent, ties };
  }

  /* SELECT TOP داخل زیرکوئری‌ها → SELECT * FROM (...) LIMIT n */
  wrapNestedTop(sql, notes) {
    let guard = 0;
    for (;;) {
      if (guard++ > 20) break;
      const re = /\(\s*SELECT\s+(DISTINCT\s+|ALL\s+)?TOP\s*(\(\s*(\d+)\s*\)|(\d+))(\s+PERCENT)?(\s+WITH\s+TIES)?/gi;
      const m = re.exec(sql);
      if (!m) break;
      if (m[5] || m[6]) notes.push({ level: 'warn', text: t('shim.nestedTopSim') });
      const n = parseInt(m[3] || m[4], 10);
      const openIdx = m.index;
      const closeIdx = findMatchingParen(sql, openIdx);
      if (closeIdx === -1) { notes.push({ level: 'warn', text: t('shim.nestedTopFail') }); break; }
      const inner = sql.slice(m[0].length, closeIdx);
      const wrapped = `(SELECT * FROM (SELECT ${m[1] || ''}${inner}) LIMIT ${n})`;
      sql = sql.slice(0, openIdx) + wrapped + sql.slice(closeIdx + 1);
    }
    return sql;
  }

  /* LIKE [charlist] → TSQLLIKE(col, 'pattern') */
  rewriteLikeCharlist(sql, notes) {
    const re = /([A-Za-z_][\w"]*(?:\s*\.\s*[A-Za-z_][\w"]*)?)\s+(NOT\s+LIKE|LIKE)\s+('(?:[^']|'')*')/gi;
    let changed = false;
    const out = sql.replace(re, (m0, col, op, pat) => {
      const inner = pat.slice(1, -1).replace(/''/g, "'");
      if (!/[\[\]]/.test(inner)) return m0;
      changed = true;
      return `${op.toUpperCase().startsWith('NOT') ? 'NOT ' : ''}TSQLLIKE(${col.trim()}, ${pat})`;
    });
    if (changed) {
      notes.push({ level: 'info', text: t('shim.likeCharlist') });
    }
    return out;
  }

  /* CONVERT(t, e[, style]) → CAST(e AS t) */
  rewriteConvert(sql, notes) {
    let guard = 0;
    for (;;) {
      if (guard++ > 30) break;
      const re = /CONVERT\s*\(/gi;
      const m = re.exec(sql);
      if (!m) break;
      const open = m.index + m[0].length - 1;
      const close = findMatchingParen(sql, open);
      if (close === -1) break;
      const args = topSplit(sql.slice(open + 1, close), ',');
      if (args.length >= 2) {
        const typeStr = args[0].trim();
        const expr = args.slice(1, args.length === 3 ? 2 : 2).join(',').trim();
        const style = args.length === 3 ? args[2].trim() : null;
        notes.push({ level: 'warn', text: style
          ? t('shim.convertStyle', { style, type: typeStr })
          : t('shim.convertSimple', { type: typeStr }) });
        const replacement = `CAST(${expr} AS ${typeStr})`;
        sql = sql.slice(0, m.index) + replacement + sql.slice(close + 1);
      } else {
        notes.push({ level: 'warn', text: t('shim.convertUnexpected') });
        break;
      }
    }
    return sql;
  }

  /* AVG(int) → CAST(AVG(x) AS INTEGER) وقتی داخل CAST/ROUND نیست */
  rewriteAvgInt(sql, ctx, notes) {
    const re = /AVG\s*\(\s*([A-Za-z_"][\w".]*?)\s*\)/gi;
    let m;
    let changed = false;
    let out = sql;
    while ((m = re.exec(sql)) !== null) {
      const col = m[1];
      const prefix = sql.slice(Math.max(0, m.index - 24), m.index);
      if (/(CAST|ROUND)\s*\(\s*$/i.test(prefix)) continue;
      let tk = null;
      if (ctx && ctx.registry) {
        const parts = col.replace(/"/g, '').split('.');
        const tname = parts.length > 1 ? parts[0] : null;
        const cname = parts[parts.length - 1];
        const tbl = tname ? ctx.registry.getTable(tname) : this.findTableWithColumn(ctx, cname);
        if (tbl) {
          const c = tbl.columns.find(c => c.name.toLowerCase() === cname.toLowerCase());
          if (c) tk = typeKind(c.type);
        }
      }
      if (tk === 'int') {
        out = out.replace(m[0], `CAST(AVG(${col}) AS INTEGER)`);
        changed = true;
      }
    }
    if (changed) {
      notes.push({ level: 'warn', text: t('shim.avgIntNote') });
    }
    return out;
  }

  findTableWithColumn(ctx, col) {
    for (const t of Object.values(ctx.registry.tables)) {
      if (t.columns.some(c => c.name.toLowerCase() === col.toLowerCase())) return t;
    }
    return null;
  }

  /* ORDER BY: NULL-first/last مطابق SQL Server؛ در ترکیب UNION با wrapper */
  fixOrderByNulls(sql, notes) {
    const kw = sql.trim().split(/[\s(]/)[0].toUpperCase();
    if (!['SELECT', 'CREATE', 'ALTER'].includes(kw)) return sql;
    let found = -1;
    const parts = splitStrings(sql);
    let s = ''; for (const p of parts) { for (const _c of p.text) s += p.str ? '1' : '0'; }
    let i = 0;
    while (i < sql.length - 8) {
      if (s[i] === '0' && /^ORDER\s+BY/i.test(sql.slice(i))) { found = i; i += 8; continue; }
      i++;
    }
    if (found === -1) return sql;
    const head = sql.slice(0, found);
    const clause = sql.slice(found);
    const m = clause.match(/^ORDER\s+BY\s+([\s\S]+)$/i);
    if (!m) return sql;
    let itemsPart = m[1];
    let tail = '';
    const lm = itemsPart.match(/\s+LIMIT\s+(\d+)\s*$/i);
    if (lm) { tail = lm[0]; itemsPart = itemsPart.slice(0, itemsPart.length - lm[0].length); }
    const items = topSplit(itemsPart, ',');
    const fixed = [];
    let changedAny = false;
    for (const it of items) {
      const im = it.match(/^("?[\w$#]+"?(?:\s*\.\s*"?[\w$#]+"?)?)\s*(ASC|DESC)?\s*$/i);
      if (im) {
        changedAny = true;
        const dir = (im[2] || 'ASC').toUpperCase();
        fixed.push(`(${im[1]} IS NULL) ${dir}`);
        fixed.push(`${im[1]} ${dir}`);
      } else fixed.push(it);
    }
    if (!changedAny) return sql;
    /* ترکیب UNION: SQLite اجازهٔ عبارت در ORDER BY compound نمی‌دهد → wrapper */
    if (this.hasTopLevelUnion(head)) {
      notes.push({ level: 'info', text: t('shim.unionRewrapped') });
      return `SELECT * FROM (${head}) ORDER BY ${fixed.join(', ')}${tail}`;
    }
    notes.push({ level: 'info', text: t('shim.nullOrderFixed') });
    return `${head}ORDER BY ${fixed.join(', ')}${tail}`;
  }

  hasTopLevelUnion(text) {
    const parts = splitStrings(text);
    let depth = 0;
    for (const p of parts) {
      if (p.str) continue;
      let i = 0;
      const t = p.text;
      while (i < t.length) {
        if (t[i] === '(') depth++;
        else if (t[i] === ')') depth--;
        else if (depth === 0 && /^UNION\b/i.test(t.slice(i))) {
          const before = i > 0 && /[A-Za-z0-9_]/.test(t[i - 1]);
          const after = /[A-Za-z0-9_]/.test(t[i + 5] || '');
          if (!before && !after) return true;
        }
        i++;
      }
    }
    return false;
  }

  /* ---------- CREATE TABLE ---------- */
  translateCreateTable(canon, original, notes, ctx) {
    const parsed = parseCreateTable(canon);
    if (!parsed) throw new TsqlError('SYNTAX', t('shim.createTableParseFail'));
    const lines = [];
    let identityCol = null;
    for (const c of parsed.columns) {
      const st = c.identity ? 'INTEGER' : mapType(c.type);
      let line = `"${c.name}" ${st}`;
      if (c.identity) {
        line += ' PRIMARY KEY';
        identityCol = c;
      } else {
        if (c.pk) line += ' PRIMARY KEY';
        if (c.notNull && !c.pk) line += ' NOT NULL';
        if (c.unique) line += ' UNIQUE';
      }
      if (c.references && !c.identity) line += ` REFERENCES "${c.references.table}"(${c.references.col === 'rowid' ? '"' + parsed.columns[0].name + '"' : '"' + c.references.col + '"'})`;
      lines.push(line);
    }
    // constraintهای سطح جدول
    const open = canon.indexOf('(');
    const close = canon.lastIndexOf(')');
    const defs = topSplit(canon.slice(open + 1, close > open ? close : undefined), ',');
    for (const d0 of defs) {
      const d = d0.trim();
      if (/^(PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK)\b/i.test(d)) {
        if (/^CHECK/i.test(d) || /^CHECK\s*\(/i.test(d)) { lines.push(d.replace(/\[/g, '"').replace(/\]/g, '"')); continue; }
        if (/^PRIMARY\s+KEY/i.test(d) && identityCol && new RegExp(identityCol.name, 'i').test(d)) continue; // هویت PK خودش را دارد
        lines.push(d.replace(/\[/g, '"').replace(/\]/g, '"'));
      }
    }
    if (identityCol) {
      ctx.identityState.set(parsed.table.toLowerCase(), { seed: identityCol.identity.seed, step: identityCol.identity.step, last: null });
      notes.push({ level: 'info', text: t('shim.identityColumnCreated', { col: identityCol.name, seed: identityCol.identity.seed, step: identityCol.identity.step }) });
    }
    const sql = `CREATE TABLE "${parsed.table}" (\n  ${lines.join(',\n  ')}\n)`;
    return { kind: 'sqlite', sql, original, notes, post: { addTable: parsed } };
  }

  /* ---------- ALTER TABLE ---------- */
  translateAlterTable(canon, original, notes, ctx) {
    const m = canon.match(/^ALTER\s+TABLE\s+([#.\[\]\w"]+)\s+([\s\S]+)$/i);
    if (!m) throw new TsqlError('SYNTAX', t('shim.alterTableSyntax'));
    const table = cleanIdent(m[1]);
    const rest = m[2].trim();
    const tbl = ctx.registry.getTable(table);
    if (!tbl) throw new TsqlError('NO_TABLE', t('shim.noTable', { table }));

    // ADD COLUMN
    let am = rest.match(/^ADD\s+(?:COLUMN\s+)?([#.\[\]\w"]+)\s+([\s\S]+)$/i);
    if (am && !/^ADD\s+CONSTRAINT/i.test(rest)) {
      const col = cleanIdent(am[1]);
      const type = am[2];
      const st = mapType(type.split(/\s+/)[0] + (type.match(/\(\s*\d+\s*(?:,\s*\d+\s*)?\)/) ? type.match(/\(\s*\d+\s*(?:,\s*\d+\s*)?\)/)[0] : ''));
      const notNull = /NOT\s+NULL/i.test(type);
      const dflt = type.match(/DEFAULT\s+('(?:[^']|'')*'|[\w.]+)/i);
      if (notNull && !dflt) throw new TsqlError('ALTER_NOTNULL', t('shim.addNotNullNeedsDefault'));
      tbl.columns.push({ name: col, type: type.replace(/\s+/g, ' ').trim(), notNull, pk: false, unique: false, identity: null, references: null });
      let clause = `ALTER TABLE "${table}" ADD COLUMN "${col}" ${st}${dflt ? ' DEFAULT ' + dflt[1] : ''}`;
      return { kind: 'sqlite', sql: clause, original, notes, post: null };
    }

    // DROP COLUMN
    am = rest.match(/^DROP\s+COLUMN\s+([#.\[\]\w"]+)$/i);
    if (am) {
      const col = cleanIdent(am[1]);
      tbl.columns = tbl.columns.filter(c => c.name.toLowerCase() !== col.toLowerCase());
      return { kind: 'sqlite', sql: `ALTER TABLE "${table}" DROP COLUMN "${col}"`, original, notes, post: null };
    }

    // ALTER COLUMN
    am = rest.match(/^ALTER\s+COLUMN\s+([#.\[\]\w"]+)\s+([A-Za-z_][\w]*(\s*\(\s*\d+\s*(?:,\s*\d+\s*)?\))?)(\s+(NULL|NOT\s+NULL))?([\s\S]*)$/i);
    if (am) {
      const col = cleanIdent(am[1]);
      const newType = am[2] + '';
      const nn = am[5] ? am[5].toUpperCase() === 'NOT NULL' : null;
      notes.push({ level: 'warn', text: t('shim.alterColumnSim') });
      const rebuilt = tbl.columns.map(c => c.name.toLowerCase() === col.toLowerCase() ? { ...c, type: newType, notNull: nn === null ? c.notNull : nn } : c);
      const script = this.buildRebuildScript(table, rebuilt);
      tbl.columns = rebuilt;
      return { kind: 'sqlite', sql: script, original, notes, post: null };
    }

    // DROP CONSTRAINT (ساده: بازسازی بدون آن)
    if (/^DROP\s+CONSTRAINT/i.test(rest)) {
      notes.push({ level: 'warn', text: t('shim.dropConstraintSim') });
      const script = this.buildRebuildScript(table, tbl.columns);
      return { kind: 'sqlite', sql: script, original, notes, post: null };
    }

    // ADD CONSTRAINT ... FOREIGN KEY / UNIQUE / PK
    if (/^ADD\s+CONSTRAINT/i.test(rest) || /^ADD\s+(UNIQUE|PRIMARY\s+KEY|FOREIGN\s+KEY)/i.test(rest)) {
      notes.push({ level: 'warn', text: t('shim.addConstraintSim') });
      const fk = rest.match(/FOREIGN\s+KEY\s*\(\s*([.\[\]\w"]+)\s*\)\s*REFERENCES\s+([.\[\]\w"]+)\s*\(\s*([.\[\]\w"]+)\s*\)/i);
      if (fk) {
        for (const c of tbl.columns) {
          if (c.name.toLowerCase() === cleanIdent(fk[1]).toLowerCase()) c.references = { table: cleanIdent(fk[2]), col: cleanIdent(fk[3]) };
        }
      }
      const script = this.buildRebuildScript(table, tbl.columns);
      return { kind: 'sqlite', sql: script, original, notes, post: null };
    }

    throw new TsqlError('SYNTAX', t('shim.alterUnsupported'));
  }

  buildRebuildScript(table, cols) {
    const tmp = `__rebuild_${table}`;
    const defs = cols.map(c => {
      const st = c.identity ? 'INTEGER' : mapType(c.type);
      let line = `"${c.name}" ${st}`;
      if (c.identity) line += ' PRIMARY KEY';
      else {
        if (c.pk) line += ' PRIMARY KEY';
        if (c.notNull && !c.pk) line += ' NOT NULL';
        if (c.unique) line += ' UNIQUE';
      }
      if (c.references) line += ` REFERENCES "${c.references.table}"("${c.references.col}")`;
      return line;
    }).join(',\n  ');
    const colList = cols.map(c => `"${c.name}"`).join(', ');
    return [
      `CREATE TABLE "${tmp}" (\n  ${defs}\n)`,
      `INSERT INTO "${tmp}" (${colList}) SELECT ${colList} FROM "${table}"`,
      `DROP TABLE "${table}"`,
      `ALTER TABLE "${tmp}" RENAME TO "${table}"`,
    ].join('; ');
  }

  /* ---------- VIEW ---------- */
  translateView(canon, original, notes, ctx, isAlter) {
    const m = canon.match(/^(?:CREATE|ALTER)\s+VIEW\s+([#.\[\]\w"]+)\s+(?:\([^)]*\)\s+)?AS\s+([\s\S]+)$/i);
    if (!m) throw new TsqlError('SYNTAX', t('shim.viewSyntax'));
    const name = cleanIdent(m[1]);
    let body = m[2].trim();
    if (/CREATE\s+OR\s+REPLACE/i.test(canon)) {
      // در validator رد می‌شود اما برای اطمینان:
      return this.translateView(canon.replace(/CREATE\s+OR\s+REPLACE/i, 'ALTER'), original, notes, ctx, true);
    }
    if (/ORDER\s+BY/i.test(body) && !/TOP\s/i.test(body)) {
      throw new TsqlError('VIEW_ORDER_BY',
        t('shim.viewOrderBy'),
        t('shim.viewOrderByHint'));
    }
    if (/^\s*(WITH|OPTION)/i.test(body)) throw new TsqlError('SYNTAX', t('shim.viewCheckOption'));
    // TOP داخل بدنهٔ VIEW: برای حفظ مرتب‌سازی در SQLite، به LIMIT تبدیل می‌شود
    const tm = body.match(/^(\s*SELECT\s+(?:DISTINCT\s+|ALL\s+)?TOP\s*(\(\s*(\d+)\s*\)|(\d+)))(\s+PERCENT)?(\s+WITH\s+TIES)?([\s\S]*)$/i);
    if (tm) {
      const n = parseInt(tm[3] || tm[4], 10);
      body = `SELECT ${tm[7]}`;
      body += tm[5] ? ' LIMIT -1' : ` LIMIT ${n}`;
      notes.push({ level: 'info', text: tm[5]
        ? t('shim.viewTopPercent')
        : t('shim.viewTopN', { n }) });
    }
    // بازنویسی بدنه با همان پایپ‌لاین (LIKE، ORDER BY NULL و…)
    const tb = this.translateSql(body, original, notes, ctx);
    body = tb.sql;
    const stmts = [];
    if (isAlter) {
      notes.push({ level: 'warn', text: t('shim.alterViewSim') });
      stmts.push(`DROP VIEW IF EXISTS "${name}"`);
    }
    stmts.push(`CREATE VIEW "${name}" AS ${body}`);
    if (!ctx.registry.views.includes(name)) ctx.registry.views.push(name);
    return { kind: 'sqlite', sql: stmts.join('; '), original, notes, post: null };
  }

  /* ---------- PROCEDURE ---------- */
  translateCreateProc(canon, original, notes) {
    const m = canon.match(/^CREATE\s+(?:PROCEDURE|PROC)\s+([#.\[\]\w";]+)\s*(.*?)\s+AS\s+([\s\S]+)$/i);
    if (!m) throw new TsqlError('SYNTAX', t('shim.procSyntax'));
    const name = cleanIdent(m[1]);
    const paramStr = m[2].trim();
    const params = [];
    if (paramStr) {
      for (const p of topSplit(paramStr.replace(/[()]/g, ''), ',')) {
        const pm = p.trim().match(/^(@[\w$#@]+)\s+([A-Za-z_][\w]*(\s*\(\s*\d+\s*(?:,\s*\d+\s*)?\))?)(\s*=\s*([\s\S]+))?/);
        if (pm) params.push({ name: pm[1], type: pm[2], def: pm[5] !== undefined ? pm[5].trim() : null });
        else if (p.trim()) throw new TsqlError('SYNTAX', t('shim.procParamParse', { param: p }));
      }
    }
    const body = m[3].trim();
    notes.push({ level: 'info', text: t('shim.procSaved', { name, count: params.length }) });
    return { kind: 'proc-def', meta: { name, params, body }, original, notes };
  }

  translateExec(canon, original, notes) {
    const m = canon.match(/^(?:EXEC|EXECUTE)\s+([#.\[\]\w"@]+)\s*([\s\S]*)$/i);
    if (!m) throw new TsqlError('SYNTAX', t('shim.execSyntax'));
    const name = cleanIdent(m[1]);
    const argStr = m[2].trim();
    const args = [];
    if (argStr) {
      for (const a of topSplit(argStr.replace(/[()]/g, ''), ',')) {
        const am = a.trim().match(/^(@[\w$#@]+)\s*=\s*([\s\S]+)$/);
        args.push(am ? { name: am[1], value: am[2].trim() } : { name: null, value: a.trim() });
      }
    }
    notes.push({ level: 'info', text: t('shim.execNote', { name }) });
    return { kind: 'exec', meta: { name, args }, original, notes };
  }

  /* ---------- INSERT و IDENTITY ---------- */
  handleInsertIdentity(sql, ctx, notes, post) {
    const m = sql.match(/^INSERT\s+INTO\s+([#.\[\]\w"]+)\s*/i);
    if (!m || !ctx) return sql;
    const table = cleanIdent(m[1]);
    const tbl = ctx.registry.getTable(table);
    if (!tbl) return sql;
    const identCol = tbl.columns.find(c => c.identity);
    if (!identCol) return sql;
    const state = ctx.identityState.get(table.toLowerCase());
    if (!state) return sql;

    const rest = sql.slice(m[0].length).trim();
    const colM = rest.match(/^\(([^)]*)\)\s*([\s\S]+)$/);
    if (colM) {
      const cols = topSplit(colM[1], ',').map(c => cleanIdent(c.trim()));
      const hasIdent = cols.some(c => c.toLowerCase() === identCol.name.toLowerCase());
      if (hasIdent) {
        if (!ctx.identityInsert.has(table.toLowerCase())) {
          throw new TsqlError('IDENTITY_INSERT_OFF',
            t('shim.identityInsertDenied', { col: identCol.name }),
            t('shim.identityInsertHint', { table }));
        }
        const rows = this.parseValuesRows(colM[2]);
        if (rows && rows.length) {
          const idx = cols.findIndex(c => c.toLowerCase() === identCol.name.toLowerCase());
          const v = rows[0][idx];
          const num = parseFloat(v);
          if (!isNaN(num)) {
            state.last = Math.max(state.last || -Infinity, num);
            ctx.lastIdentity = state.last;
          }
        }
        return sql;
      }
      // درج خودکار: مقدار را به هر سطر تزریق کن
      return this.injectIdentityValues(sql, rest, cols, colM, identCol, state, ctx, table, notes, post);
    }

    // بدون فهرست ستون
    const src = rest;
    if (/^VALUES/i.test(src)) {
      const vm = src.match(/^VALUES\s+([\s\S]+)$/i);
      const rows = this.parseValuesRows(vm[1]);
      const total = tbl.columns.length;
      if (rows && rows.length && rows[0].length === total) {
        if (!ctx.identityInsert.has(table.toLowerCase())) {
          throw new TsqlError('IDENTITY_INSERT_OFF',
            t('shim.identityInsertCountWarn', { table }),
            t('shim.identityInsertColListHint'));
        }
        return sql;
      }
      if (rows && rows.length && rows[0].length === total - 1) {
        const cols = tbl.columns.map(c => c.name).filter(c => c.toLowerCase() !== identCol.name.toLowerCase());
        return this.injectIdentityValues(sql, rest, cols, { 1: cols.join(', '), 2: vm[1] }, identCol, state, ctx, table, notes, post);
      }
      throw new TsqlError('SYNTAX', t('shim.insertColCountMismatch'));
    }
    // INSERT ... SELECT
    if (/^SELECT/i.test(src)) {
      if (state.seed === 1 && state.step === 1) {
        post.autoIdentity = { table, col: identCol.name };
        return sql;
      }
      notes.push({ level: 'warn', text: t('shim.identitySelectApprox', { seed: state.seed, step: state.step }) });
      post.fixIdentitySelect = { table, col: identCol.name, seed: state.seed, step: state.step };
      return sql;
    }
    return sql;
  }

  parseValuesRows(valuesSql) {
    const trimmed = valuesSql.trim().replace(/^VALUES\s+/i, '');
    const rowChunks = topSplit(trimmed, ',');
    const rows = [];
    for (const rc of rowChunks) {
      const t = rc.trim();
      if (!/^\(/.test(t)) return null;
      rows.push(topSplit(t.slice(1, -1), ','));
    }
    return rows.length ? rows : null;
  }

  injectIdentityValues(sql, rest, cols, colM, identCol, state, ctx, table, notes, post) {
    const valuesPart = (typeof colM === 'object' && colM[2]) ? colM[2] : rest.replace(/^VALUES\s+/i, '');
    const rows = this.parseValuesRows(valuesPart);
    if (!rows) return sql;
    const nextList = [...cols, identCol.name];
    const newRows = rows.map(r => {
      const next = (state.last === null || state.last === undefined) ? state.seed : state.last + state.step;
      state.last = next;
      ctx.lastIdentity = next;
      return [...r, String(next)];
    });
    const valuesText = newRows.map(r => `(${r.join(', ')})`).join(', ');
    notes.push({ level: 'info', text: t('shim.identityAutoValue', { col: identCol.name, value: state.last, seed: state.seed, step: state.step }) });
    post.identity = { table, col: identCol.name, last: state.last };
    return `INSERT INTO "${table}" (${nextList.map(c => `"${c}"`).join(', ')}) VALUES ${valuesText}`;
  }

  /* ---------- اجرای رویه ---------- */
  prepareProcExecution(proc, args, ctx) {
    const savedVars = new Map(ctx.vars);
    ctx.vars = new Map();
    args.forEach((a, i) => {
      if (a.name) {
        const p = proc.params.find(p => p.name.toLowerCase() === a.name.toLowerCase());
        if (!p) throw new TsqlError('PROC_PARAM', t('shim.procNoParam', { name: proc.name, param: a.name }));
        ctx.vars.set(p.name.toLowerCase(), a.value);
      } else {
        const p = proc.params[i];
        if (!p) throw new TsqlError('PROC_PARAM', t('shim.procTooManyArgs', { name: proc.name, count: proc.params.length, value: a.value }));
        ctx.vars.set(p.name.toLowerCase(), a.value);
      }
    });
    for (const p of proc.params) {
      if (!ctx.vars.has(p.name.toLowerCase()) && p.def !== null) ctx.vars.set(p.name.toLowerCase(), p.def);
    }
    for (const p of proc.params) {
      if (!ctx.vars.has(p.name.toLowerCase())) {
        throw new TsqlError('PROC_PARAM', t('shim.paramNoValue', { name: p.name }));
      }
    }
    // BEGIN/END بیرونی بدنه را برای اجرای statementبهstatement بردار
    let body = proc.body.trim();
    const bm = body.match(/^BEGIN\s+([\s\S]+)\s+END\s*$/i);
    if (bm) body = bm[1].trim();
    return { body, restore: () => { ctx.vars = savedVars; } };
  }

  /** جایگزینی متغیرهای @x با مقدار لیترال */
  substituteVars(sql, ctx) {
    if (!ctx.vars || ctx.vars.size === 0) return sql;
    return replaceOutsideStrings(sql, /@([\w$#@]+)/g, (m0, name) => {
      const key = '@' + name.toLowerCase();
      if (!ctx.vars.has(key)) return m0;
      const v = ctx.vars.get(key);
      return String(v);
    });
  }
}
