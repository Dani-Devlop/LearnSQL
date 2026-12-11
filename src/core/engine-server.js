/* engine-server.js — اداپتور حالت B: اجرای کوئری روی SQL Server واقعی از طریق API کوچک (server/)
   اگر سرور در دسترس نبود، caller باید به موتور مرورگر برگردد (fallback). */

import { t } from './i18n.js';

export class ServerEngine {
  constructor({ baseUrl = '' } = {}) {
    this.baseUrl = baseUrl;
    this.available = false;
    this.lastCheck = 0;
  }

  async ping() {
    const now = Date.now();
    if (now - this.lastCheck < 5000) return this.available;
    try {
      const r = await fetch(this.baseUrl + '/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ db: 'certdb', sql: 'SELECT 1 AS ping', readonly: true }),
        signal: AbortSignal.timeout(4000),
      });
      const j = await r.json();
      this.available = !j.error;
    } catch {
      this.available = false;
    }
    this.lastCheck = now;
    return this.available;
  }

  /** اجرای اسکریپت روی سرور واقعی؛ خروجی هم‌شکل engine-wasm.execute */
  async execute(script, { db = 'certdb' } = {}) {
    const result = { resultSets: [], messages: [], banners: [], currentDb: db, error: null, statements: [] };
    try {
      const r = await fetch(this.baseUrl + '/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ db, sql: script }),
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json();
      if (j.error) {
        result.error = { title: t('es.error'), why: j.error.message || String(j.error), fix: '', raw: j.error.raw || '' };
        result.messages.push({ type: 'error', title: result.error.title, text: result.error.why });
        return result;
      }
      for (const rs of (j.resultSets || [])) result.resultSets.push(rs);
      for (const m of (j.messages || [])) result.messages.push(m);
    } catch (e) {
      result.error = { title: t('es.unavailable'), why: t('es.connFail'), fix: t('es.dockerHint'), raw: String(e) };
      result.messages.push({ type: 'banner', text: t('es.fallback') });
    }
    return result;
  }
}
