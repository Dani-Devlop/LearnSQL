/* i18n.js — چندزبانه: بارگذاری دیکشنری UI، تابع t()، جهت RTL/LTR، مسیر محتوای زبانی با fallback انگلیسی */

export const LANGS = [
  { code: 'en', name: 'English',    flag: '🇬🇧', dir: 'ltr' },
  { code: 'fa', name: 'فارسی',      flag: '🇮🇷', dir: 'rtl' },
  { code: 'es', name: 'Español',    flag: '🇪🇸', dir: 'ltr' },
  { code: 'fr', name: 'Français',   flag: '🇫🇷', dir: 'ltr' },
  { code: 'de', name: 'Deutsch',    flag: '🇩🇪', dir: 'ltr' },
  { code: 'ru', name: 'Русский',    flag: '🇷🇺', dir: 'ltr' },
  { code: 'zh', name: '中文',       flag: '🇨🇳', dir: 'ltr' },
];

let currentLang = null;
let dict = {};
let baseDict = {};

export function getLang() { return currentLang; }

export function langDir(code) {
  return LANGS.find(l => l.code === code)?.dir || 'ltr';
}

export function langName(code) {
  return LANGS.find(l => l.code === code)?.name || code;
}

async function loadDict(code) {
  try {
    const r = await fetch(`content/i18n/ui.${code}.json`, { cache: 'no-cache' });
    if (r.ok) return await r.json();
  } catch { /* offline */ }
  return {};
}

/** راه‌اندازی: زبان ذخیره‌شده (یا en) را بار می‌کند و dir را روی سند می‌گذارد */
export async function initI18n(saved) {
  return setLang(saved || 'en');
}

/** تغییر زبان: دیکشنری جدید می‌آید، dir عوض می‌شود، متن‌های استاتیک بازنویسی می‌شوند */
export async function setLang(code) {
  currentLang = LANGS.some(l => l.code === code) ? code : 'en';
  baseDict = await loadDict('en');
  dict = currentLang === 'en' ? baseDict : await loadDict(currentLang);
  document.documentElement.lang = currentLang;
  document.documentElement.dir = langDir(currentLang);
  applyStatic();
  return currentLang;
}

/** t('key', {x: 3}) → جای {x} را پر می‌کند؛ اگر کلید در زبان جاری نبود انگلیسی، وگرنه خود کلید */
export function t(key, params) {
  let s = dict[key] ?? baseDict[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.split('{' + k + '}').join(String(v));
    }
  }
  return s;
}

/** متن‌های استاتیک HTML را با data-i18n / data-i18n-ph / data-i18n-title ترجمه می‌کند */
export function applyStatic(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { el.innerHTML = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  const tl = root.querySelector('title[data-i18n-page]');
  if (tl) tl.textContent = t(tl.dataset.i18nPage);
  const cheat = root.querySelector('#cheat-link');
  if (cheat) cheat.setAttribute('href', localizedHtmlPath('cheatsheet'));
}

/**
 * واکشی محتوای زبانی: مسیر باید {lang} داشته باشد.
 * اول زبان جاری، اگر نبود انگلیسی؛ هیچ‌وقت throw نمی‌کند (null برمی‌گرداند).
 */
export async function fetchLocalized(pathTmpl, lang = currentLang) {
  const tryOne = async (code) => {
    try {
      const r = await fetch(pathTmpl.replace('{lang}', code), { cache: 'no-cache' });
      if (r.ok) return await r.json();
    } catch { /* next */ }
    return null;
  };
  if (lang && lang !== 'en') {
    const j = await tryOne(lang);
    if (j) return j;
  }
  return tryOne('en');
}

/** واکشی متن زبانی (برای cheatsheet.html) با fallback */
export function localizedHtmlPath(base) {
  const code = currentLang === 'fa' ? 'fa' : 'en';
  return `${base}.${code}.html`;
}
