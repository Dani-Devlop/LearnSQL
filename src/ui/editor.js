/* editor.js — ادیتور CodeMirror 5 (بدون bundler) با syntax highlight، شمارهٔ خط، autocomplete اسکیما و کلیدهای میان‌بر. اگر CodeMirror لود نشد → fallback به textarea با همان API. */

import { t } from '../core/i18n.js';

// تایپ‌های دادهٔ T-SQL — در ساجست بعد از کلمات کلیدی می‌آیند (int، nvarchar، ...)
const SQL_TYPES = ['INT', 'BIGINT', 'SMALLINT', 'TINYINT', 'BIT', 'DECIMAL', 'NUMERIC', 'FLOAT', 'REAL', 'MONEY', 'SMALLMONEY', 'CHAR', 'VARCHAR', 'TEXT', 'NCHAR', 'NVARCHAR', 'NTEXT', 'DATE', 'TIME', 'DATETIME', 'DATETIME2', 'SMALLDATETIME', 'DATETIMEOFFSET', 'UNIQUEIDENTIFIER', 'BINARY', 'VARBINARY', 'IMAGE', 'XML'];

export function createEditor(container, { value = '', onRun, onSubmit, schemaProvider, placeholder } = {}) {
  const hasCM = typeof window !== 'undefined' && window.CodeMirror;
  if (!hasCM) return createFallback(container, { value, onRun, onSubmit, placeholder });

  // دستگاه لمسی واقعی: pointer:coarse (اصلی‌ترین نشانه) یا UA موبایل
  function isTouchLike() {
    return (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
           /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  }

  // گزینه‌های CodeMirror — کلید inputStyle فقط وقتی ست می‌شود که دستگاه لمسی است؛
  // پاس‌دادن صریح undefined باعث خطای inputStyles[undefined] در CM5 می‌شود
  const cmOptions = {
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
  };
  // تشخیص موبایل در CM فقط با UA است و بعضی مرورگرها (مثل Brave با shield) UA را دستکاری می‌کنند؛
  // pointer:coarse مطمئن‌ترین نشانهٔ دستگاه لمسی است — همان حالتی که CM برای موبایل واقعی انتخاب می‌کند
  if (isTouchLike()) cmOptions.inputStyle = 'contenteditable';
  const cm = window.CodeMirror(container, cmOptions);
  cm.setSize('100%', '100%');

  // ---------- autocomplete ----------
  // واقعیت موبایل (CodeMirror روی موبایل inputStyle=contenteditable است):
  //  ۱) حین composition (کیبورد مجازی همیشه کلمه را با suggestion-strip «می‌سازد») CM رویداد input را نادیده می‌گیرد
  //     و سند هنوز متن را ندارد → inputRead اصلاً فایر نمی‌شود.
  //  ۲) اعمال متن به سند از مسیر pollContent→replaceRange انجام می‌شود که inputRead نمی‌دهد.
  //  ۳) کیبورد مجازی keypress واقعی نمی‌فرستد.
  // پس سه مسیر مستقل لازم است: inputRead (دسکتاپ/سخت‌افزاری)، compositionupdate (ساجست زنده حین تایپ موبایل)،
  // و compositionend + keyup (کلمه‌های کام‌شده و کیبوردهای بدون composition).

  const WORD_CHAR = /[A-Za-z0-9_.\[\]]/;
  const isTouch = isTouchLike();

  function buildList(wordLower, tables) {
    const keywords = ['SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'LIKE', 'IS NULL', 'IS NOT NULL', 'BETWEEN', 'IN', 'TOP', 'PERCENT', 'WITH TIES', 'ORDER BY', 'ASC', 'DESC', 'GROUP BY', 'HAVING', 'AS', 'DISTINCT', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN', 'ON', 'UNION', 'UNION ALL', 'CASE WHEN', 'THEN', 'ELSE', 'END', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE', 'CREATE VIEW', 'ALTER TABLE', 'DROP TABLE', 'PRIMARY KEY', 'FOREIGN KEY', 'REFERENCES', 'NOT NULL', 'IDENTITY', 'USE', 'GO', 'SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'GETDATE', 'ISNULL', 'COALESCE', 'LEN', 'UPPER', 'LOWER', 'SUBSTRING', 'CAST', 'CONVERT', 'DATEADD', 'DATEDIFF', 'DATEPART', 'DECLARE', 'EXEC', 'SCOPE_IDENTITY', 'VIEW', 'PROCEDURE'];
    const list = [];
    for (const kw of keywords) if (kw.toLowerCase().startsWith(wordLower)) list.push({ text: kw, displayText: kw });
    for (const ty of SQL_TYPES) if (ty.toLowerCase().startsWith(wordLower)) list.push({ text: ty, displayText: ty + ' ' + t('ed.type') });
    for (const tn of Object.keys(tables)) {
      if (tn.toLowerCase().startsWith(wordLower)) list.push({ text: tn, displayText: tn + ' ' + t('ed.table') });
      for (const c of tables[tn]) if (c.toLowerCase().startsWith(wordLower)) list.push({ text: c, displayText: c + ' (' + tn + ')' });
    }
    return list;
  }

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

  // ستون‌های جدول/alias برای حالت «نقطه» (Customers. یا c.)
  // اول alias/جدول از متن سند، اگر پیدا نشد خودِ نام قبل از نقطه (حین composition سند هنوز کامل نیست)
  function columnsFor(prefixWord, tables, docText) {
    const dotMatch = prefixWord.match(/([A-Za-z_][\w]*)\.\s*$/);
    if (!dotMatch) return null;
    const name = dotMatch[1].toLowerCase();
    const amap = aliasMap(docText, tables);
    const tbl = amap[name] || Object.keys(tables).find(k => k.toLowerCase() === name);
    const cols = tbl && tables[tbl] ? tables[tbl] : [];
    return cols.map(c => ({ text: c, displayText: c }));
  }

  function hintFn(editor) {
    const tables = (schemaProvider && schemaProvider()) || {};
    const cur = editor.getCursor();
    const line = editor.getLine(cur.line) || '';
    const end = cur.ch;
    const before = line.slice(0, end);
    const cols = columnsFor(before, tables, editor.getValue());
    if (cols && cols.length) return guardPick({ list: cols, from: { line: cur.line, ch: end }, to: cur });
    // کلمهٔ قبل از مکان‌نما را مستقیم از کلِ خط بگیر: توکنِ CM در انتهای خط اغلب تهی است (start=end)
    // و گرفتن کلمه از token.start کلمهٔ ناقص می‌دهد → تپ بعداً کلمه را «جایگزین» نمی‌کند
    const tailAll = line.slice(0, end);
    const wstartAll = tailAll.search(new RegExp(WORD_CHAR.source + '+$'));
    const wordStart = wstartAll >= 0 ? wstartAll : end;
    const word = line.slice(wordStart, end);
    // اگر متن با نقطه تمام می‌شود ولی alias/جدولی پیدا نشد (مثل dbo. یا نامِ اشتباه) →
    // به‌جای لیست خالی، همهٔ جدول‌ها را پیشنهاد بده (اسکما-کوالیفای: dbo.Customers)
    if (/^[A-Za-z_][\w]*\.$/.test(word)) {
      const tbls = Object.keys(tables).map(tn => ({ text: tn, displayText: tn + ' ' + t('ed.table') }));
      return guardPick({ list: tbls, from: { line: cur.line, ch: end }, to: cur });
    }
    const from = { line: cur.line, ch: word ? wordStart : end };
    return guardPick({ list: buildList(word.toLowerCase(), tables), from, to: cur });
  }

  // ساجست بر اساس «کلمهٔ در حال ساخت» — حین composition سند هنوز متن را ندارد، پس از خودِ کلمه استفاده می‌کنیم
  // اگر CM محدودهٔ composition را روی متن موجود نشانه گذاری کرده (تصحیح خودکارِ کلمهٔ قبلی)، جایگزینی همان محدوده
  function compositionRange(editor) {
    try {
      const comp = editor.display.input.composing;
      if (comp && comp.range) {
        const pos = comp.range.find();
        if (pos && pos.from && pos.to && (pos.from.line !== pos.to.line || pos.from.ch !== pos.to.ch)) return pos;
      }
    } catch { /* بی‌اهمیت */ }
    return null;
  }

  function hintsForWord(word, editor) {
    const tables = (schemaProvider && schemaProvider()) || {};
    const docText = editor ? editor.getValue() : '';
    const cur = editor.getCursor();
    const crange = compositionRange(editor);
    let from = crange ? crange.from : null;
    let to = crange ? crange.to : null;
    // بدون بازهٔ composition (کلمه به سند کام شده، یا composition بدون range): بازهٔ کلمهٔ قبل از
    // مکان‌نما را از خودِ سند بگیر، وگرنه تپ روی آیتم به‌جای «جایگزین کردن» بعد از کلمه درج می‌کند
    if (!from) {
      try {
        const lineText = editor.getLine(cur.line) || '';
        const tail = lineText.slice(0, cur.ch);
        const wstart = tail.search(new RegExp(WORD_CHAR.source + '+$'));
        from = { line: cur.line, ch: wstart >= 0 ? wstart : cur.ch };
        to = { line: cur.line, ch: cur.ch };
      } catch { from = null; }
    }
    if (!from) { from = cur; to = cur; }
    const cols = columnsFor(word, tables, docText);
    if (cols && cols.length) return guardPick({ list: cols, from, to });
    const clean = word.replace(/[^\w]*$/, '');
    return guardPick({ list: buildList(clean.toLowerCase(), tables), from, to });
  }

  // باز کردن پاپ‌آپ فقط وقتی باز نیست و لیست خالی نیست (لیست خالی = بدون پاپ‌آپ، بدون state خراب)
  // pickGuard: بعد از انتخاب یک آیتم، باز شدن مجدد فوری را چند صد میلی‌ثانیه بخوابان
  let pickGuardUntil = 0;
  function markPick() { pickGuardUntil = Date.now() + 600; }
  function guardPick(data) { if (window.CodeMirror && CodeMirror.on) CodeMirror.on(data, 'pick', markPick); return data; }

  function openHint(respectPickGuard) {
    if (respectPickGuard && Date.now() < pickGuardUntil) return;
    if (cm.state.completionActive && cm.state.completionActive.widget) return; // باز است؛ CM خودش با تغییر سند به‌روز می‌کند
    // در تریگرهای سند-محور (compositionend / input DOM / نظرسنجی): فقط وقتی نویسهٔ قبل از
    // مکان‌نما حرف/نقطه/براکت است پاپ‌آپ باز شود؛ بعد از فاصله یا پرانتز لیستِ کاملِ بی‌فیلتر مزاحم است
    if (respectPickGuard) {
      const cur = cm.getCursor();
      const lineText = cm.getLine(cur.line) || '';
      const ch = lineText.charAt(cur.ch - 1);
      if (!(ch && WORD_CHAR.test(ch))) return;
    }
    const data = hintFn(cm);
    if (data.list.length) cm.showHint({ completeSingle: false, completeOnSingleClick: isTouch, hint: hintFn });
  }

  // حین composition سند تغییر نمی‌کند → cursorActivity فایر نمی‌شود → باید خودمان هر بار تازه کنیم.
  // اگر پاپ‌آپ قبلاً باز است، اول ببند (وگرنه CM لیستِ کهنه را نگه می‌دارد و کلمهٔ در حال ساخت جلو می‌رود)
  function openHintForWord(word) {
    const w = (word || '').trim();
    if (!w || !WORD_CHAR.test(w.slice(-1))) return;
    const data = hintsForWord(w, cm);
    if (!data.list.length) {
      if (cm.state.completionActive) cm.state.completionActive.close();
      return;
    }
    if (cm.state.completionActive && cm.state.completionActive.widget) {
      try { cm.state.completionActive.widget.close(); } catch { /* noop */ }
      cm.state.completionActive = null;
    }
    cm.showHint({ completeSingle: false, completeOnSingleClick: isTouch, hint: () => hintsForWord(w, cm) });
  }

  // مسیر ۱ — دسکتاپ و کیبورد سخت‌افزاری: هر ورود متن که با حرف/نقطه/براکت تمام شود
  cm.on('inputRead', (cmInstance, change) => {
    if (!change.text || !change.text.length) return;
    const last = change.text[change.text.length - 1];
    if (last && WORD_CHAR.test(last.slice(-1))) openHint();
  });

  // مسیر ۲ — ساجست زنده حین تایپ با کیبورد مجازی (Gboard/SwiftKey همیشه composition دارند)
  const inputField = cm.getInputField();
  let composeTimer = null;
  let composeWord = '';
  inputField.addEventListener('compositionupdate', (e) => {
    composeWord = (e && e.data) || '';
    if (composeTimer) clearTimeout(composeTimer);
    composeTimer = setTimeout(() => {
      composeTimer = null;
      if (cm.state.focused) openHintForWord(composeWord);
    }, 100);
  });

  // مسیر ۳ — پایان کلمه: سند این‌جا (بعد از ۸۰ms خواندن DOM) همگام است؛ پاپ‌آپِ composition را ببند و بر اساس سند باز کن
  inputField.addEventListener('compositionend', () => {
    composeWord = '';
    if (composeTimer) { clearTimeout(composeTimer); composeTimer = null; }
    if (cm.state.completionActive) cm.state.completionActive.close();
    setTimeout(() => { if (cm.state.focused) openHint(true); }, 150);
  });

  // مسیر ۴ — کیبوردهایی که بدون composition مستقیم می‌نویسند: بعد از keyup سند همگام شده است
  cm.on('keyup', (cmInstance, e) => {
    if (!e || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key && e.key.length === 1 && WORD_CHAR.test(e.key)) setTimeout(openHint, 90);
  });

  // مسیر ۵ — رویداد سطح DOM «input» روی خودِ فیلد ورودی: با inputStyle=contenteditable روی موبایل،
  // هر نوع درج (با یا بدون composition) روی همین نود فایر می‌شود؛ مطمئن‌ترین سیگنالِ مستقل از CM
  let domInputTimer = null;
  inputField.addEventListener('input', () => {
    if (domInputTimer) clearTimeout(domInputTimer);
    domInputTimer = setTimeout(() => { domInputTimer = null; if (cm.state.focused) openHint(true); }, 90);
  });

  // مسیر ۶ — نگهبانِ نظرسنجی (آخرین خط دفاعی): بعضی کیبوردها/مرورگرها هیچ‌کدام از رویدادهای بالا را
  // نمی‌دهند. تا وقتی ادیتور فوکوس دارد، هر ۱۵۰ms متن سند + مکان‌نما را با اسنپ‌شات قبلی مقایسه
  // می‌کنیم؛ اگر عوض شده باشد و نویسهٔ قبل از مکان‌نما حرف/نقطه/براکت باشد، ساجست باز می‌شود.
  // حین composition سند کهنه است → اسنپ‌شات عوض نمی‌شود → تداخلی پیش نمی‌آید.
  let pollSnap = '';
  setInterval(() => {
    try {
      if (!cm.state.focused) { pollSnap = ''; return; }
      const cur = cm.getCursor();
      const snap = cm.getValue() + '|' + cur.line + ':' + cur.ch;
      if (snap === pollSnap) return;
      const wasLive = pollSnap !== '';
      pollSnap = snap;
      if (!wasLive) return; // اولین اسنپ‌شات بعد از فوکوس، تریگر نیست
      const lineText = cm.getLine(cur.line) || '';
      const ch = lineText.charAt(cur.ch - 1);
      if (ch && WORD_CHAR.test(ch)) openHint(true);
    } catch { /* noop */ }
  }, 150);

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
