/* coach.js — learnGitBranching-style interactive tour:
   each step spotlights a page element, shows an explanation card next to it and can
   perform an action itself (type code into the editor, press Run, open the diagram...).
   Result: the learner *sees* what happens instead of only reading about it. */

import { t } from '../core/i18n.js';

const TRANSITION_MS = 380;

/**
 * steps: [{ target: '#sel' | element | fn | null, title, text, action, nextText }]
 *  - target null → centered card (no spotlight)
 *  - action: async function executed when the step is shown
 * opts: { onDone, skipText }
 */
export function runCoach(steps, { onDone, skipText } = {}) {
  closeCoach();
  const wrap = document.createElement('div');
  wrap.className = 'coach-backdrop';
  wrap.innerHTML = `
    <div class="coach-hole"></div>
    <div class="coach-card" role="dialog">
      <button class="coach-close" title="✕">✕</button>
      <div class="coach-emoji"></div>
      <h3 class="coach-title"></h3>
      <p class="coach-text"></p>
      <div class="coach-dots"></div>
      <div class="coach-actions">
        <button class="btn coach-skip"></button>
        <button class="btn coach-prev">${t('coach.prev')}</button>
        <button class="btn btn-primary coach-next">${t('coach.next')}</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  let i = 0;
  let busy = false;

  function holeEl() { return wrap.querySelector('.coach-hole'); }
  function cardEl() { return wrap.querySelector('.coach-card'); }

  async function show(n) {
    i = Math.max(0, Math.min(steps.length - 1, n));
    const s = steps[i];
    const card = cardEl();
    const hole = holeEl();

    wrap.querySelector('.coach-emoji').textContent = s.emoji || '👉';
    wrap.querySelector('.coach-title').textContent = s.title || '';
    wrap.querySelector('.coach-text').innerHTML = s.text || '';
    wrap.querySelector('.coach-skip').textContent = skipText;
    wrap.querySelector('.coach-dots').innerHTML = steps
      .map((_, j) => `<span class="coach-dot${j === i ? ' on' : ''}"></span>`).join('');
    wrap.querySelector('.coach-prev').style.visibility = i > 0 ? 'visible' : 'hidden';
    wrap.querySelector('.coach-next').textContent = i === steps.length - 1 ? t('coach.finish') : (s.nextText || t('coach.next'));

    card.classList.add('coach-swap');
    setTimeout(() => card.classList.remove('coach-swap'), 240);

    if (busy) return;
    busy = true;
    try {
      if (s.action) await s.action({ step: i, total: steps.length });
    } catch (e) { console.warn('coach action failed', e); }
    busy = false;

    position(s);
  }

  function position(s) {
    const hole = holeEl();
    const card = cardEl();
    let el = null;
    try { el = typeof s.target === 'function' ? s.target() : (typeof s.target === 'string' ? document.querySelector(s.target) : s.target); } catch { el = null; }
    if (!el) {
      hole.style.opacity = '0';
      card.classList.add('coach-center');
      card.style.top = '50%';
      card.style.left = '50%';
      card.style.transform = 'translate(-50%, -50%)';
      card.style.bottom = 'auto';
      card.style.right = 'auto';
      card.style.maxWidth = '420px';
      return;
    }
    card.classList.remove('coach-center');
    card.style.transform = '';
    card.style.maxWidth = '';

    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

    requestAnimationFrame(() => setTimeout(() => {
      const r = el.getBoundingClientRect();
      const pad = 8;
      hole.style.opacity = '1';
      hole.style.top = (r.top - pad) + 'px';
      hole.style.left = (r.left - pad) + 'px';
      hole.style.width = (r.width + pad * 2) + 'px';
      hole.style.height = (r.height + pad * 2) + 'px';

      const mobile = window.innerWidth < 720;
      if (mobile) {
        card.style.top = 'auto';
        card.style.bottom = '10px';
        card.style.left = '10px';
        card.style.right = '10px';
        card.style.transform = '';
        card.style.maxWidth = '';
      } else {
        const cw = 340;
        let top = r.bottom + 14;
        if (top + 260 > window.innerHeight) top = Math.max(12, r.top - 250);
        let left = r.left + r.width / 2 - cw / 2;
        left = Math.max(12, Math.min(left, window.innerWidth - cw - 12));
        card.style.top = top + 'px';
        card.style.left = left + 'px';
        card.style.bottom = 'auto';
        card.style.right = 'auto';
      }
    }, 60));
  }

  function close(reason = 'done') {
    wrap.remove();
    onDone && onDone(reason);
  }

  wrap.querySelector('.coach-next').addEventListener('click', () => {
    if (i === steps.length - 1) close('done'); else show(i + 1);
  });
  wrap.querySelector('.coach-prev').addEventListener('click', () => show(i - 1));
  wrap.querySelector('.coach-skip').addEventListener('click', () => close('skip'));
  wrap.querySelector('.coach-close').addEventListener('click', () => close('skip'));
  // ضربه به بیرون کارت (مثلاً روی دکمهٔ 🌐 یا ⚙) تور را می‌بندد — وگرنه این overlay همه‌جاگیر
  // هیچ کلیکی را رد نمی‌کند و کاربر فکر می‌کند دکمه‌های هدر کار نمی‌کنند
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close('dismiss'); });
  window.addEventListener('resize', () => position(steps[i]));

  show(0);
}

export function closeCoach() {
  document.querySelectorAll('.coach-backdrop').forEach(el => el.remove());
}

/** live typewriter effect into the editor */
export async function typeIntoEditor(editor, text, { cps = 42, onTick } = {}) {
  editor.setValue('');
  editor.focus && editor.focus();
  let acc = '';
  for (const ch of text) {
    acc += ch;
    editor.setValue(acc);
    onTick && onTick(acc);
    await sleep(1000 / cps);
  }
  editor.setValue(text);
  return acc;
}

export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
