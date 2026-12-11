/* level-tree.js — درخت مرحله‌ها: Worldهای آکاردئونی، قفل تدریجی، ✔/★، نوار پیشرفت، دانلود practice.sql هر World */

import { t } from '../core/i18n.js';
import { progress, computeLocks, isSolved, userLevel, xpInLevel, worldStars, worldComplete } from '../state/progress.js';

const worldMeta = (w) => ({ title: t('world.' + w), icon: WORLD_ICONS[w] || '■' });

const WORLD_ICONS = {
  W0: '▶', W1: '⚒', W2: '✎', W3: '⌕', W4: '⧩', W5: 'Σ', W6: '⌗', W7: '⑃', W8: '👁', W9: '⚑',
};

export function renderTree(container, { levels, currentId, onSelect, onWorldPractice, unlockedAll }) {
  const locked = unlockedAll ? new Set() : computeLocks(levels);
  container.innerHTML = '';

  // نوار پیشرفت کلی
  const done = levels.filter(l => !l.bonus && isSolved(l.id)).length;
  const total = levels.filter(l => !l.bonus).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const top = document.createElement('div');
  top.className = 'tree-progress';
  top.innerHTML = `
    <div class="progress-meta"><span>${t('tree.progress', { done, total })}</span><span>${t('tree.lvl', { level: userLevel(), xp: xpInLevel() })}</span></div>
    <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>`;
  container.appendChild(top);

  const worlds = [];
  for (const lv of levels) {
    let w = worlds.find(x => x.id === lv.world);
    if (!w) { w = { id: lv.world, levels: [] }; worlds.push(w); }
    w.levels.push(lv);
  }

  for (const w of worlds) {
    const meta = worldMeta(w.id);
    const solvedCount = w.levels.filter(l => !l.bonus && isSolved(l.id)).length;
    const totalNonBonus = w.levels.filter(l => !l.bonus).length;
    const complete = totalNonBonus > 0 && solvedCount === totalNonBonus;
    const stars = worldStars(levels, w.id);
    const details = document.createElement('details');
    details.className = 'world' + (complete ? ' complete' : '');
    if (currentId && w.levels.some(l => l.id === currentId)) details.open = true;
    const summary = document.createElement('summary');
    summary.innerHTML = `
      <span class="world-icon">${complete ? '🏅' : meta.icon}</span>
      <span class="world-title">${meta.title}</span>
      <span class="world-count">${solvedCount}/${totalNonBonus}${stars ? ' ★' + stars : ''}</span>
      <button class="world-practice btn-mini" data-i18n-title="tree.practice" title="Download practice.sql">sql↓</button>`;
    summary.querySelector('.world-practice').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      onWorldPractice && onWorldPractice(w.id, w.levels);
    });
    details.appendChild(summary);
    const list = document.createElement('div');
    list.className = 'level-list';
    for (const lv of w.levels) {
      const item = document.createElement('button');
      const sol = progress.solved[lv.id];
      const isLocked = locked.has(lv.id) && !unlockedAll;
      item.className = 'level-item' + (lv.id === currentId ? ' current' : '') + (isLocked ? ' locked' : '');
      item.innerHTML = `
        <span class="level-status">${isLocked ? '🔒' : (sol ? (sol.stars >= 3 ? '★' : '✔') : (lv.bonus ? '✦' : '○'))}</span>
        <span class="level-name">${lv.title}</span>
        ${lv.bonus ? '<span class="badge bonus">bonus</span>' : ''}
        <span class="level-stars">${sol ? '★'.repeat(sol.stars) : ''}</span>`;
      item.addEventListener('click', () => {
        if (isLocked) { item.classList.add('shake'); setTimeout(() => item.classList.remove('shake'), 400); return; }
        onSelect(lv);
      });
      list.appendChild(item);
    }
    details.appendChild(list);
    container.appendChild(details);
  }
}
