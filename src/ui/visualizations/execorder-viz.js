/* execorder-viz.js — ترتیب منطقی اجرای بندها: FROM→WHERE→GROUP BY→HAVING→SELECT→ORDER BY→TOP
   هر پله که در کوئری کاربر باشد با متن واقعی همان بند روشن می‌شود. */

import { t } from '../../core/i18n.js';
import { replaceOutsideStrings } from '../../core/tokenizer.js';

const STEPS = [
  { key: 'FROM', i18n: 'eo.from', re: /\bFROM\b/i },
  { key: 'JOIN', i18n: 'eo.join', re: /\b(LEFT|RIGHT|FULL|INNER)\s+(?:OUTER\s+)?JOIN\b/i },
  { key: 'WHERE', i18n: 'eo.where', re: /\bWHERE\b/i },
  { key: 'GROUP BY', i18n: 'eo.group', re: /\bGROUP\s+BY\b/i },
  { key: 'HAVING', i18n: 'eo.having', re: /\bHAVING\b/i },
  { key: 'SELECT', i18n: 'eo.select', re: /\bSELECT\b/i },
  { key: 'ORDER BY', i18n: 'eo.order', re: /\bORDER\s+BY\b/i },
  { key: 'TOP', i18n: 'eo.top', re: /\bTOP\b/i },
];

export function renderExecOrder(container, { level, engine, sql }) {
  const s = sql.replace(/;\s*$/, '').trim();
  if (!s) {
    container.innerHTML = `<div class="viz-empty">${t('eo.empty')}</div>`;
    return;
  }
  const present = STEPS.map(st => ({ ...st, found: st.re.test(replaceOutsideStrings(s, /--[\s\S]*$/gm, '')) }));

  const wrap = document.createElement('div');
  wrap.className = 'eo-viz';
  wrap.innerHTML = `<div class="eo-steps"></div><div class="eo-note"></div>`;
  container.appendChild(wrap);
  const stepsEl = wrap.querySelector('.eo-steps');
  const note = wrap.querySelector('.eo-note');

  const fragTexts = extractFragments(s);

  let tm = 250;
  let foundCount = 0;
  present.forEach((st, i) => {
    const el = document.createElement('div');
    el.className = 'eo-step' + (st.found ? ' on' : ' off');
    el.innerHTML = `
      <span class="eo-num">${i + 1}</span>
      <span class="eo-key">${st.key}</span>
      <span class="eo-fa">${t(st.i18n)}</span>
      ${st.found ? `<code class="eo-frag" dir="ltr">${escapeHtml(fragTexts[st.key] || st.key)}</code>` : `<span class="eo-absent">${t('eo.absent')}</span>`}`;
    stepsEl.appendChild(el);
    if (st.found) {
      foundCount++;
      setTimeout(() => { el.classList.add('lit'); }, tm);
      tm += 420;
    }
  });
  setTimeout(() => {
    note.innerHTML = `<b>${t('eo.aliasNote')}</b> ${t('eo.topAlways')}`;
  }, tm + 200);
}

function extractFragments(s) {
  const frags = {};
  const grab = (re) => {
    const m = s.match(re);
    return m ? m[0] : null;
  };
  frags['FROM'] = grab(/\bFROM\s+[#.\[\]\w"]+(\s+(?:AS\s+)?[A-Za-z_]\w*)?/i);
  const j = s.match(/\b(LEFT|RIGHT|FULL|INNER)\s+(?:OUTER\s+)?JOIN\s+[#.\[\]\w"]+/i);
  if (j) frags['JOIN'] = j[0];
  frags['WHERE'] = clause(s, /\bWHERE\b/i, [/\bGROUP\s+BY\b/i, /\bORDER\s+BY\b/i, /\bHAVING\b/i]);
  frags['GROUP BY'] = clause(s, /\bGROUP\s+BY\b/i, [/\bHAVING\b/i, /\bORDER\s+BY\b/i]);
  frags['HAVING'] = clause(s, /\bHAVING\b/i, [/\bORDER\s+BY\b/i]);
  frags['SELECT'] = (s.match(/^SELECT[\s\S]*?(?=\bFROM\b)/i) || ['SELECT ...'])[0].trim();
  frags['ORDER BY'] = clause(s, /\bORDER\s+BY\b/i, [/\bLIMIT\b/i]);
  frags['TOP'] = grab(/TOP\s*(\(\s*\d+\s*\)|\d+)(\s+PERCENT)?(\s+WITH\s+TIES)?/i);
  return frags;
}

function clause(s, startRe, endRes) {
  const m = s.match(startRe);
  if (!m) return null;
  let end = s.length;
  for (const er of endRes) {
    const em = s.slice(m.index + m[0].length).match(er);
    if (em) end = Math.min(end, m.index + m[0].length + em.index);
  }
  return s.slice(m.index, end).trim();
}

function escapeHtml(x) {
  return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
