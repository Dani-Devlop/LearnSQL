/* engine-wasm.js — ارکستراتور اجرا روی sql.js (حالت پیش‌فرض مرورگر).
   DOM-free؛ در Node هم برای تست‌ها استفاده می‌شود.
  职责: مدیریت چند دیتابیس در حافظه، اجرای بچ‌ها با Shim، پیام‌های فارسی، post-processing (TOP PERCENT/WITH TIES، IDENTITY و...). */

import { t } from './i18n.js';
import { Shim, DbCtx, TsqlError } from './tsql-shim.js';
import { stripComments, splitBatches, splitStatements, firstKeyword } from './tokenizer.js';
import { registerFunctions } from './functions.js';
import { faError } from './error-fa.js';

export class DbHandle {
  constructor(SQL, name) {
    this.name = name;
    this.raw = new SQL.Database();
    this.ctx = new DbCtx(name);
    this.raw.run('PRAGMA foreign_keys = ON;');
    registerFunctions(this.raw, {
      getScopeIdentity: () => this.ctx.lastIdentity,
      getIdentityFor: (t) => {
        const st = this.ctx.identityState.get(String(t).toLowerCase());
        return st ? st.last : null;
      },
    });
  }

  scalarSelect(expr) {
    const res = this.raw.exec(`SELECT ${expr}`);
    if (!res.length || !res[0].values.length) return null;
    return res[0].values[0][0];
  }
}

export class Engine {
  constructor() {
    this.SQL = null;
    this.shim = new Shim();
    this.dbs = new Map();
    this.seeds = new Map();
    this.currentDb = null;
    this.onWasmProgress = null;
  }

  /** sqlJsFactory: از window.initSqlJs (مرورگر) یا require('sql.js') (Node) */
  async init({ sqlJsFactory, wasmPath = 'vendor/sqljs/sql-wasm.wasm' } = {}) {
    const factory = sqlJsFactory || (typeof window !== 'undefined' ? window.initSqlJs : null);
    if (!factory) throw new Error(t('ew.noSqlJs'));
    if (this.onWasmProgress) this.onWasmProgress(t('ew.loading'));
    this.SQL = await factory({ locateFile: () => wasmPath });
    if (this.onWasmProgress) this.onWasmProgress(t('ew.ready'));
    return this;
  }

  setSeeds(map) {
    for (const [k, v] of Object.entries(map)) this.seeds.set(k, v);
  }

  ensureDb(name) {
    if (!this.dbs.has(name)) {
      const h = new DbHandle(this.SQL, name);
      this.dbs.set(name, h);
    }
    return this.dbs.get(name);
  }

  /** دیتابیس تازه با seed قطعی (برای Submit و validator) */
  createFresh(name, preSQL = null) {
    const h = new DbHandle(this.SQL, name);
    const seed = this.seeds.get(name);
    if (seed) {
      this.executeOn(seed, h, { silent: true });
    }
    if (preSQL) {
      this.executeOn(preSQL, h, { silent: true });
    }
    return h;
  }

  resetDb(name) {
    this.dbs.delete(name);
    return this.ensureDb(name) && this.createFresh(name);
  }

  /** اجرای اسکریپت روی یک handle مشخص (seedها و تست‌ها) — خطاها را برنمی‌گرداند مگر با result */
  executeOn(script, handle, { silent = true } = {}) {
    const result = { resultSets: [], messages: [], banners: [], currentDb: handle.name, error: null, statements: [] };
    try {
      const batches = splitBatches(script);
      for (const batch of batches) {
        const stmts = splitStatements(stripComments(batch));
        for (const stmt of stmts) {
          const stop = this.execOne(stmt, result, { silent }, handle);
          if (stop) return result;
        }
      }
    } catch (e) {
      result.error = faError(e);
    }
    return result;
  }

  /** اجرای اسکریپت کامل روی موتور؛ خروجی همیشه بدون throw */
  execute(script, { db = null, silent = false } = {}) {
    const startDb = db || this.currentDb || 'certdb';
    const result = {
      resultSets: [],
      messages: [],
      banners: [],
      currentDb: startDb,
      error: null,
      statements: [],
    };
    const ensureStart = this.dbs.has(startDb) ? startDb : this.seedIfKnown(startDb);
    if (!ensureStart) {
      // دیتابیس ناشناخته و بدون seed → بساز خالی
      this.ensureDb(startDb);
    }
    result.currentDb = startDb;
    try {
      const batches = splitBatches(script);
      for (const batch of batches) {
        const stmts = splitStatements(stripComments(batch));
        for (const stmt of stmts) {
          const stop = this.execOne(stmt, result, { silent });
          if (stop) { return result; }
        }
      }
    } catch (e) {
      result.error = faError(e);
      result.messages.push({ type: 'error', title: result.error.title, text: `${result.error.why} ${result.error.fix ? '— ' + result.error.fix : ''}` });
    }
    return result;
  }

