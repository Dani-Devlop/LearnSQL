/* editor.js — ادیتور CodeMirror 5 (بدون bundler) با syntax highlight، شمارهٔ خط، autocomplete اسکیما و کلیدهای میان‌بر. اگر CodeMirror لود نشد → fallback به textarea با همان API. */

import { t } from '../core/i18n.js';

export function createEditor(container, { value = '', onRun, onSubmit, schemaProvider, placeholder } = {}) {
  const hasCM = typeof window !== 'undefined' && window.CodeMirror;
  if (!hasCM) return createFallback(container, { value, onRun, onSubmit, placeholder });

  const cm = window.CodeMirror(container, {
    value,
    mode: 'text/x-sql',
    theme: 'sqlfa',
    lineNumbers: true,
    lineWrapping: false,
    styleActiveLine: true,
    matchBrackets: true,
    direction: 'ltr',
    indentUnit: 2,
    smartIndent: true,
    placeholder: placeholder || '',
    extraKeys: {
      'Ctrl-Enter': () => onRun && onRun(),
      'Cmd-Enter': () => onRun && onRun(),
      'Shift-Ctrl-Enter': () => onSubmit && onSubmit(),
      'Shift-Cmd-Enter': () => onSubmit && onSubmit(),
      'Ctrl-Space': 'autocomplete',
    },
  });
  cm.setSize('100%', '100%');

  // autocomplete — همان تریگر اثبات‌شدهٔ نسخهٔ اصلی: هر حرفِ تایپ‌شده، فوری پاپ‌آپ (دسکتاپ و موبایلِ تایپ مستقیم)
  cm.on('inputRead', (cmInstance, change) => {
    if (change.text && change.text.length === 1 && /^[A-Za-z_.\[\]]$/.test(change.text[0])) {
      cmInstance.showHint({ completeSingle: false, hint: hintFn });
    }
  });

  // کیبورد مجازی با autocorrect/فارسی: کلمه با composition یک‌جا ثبت می‌شود و inputRead تک‌حرفی نمی‌گیرد؛
  // بعد از ثبتِ کلمه — و بعد از اینکه CM متن را به سند اعمال کرد — پاپ‌آپ باز شود.
  // چک داخل setTimeout انجام می‌شود تا با اعمال async متن رِیس نکند؛ تایمر مشترک هم ندارد که مسیر اصلی را خراب کند.
  cm.getInputField().addEventListener('compositionend', () => {
    setTimeout(() => {
      if (cm.state.completionActive) return; // پاپ‌آپ باز است؛ show-hint خودش با تغییر سند آپدیت می‌کند
      const cur = cm.getCursor();
      const line = cm.getLine(cur.line) || '';
      if (/^[A-Za-z_.\[\]]$/.test(line.slice(cur.ch - 1, cur.ch))) {
        cm.showHint({ completeSingle: false, hint: hintFn });
      }
    }, 160);
  });

  // نگاشت alias → جدول از متنِ کوئری جاری (FROM Customers c / JOIN Orders o)
  function aliasMap(text, tables) {
    const map = {};
    const re = /\b(?:FROM|JOIN)\s+([A-Za-z_][\w]*)\s*(?:AS\s+)?([A-Za-z_][\w]*)?/gi;
    const stop = /^(ON|WHERE|GROUP|ORDER|LEFT|RIGHT|INNER|OUTER|FULL|CROSS|AS|SET|HAVING|UNION|VALUES)$/i;
    let m;
    while ((m = re.exec(text))) {
      const tbl = Object.keys(tables).find(k => k.toLowerCase() === m[1].toLowerCase());
      if (!tbl) continue;
      map[m[1].toLowerCase()] = tbl;
      if (m[2] && !stop.test(m[2])) map[m[2].toLowerCase()] = tbl;
    }
    return map;
  }

  function hintFn(editor) {
    const tables = (schemaProvider && schemaProvider()) || {};
    const keywords = ['SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'LIKE', 'IS NULL', 'IS NOT NULL', 'BETWEEN', 'IN', 'TOP', 'PERCENT', 'WITH TIES', 'ORDER BY', 'ASC', 'DESC', 'GROUP BY', 'HAVING', 'AS', 'DISTINCT', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN', 'ON', 'UNION', 'UNION ALL', 'CASE WHEN', 'THEN', 'ELSE', 'END', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE', 'CREATE VIEW', 'ALTER TABLE', 'DROP TABLE', 'PRIMARY KEY', 'FOREIGN KEY', 'REFERENCES', 'NOT NULL', 'IDENTITY', 'USE', 'GO', 'SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'GETDATE', 'ISNULL', 'COALESCE', 'LEN', 'UPPER', 'LOWER', 'SUBSTRING', 'CAST', 'CONVERT', 'DATEADD', 'DATEDIFF', 'DATEPART', 'DECLARE', 'EXEC', 'SCOPE_IDENTITY', 'VIEW', 'PROCEDURE'];
    const cur = editor.getCursor();
    const line = editor.getLine(cur.line) || '';
    const end = cur.ch;
    // نقطه: جدول/alias قبل از نقطه → لیست ستون‌ها (مثل Customers. یا c.)
    const before = line.slice(0, end);
    const dotMatch = before.match(/([A-Za-z_][\w]*)\.\s*$/);
    if (dotMatch) {
      const amap = aliasMap(editor.getValue(), tables);
      const tbl = amap[dotMatch[1].toLowerCase()];
      const cols = tbl && tables[tbl] ? tables[tbl] : [];
      return { list: cols.map(c => ({ text: c, displayText: c })), from: { line: cur.line, ch: end }, to: cur };
    }
    const token = editor.getTokenAt(cur);
    const start = token.start;
    let word = line.slice(start, end).trim();
    let from = { line: cur.line, ch: start };
    if (!word) {
      from = { line: cur.line, ch: end };
    } else {
      from = { line: cur.line, ch: start };
    }
    const list = [];
    const w = word.toLowerCase();
    for (const kw of keywords) if (kw.toLowerCase().startsWith(w)) list.push({ text: kw, displayText: kw });
    for (const tn of Object.keys(tables)) {
      if (tn.toLowerCase().startsWith(w)) list.push({ text: tn, displayText: tn + ' ' + t('ed.table') });
      for (const c of tables[tn]) if (c.toLowerCase().startsWith(w)) list.push({ text: c, displayText: c + ' (' + tn + ')' });
    }
    return { list, from, to: cur };
  }

  return {
    getValue: () => cm.getValue(),
    setValue: (v) => cm.setValue(v || ''),
    focus: () => cm.focus(),
    refresh: () => cm.refresh(),
    isFallback: false,
  };
}

function createFallback(container, { value, onRun, onSubmit, placeholder }) {
  const ta = document.createElement('textarea');
  ta.className = 'editor-fallback';
  ta.dir = 'ltr';
  ta.spellcheck = false;
  ta.value = value;
  ta.placeholder = placeholder || '';
  ta.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) onSubmit && onSubmit(); else onRun && onRun();
    }
  });
  container.appendChild(ta);
  return {
    getValue: () => ta.value,
    setValue: (v) => { ta.value = v || ''; },
    focus: () => ta.focus(),
    refresh: () => {},
    isFallback: true,
  };
}
