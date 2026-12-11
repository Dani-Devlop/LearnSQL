/* server.js — API کوچک Node/Express برای حالت B: SQL Server واقعی
   اجرا: cd server && npm install && SA_PASSWORD=... node server.js
   (یا docker compose up -d در همین پوشه)
   Endpoint: POST /api/query  { db, sql, readonly? } → { resultSets, messages, error } */

const express = require('express');
const sql = require('mssql');

const PORT = process.env.PORT || 3001;
const SA_PASSWORD = process.env.SA_PASSWORD || process.env.MSSQL_SA_PASSWORD || '';
const HOST = process.env.MSSQL_HOST || 'localhost';
const PORT_MSSQL = parseInt(process.env.MSSQL_PORT || '1433', 10);
const ALLOWED_DBS = (process.env.ALLOWED_DBS || 'certdb,shopdb,master').split(',').map(s => s.trim());

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use((req, res, next) => {
  // فقط همان مبدأ پنل (و لوکال) مجاز است
  res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET');
  next();
});

async function getPool(dbName) {
  const config = {
    server: HOST,
    port: PORT_MSSQL,
    database: dbName === 'master' ? 'master' : dbName,
    user: 'sa',
    password: SA_PASSWORD,
    options: { encrypt: false, trustServerCertificate: true },
    connectionTimeout: 5000,
    requestTimeout: 15000,
  };
  const key = dbName || 'master';
  if (!app.locals.pools) app.locals.pools = new Map();
  if (app.locals.pools.has(key)) {
    const p = app.locals.pools.get(key);
    if (p.connected) return p;
  }
  const pool = new sql.ConnectionPool(config);
  await pool.connect();
  app.locals.pools.set(key, pool);
  return pool;
}

const DANGEROUS = /\bSHUTDOWN\b|\bEXEC\s+xp_\w+|\bEXEC\s+sp_configure\b|\bALTER\s+SERVER\b|\bBACKUP\b|\bRESTORE\b/i;

app.post('/api/query', async (req, res) => {
  const { db = 'certdb', sql: userSql, readonly = false } = req.body || {};
  if (!SA_PASSWORD) return res.json({ error: { message: 'SA_PASSWORD تنظیم نشده است. آن را در env بگذار.' } });
  if (!ALLOWED_DBS.includes(db)) return res.json({ error: { message: `دیتابیس «${db}» مجاز نیست. مجازها: ${ALLOWED_DBS.join('، ')}` } });
  if (DANGEROUS.test(userSql || '')) return res.json({ error: { message: 'دستور مدیریتی خطرناک روی این API مجاز نیست.' } });
  if (readonly && !/^\s*(WITH\s+)?SELECT/i.test(userSql || '')) {
    return res.json({ error: { message: 'در حالت readonly فقط SELECT مجاز است.' } });
  }
  const rowLimit = parseInt(process.env.ROW_LIMIT || '500', 10);
  const messages = [];
  const resultSets = [];
  try {
    const pool = await getPool(db);
    const request = pool.request();
    request.multiple = true;
    request.stream = false;
    const result = await request.query(userSql);
    const recordsets = result.recordsets || (result.recordset ? [result.recordset] : []);
    for (const rs of recordsets) {
      const columns = rs.columns ? Object.keys(rs.columns) : [];
      let rows = rs.map(r => columns.map(c => (r[c] === undefined ? null : r[c])));
      if (rows.length > rowLimit) {
        rows = rows.slice(0, rowLimit);
        messages.push({ type: 'banner', text: `خروجی به ${rowLimit} سطر محدود شد (ROW_LIMIT).` });
      }
      resultSets.push({ columns, rows });
    }
    if (result.rowsAffected && result.rowsAffected.length) {
      const n = result.rowsAffected.reduce((a, b) => a + b, 0);
      if (n > 0) messages.push({ type: 'success', text: `${n} سطر تغییر کرد.` });
    }
    res.json({ resultSets, messages });
  } catch (e) {
    res.json({ resultSets, messages, error: { message: e.message, raw: String(e.code || '') + ' ' + e.message, number: e.number } });
  }
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`API روی http://0.0.0.0:${PORT} آماده است (dbهای مجاز: ${ALLOWED_DBS.join(', ')})`);
});