  seedIfKnown(name) {
    if (this.seeds.has(name)) {
      const h = this.createFresh(name);
      this.dbs.set(name, h);
      this.currentDb = name;
      return name;
    }
    return null;
  }

  /** اجرای یک statement؛ true یعنی توقف اسکریپت (RETURN) */
  execOne(stmt, result, { silent }, handleOverride = null) {
    const handle = handleOverride || this.dbs.get(result.currentDb) || this.ensureDb(result.currentDb);
    const ctx = handle.ctx;
    const tr = this.shim.translate(stmt, ctx);
    result.statements.push({ original: stmt, translated: tr.sql || null, kind: tr.kind, notes: tr.notes || [] });

    for (const note of (tr.notes || [])) {
      const msg = { type: note.level === 'warn' ? 'banner' : 'info', text: note.text };
      if (note.level === 'warn') result.banners.push(msg); else result.messages.push(msg);
    }

    switch (tr.kind) {
      case 'use': {
        const name = tr.meta.db;
        if (!this.dbs.has(name)) {
          if (this.seeds.has(name)) this.seedIfKnown(name);
          else { this.ensureDb(name); }
        }
        result.currentDb = name;
        this.currentDb = name;
        result.messages.push({ type: 'info', text: t('ew.dbCurrent', { name }) });
        return false;
      }
      case 'create-db': {
        const name = tr.meta.name;
        if (this.dbs.has(name)) result.messages.push({ type: 'warn', text: t('ew.dbExists', { name }) });
        else this.ensureDb(name);
        result.messages.push({ type: 'success', text: t('ew.dbCreated', { name }) });
        return false;
      }
      case 'drop-db': {
        const name = tr.meta.name;
        this.dbs.delete(name);
        if (result.currentDb === name) result.currentDb = 'master';
        result.messages.push({ type: 'success', text: t('ew.dbDropped', { name }) });
        return false;
      }
      case 'proc-def': {
        ctx.procs.set(tr.meta.name.toLowerCase(), tr.meta);
        result.messages.push({ type: 'success', text: t('ew.procSaved', { name: tr.meta.name }) });
        return false;
      }
      case 'drop-proc': {
        ctx.procs.delete(tr.meta.name.toLowerCase());
        result.messages.push({ type: 'success', text: t('ew.procDropped', { name: tr.meta.name }) });
        return false;
      }
      case 'identity-insert': {
        if (tr.meta.on) ctx.identityInsert.add(tr.meta.table.toLowerCase());
        else ctx.identityInsert.delete(tr.meta.table.toLowerCase());
        return false;
      }
      case 'var-decl': {
        const key = tr.meta.name.toLowerCase();
        if (tr.meta.expr) {
          const v = handle.scalarSelect(this.shim.substituteVars(tr.meta.expr, ctx));
          ctx.vars.set(key, v);
        } else ctx.vars.set(key, null);
        return false;
      }
      case 'var-set': {
        const v = handle.scalarSelect(this.shim.substituteVars(tr.meta.expr, ctx));
        ctx.vars.set(tr.meta.name.toLowerCase(), v);
        return false;
      }
      case 'return': {
        result.messages.push({ type: 'info', text: t('ew.return') });
        return true;
      }
      case 'exec': {
        this.execProc(tr.meta, result, { silent }, handle);
        return false;
      }
      case 'sqlite': {
        this.runSqlite(handle, tr, result, { silent });
        return false;
      }
      default:
        return false;
    }
  }

  execProc(meta, result, opts, handle = null) {
    const h = handle || this.dbs.get(result.currentDb);
    const ctx = h.ctx;
    const proc = ctx.procs.get(meta.name.toLowerCase());
    if (!proc) {
      throw new TsqlError('NO_PROC', t('ew.procUndefined', { name: meta.name }), t('ew.procFirst'));
    }
    const prep = this.shim.prepareProcExecution(proc, meta.args, ctx);
    const before = result.resultSets.length;
    try {
      const stmts = splitStatements(stripComments(prep.body));
      for (const s of stmts) {
        const stop = this.execOne(s, result, opts, h);
        if (stop) break;
      }
      result.messages.push({ type: 'success', text: result.resultSets.length > before
        ? t('ew.procRan', { name: meta.name, sets: result.resultSets.length - before })
        : t('ew.procRanNoSets', { name: meta.name }) });
    } finally {
      prep.restore();
    }
  }

  runSqlite(handle, t, result, { silent }) {
    const sql = this.shim.substituteVars(t.sql, handle.ctx);
    const kw = firstKeyword(t.original);
    try {
      const sets = handle.raw.exec(sql);
      for (const s of sets) {
        result.resultSets.push({ columns: s.columns, rows: s.values, statement: t.original });
      }
    } catch (e) {
      throw e;
    }
    if (t.post && t.post.topApply && result.resultSets.length) {
      const rs = result.resultSets[result.resultSets.length - 1];
      this.applyTopPost(rs, t.post.topApply, result);
    }
    const affected = handle.raw.getRowsModified();
    if (!silent) this.statementMessage(kw, t, affected, result, handle);
    if (t.post) this.applyPost(handle, t.post, result, silent);
  }

