/* tokenizer.js — ابزارهای پارس SQL: حذف کامنت، تقسیم batch/statement، شمارش، نرمال‌سازی
   توجه: این ماژول نباید وابستگی به DOM داشته باشد (در Node هم اجرا می‌شود). */

/* حذف کامنت‌های خطی و بلوکی با حفظ رشته‌ها */
export function stripComments(sql) {
  let out = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`' || (ch === 'N' && sql[i + 1] === "'")) {
      const q = (ch === 'N') ? "'" : ch;
      const start = ch === 'N' ? 'N' + q : q;
      out += start;
      if (ch === 'N') i++;
      i++;
      while (i < n) {
        if (sql[i] === q && sql[i + 1] === q) { out += q + q; i += 2; continue; }
        if (sql[i] === q) { out += q; i++; break; }
        out += sql[i]; i++;
      }
      continue;
    }
    if (ch === '-' && sql[i + 1] === '-') {
      while (i < n && sql[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }
    out += ch; i++;
  }
  return out;
}

/** تقسیم روی GO (مستقل در خط خودش) */
export function splitBatches(sql) {
  const lines = sql.split(/\r?\n/);
  const batches = [];
  let cur = [];
  for (const line of lines) {
    if (/^\s*GO\s*;?\s*$/i.test(line)) {
      batches.push(cur.join('\n'));
      cur = [];
    } else cur.push(line);
  }
  batches.push(cur.join('\n'));
  return batches.filter(b => b.trim().length > 0);
}

const WORD = /[A-Za-z_@#\][\w$.\[\]"'`]/;

/** تقسیم batch به statementها روی «;» در عمق صفر (BEGIN/CASE آگاه، رشته و براکت آگاه) */
export function splitStatements(batch) {
  const stmts = [];
  let cur = '';
  let depth = 0;
  let i = 0;
  const n = batch.length;
  const isWordAt = (idx, word) => {
    if (idx > 0 && WORD.test(batch[idx - 1])) return false;
    const end = idx + word.length;
    if (end > n) return false;
    if (!batch.startsWith(word, idx)) return false;
    const after = batch[end];
    if (after && /[A-Za-z0-9_$]/.test(after)) return false;
    return true;
  };
  while (i < n) {
    const ch = batch[i];
    // رشته‌ها
    if (ch === "'" || ch === '"' || ch === '`' || (ch === 'N' && batch[i + 1] === "'")) {
      const q = (ch === 'N') ? "'" : ch;
      if (ch === 'N') { cur += 'N'; i++; }
      cur += q; i++;
      while (i < n) {
        if (batch[i] === q && batch[i + 1] === q) { cur += q + q; i += 2; continue; }
        cur += batch[i];
        if (batch[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    // براکت شناسه
    if (ch === '[') {
      while (i < n) { cur += batch[i]; if (batch[i] === ']') { i++; break; } i++; }
      continue;
    }
    // کلمات کلیدی BEGIN/CASE/END برای عمق
    if (/[A-Za-z_]/.test(ch)) {
      if (isWordAt(i, 'BEGIN') || isWordAt(i, 'case')) { depth++; cur += isWordAt(i, 'BEGIN') ? 'BEGIN' : 'case'; i += isWordAt(i, 'BEGIN') ? 5 : 4; continue; }
      if (isWordAt(i, 'END')) { depth = Math.max(0, depth - 1); cur += 'END'; i += 3; continue; }
      // کلمه کامل را کپی کن
      let j = i;
      while (j < n && /[A-Za-z0-9_$#@]/.test(batch[j])) j++;
      cur += batch.slice(i, j);
      i = j;
      continue;
    }
    if (ch === ';' && depth === 0) {
      stmts.push(cur);
      cur = '';
      i++;
      continue;
    }
    cur += ch; i++;
  }
  if (cur.trim()) stmts.push(cur);
  return stmts.map(s => s.trim()).filter(s => s.length > 0);
}

/** تعداد statementها در کل اسکریپت (برای maxStatements) */
export function countStatements(sql) {
  const batches = splitBatches(stripComments(sql));
  let c = 0;
  for (const b of batches) c += splitStatements(b).length;
  return c;
}

/** نرمال‌سازی برای جست‌وجوی mustInclude/mustNotInclude */
export function normalizeSql(sql) {
  const noComments = stripComments(sql);
  return noComments
    .replace(/\s+/g, ' ')
    .replace(/\s*([(),=<>+\-*/])\s*/g, '$1')
    .toLowerCase()
    .trim();
}

/** جست‌وجوی نرمال‌شده: الگو هم مثل SQL نرمال می‌شود */
export function includesNormalized(normSql, pattern) {
  return normSql.includes(normalizeSql(pattern));
}

/** تقسیم روی جداکننده در عمق صفر (کاما و ...) */
export function topSplit(str, sep = ',') {
  const parts = [];
  let cur = '';
  let depth = 0;
  let i = 0;
  const n = str.length;
  while (i < n) {
    const ch = str[i];
    if (ch === "'" || ch === '"' || (ch === 'N' && str[i + 1] === "'")) {
      const q = (ch === 'N') ? "'" : ch;
      if (ch === 'N') { cur += 'N'; i++; }
      cur += q; i++;
      while (i < n) {
        if (str[i] === q && str[i + 1] === q) { cur += q + q; i += 2; continue; }
        cur += str[i];
        if (str[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (ch === '(' || ch === '[') { depth++; cur += ch; i++; continue; }
    if (ch === ')' || ch === ']') { depth--; cur += ch; i++; continue; }
    if (ch === sep && depth === 0) { parts.push(cur); cur = ''; i++; continue; }
    cur += ch; i++;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map(p => p.trim());
}

/** استخراج اولین کلمه کلیدی statement */
export function firstKeyword(stmt) {
  const m = stripComments(stmt).trim().match(/^([A-Za-z_]+)/);
  return m ? m[1].toUpperCase() : '';
}

/** تقسیم به قطعه‌های رشته/کد (برای ویرایش امن خارج از رشته‌ها) */
export function splitStrings(text) {
  const parts = [];
  let i = 0;
  const n = text.length;
  let cur = '';
  let curStr = false;
  const flush = () => { if (cur) { parts.push({ str: curStr, text: cur }); cur = ''; } };
  while (i < n) {
    if (!curStr && text[i] === 'N' && text[i + 1] === "'") { flush(); curStr = true; cur = "N'"; i += 2; continue; }
    if (!curStr && text[i] === "'") { flush(); curStr = true; cur = "'"; i++; continue; }
    if (curStr) {
      if (text[i] === "'" && text[i + 1] === "'") { cur += "''"; i += 2; continue; }
      cur += text[i];
      if (text[i] === "'") { flush(); curStr = false; }
      i++;
      continue;
    }
    cur += text[i]; i++;
  }
  flush();
  return parts;
}

/** regex-replace فقط روی بخش‌های غیر رشته‌ای */
export function replaceOutsideStrings(text, regex, replacer) {
  return splitStrings(text).map(p => p.str ? p : { str: false, text: p.text.replace(regex, replacer) }).map(p => p.text).join('');
}
