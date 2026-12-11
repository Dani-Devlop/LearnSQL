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

  // autocomplete با اسکیمای دیتابیس جاری
  cm.on('inputRead', (cmInstance, change) => {
    if (change.text && /^[A-Za-z_.\[\]]$/.test(change.text[0])) {
      cmInstance.showHint({ completeSingle: false, hint: hintFn });
    }
  });

  function hintFn(editor) {
    const tables = (schemaProvider && schemaProvider()) || {};
    const keywords = ['SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'LIKE', 'IS NULL', 'IS NOT NULL', 'BETWEEN', 'IN', 'TOP', 'PERCENT', 'WITH TIES', 'ORDER BY', 'ASC', 'DESC', 'GROUP BY', 'HAVING', 'AS', 'DISTINCT', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN', 'ON', 'UNION', 'UNION ALL', 'CASE WHEN', 'THEN', 'ELSE', 'END', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE', 'CREATE VIEW', 'ALTER TABLE', 'DROP TABLE', 'PRIMARY KEY', 'FOREIGN KEY', 'REFERENCES', 'NOT NULL', 'IDENTITY', 'USE', 'GO', 'SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'GETDATE', 'ISNULL', 'COALESCE', 'LEN', 'UPPER', 'LOWER', 'SUBSTRING', 'CAST', 'CONVERT', 'DATEADD', 'DATEDIFF', 'DATEPART', 'DECLARE', 'EXEC', 'SCOPE_IDENTITY', 'VIEW', 'PROCEDURE'];
    const cur = editor.getCursor();
    const token = editor.getTokenAt(cur);
    const start = token.start;
    const end = cur.ch;
    const line = editor.getLine(cur.line);
    let word = line.slice(start, end).trim();
    let from = { line: cur.line, ch: start };
    if (!word) {
      // کلمهٔ قبل از نقطه: جدول
      const before = line.slice(0, end);
      const dotMatch = before.match(/([A-Za-z_][\w]*)\.\s*$/);
      if (dotMatch) {
        const t = Object.keys(tables).find(k => k.toLowerCase() === dotMatch[1].toLowerCase());
        const list = t ? tables[t].map(c => ({ text: c, displayText: c })) : [];
        return { list, from: { line: cur.line, ch: end }, to: cur };
      }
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