  statementMessage(kw, tr, affected, result, handle) {
    const orig = tr.original.replace(/\s+/g, ' ');
    switch (kw) {
      case 'INSERT':
        result.messages.push({ type: 'success', text: t('ew.inserted', { n: affected }) });
        break;
      case 'UPDATE':
        result.messages.push({ type: 'success', text: t('ew.updated', { n: affected }) });
        if (!/WHERE/i.test(orig)) result.banners.push({ type: 'banner', text: t('ew.updateNoWhere') });
        break;
      case 'DELETE':
        result.messages.push({ type: 'success', text: t('ew.deleted', { n: affected }) });
        if (!/WHERE/i.test(orig)) result.banners.push({ type: 'banner', text: t('ew.deleteNoWhere') });
        break;
      case 'CREATE':
        if (/TABLE/i.test(orig)) result.messages.push({ type: 'success', text: t('ew.tableCreated') });
        else if (/VIEW/i.test(orig)) result.messages.push({ type: 'success', text: t('ew.viewCreated') });
        break;
      case 'ALTER':
        if (/TABLE/i.test(orig)) result.messages.push({ type: 'success', text: t('ew.tableAltered') });
        else if (/VIEW/i.test(orig)) result.messages.push({ type: 'success', text: t('ew.viewAltered') });
        break;
      case 'DROP':
        result.messages.push({ type: 'success', text: t('ew.dropped') });
        break;
      default:
        break;
    }
  }

  applyPost(handle, post, result, silent) {
    const ctx = handle.ctx;
    if (post.dropTable) {
      ctx.registry.dropTable(post.dropTable);
      ctx.identityState.delete(post.dropTable.toLowerCase());
      ctx.procs.clear();
    }
    if (post.addTable) {
      ctx.registry.addTable(post.addTable);
    }
    if (post.ctas) {
      ctx.registry.addCTAS(post.ctas, handle.raw);
    }
    if (post.resetIdentity) {
      const st = ctx.identityState.get(post.resetIdentity.toLowerCase());
      if (st) { st.last = null; ctx.lastIdentity = null; }
      result.messages.push({ type: 'info', text: t('ew.identityReset') });
    }
    if (post.autoIdentity) {
      const r = handle.raw.exec(`SELECT MAX("${post.autoIdentity.col}") FROM "${post.autoIdentity.table}"`);
      if (r.length && r[0].values.length) {
        const mx = r[0].values[0][0];
        const st = ctx.identityState.get(post.autoIdentity.table.toLowerCase());
        if (st && mx != null) { st.last = mx; ctx.lastIdentity = mx; }
      }
    }
    if (post.fixIdentitySelect) {
      const { table, col, seed, step } = post.fixIdentitySelect;
      const r0 = handle.raw.exec(`SELECT MAX(rowid) FROM "${table}"`);
      // بازهٔ سطرهای تازه‌وارد نامشخص است؛ تقریبی: از شروع جدول — فقط در seed=1 معتبر است که این مسیر اجرا نمی‌شود
      handle.raw.run(`UPDATE "${table}" SET "${col}" = ${seed} + ${step} * (rowid - 1)`);
      const r = handle.raw.exec(`SELECT MAX("${col}") FROM "${table}"`);
      if (r.length && r[0].values.length) {
        const st = ctx.identityState.get(table.toLowerCase());
        if (st) { st.last = r[0].values[0][0]; ctx.lastIdentity = st.last; }
      }
    }
  }

  /** شبیه‌سازی TOP PERCENT / WITH TIES روی نتیجهٔ نهایی */
  applyTopPost(rs, topApply, result) {
    const { n, percent, ties, orderCols } = topApply;
    let rows = rs.rows;
    if (percent) {
      const count = Math.ceil((rows.length * n) / 100);
      rows = rows.slice(0, count);
      rs.rows = rows;
      result.banners.push({ type: 'banner', text: t('ew.topPercent', { n, rows: Math.ceil((rows.length * n) / 100) >= 0 ? rows.length : 0 }) });
    }
    if (ties && orderCols && orderCols.length) {
      const colIdx = orderCols.map(c => rs.columns.findIndex(name => name.toLowerCase() === String(c).toLowerCase()));
      if (colIdx.some(i => i === -1)) {
        result.banners.push({ type: 'banner', text: t('ew.withTies') });
      } else {
        const base = rows.slice(0, n);
        const key = (row) => colIdx.map(i => normCell(row[i]));
        let idx = n;
        if (base.length === n) {
          const lastKey = key(rows[n - 1]);
          while (idx < rows.length && JSON.stringify(key(rows[idx])) === JSON.stringify(lastKey)) { base.push(rows[idx]); idx++; }
        }
        rs.rows = base;
      }
    }
  }
}

function normCell(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Math.round(v * 1e9) / 1e9;
  return String(v).toLowerCase();
}
