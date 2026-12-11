/* schema.js — رجیستری اسکیما: پارس CREATE TABLE، نگاشت نوع‌ها، تشخیص IDENTITY
   برای بازنویسی AVG(int)، فرمت اعشار در گرید و بررسی‌های schemaCheck استفاده می‌شود. */

import { topSplit } from './tokenizer.js';

/** نگاشت نوع T-SQL به نوع SQLite */
export function mapType(ts) {
  const t = ts.toLowerCase().trim();
  if (/^(int|integer|smallint|tinyint|bigint|bit)\b/.test(t)) return 'INTEGER';
  if (/^(decimal|numeric|money|smallmoney)\b/.test(t)) return 'REAL';
  if (/^(float|real)\b/.test(t)) return 'REAL';
  if (/^(datetime|datetime2|smalldatetime|date|time|datetimeoffset)\b/.test(t)) return 'TEXT';
  if (/^(n?var)?char|^(n?text)|nvarchar|max/.test(t)) return 'TEXT';
  if (/^(uniqueidentifier|binary|varbinary|image)\b/.test(t)) return 'BLOB';
  return 'TEXT';
}

/** دستهٔ نوع برای منطق T-SQL (AVG int و ...) */
export function typeKind(ts) {
  const t = ts.toLowerCase().trim();
  if (/^(int|integer|smallint|tinyint|bigint|bit)\b/.test(t)) return 'int';
  if (/^(decimal|numeric|money|smallmoney)\b/.test(t)) return 'decimal';
  if (/^(float|real)\b/.test(t)) return 'float';
  if (/^(date)\b/.test(t)) return 'date';
  if (/^(datetime|datetime2|smalldatetime)\b/.test(t)) return 'datetime';
  if (/char|text/.test(t)) return 'text';
  return 'other';
}

/** مقیاس اعشار برای فرمت نمایش؛ decimal(5,2) → 2 */
export function decimalScale(ts) {
  const m = ts.match(/\(\s*(\d+)\s*,\s*(\d+)\s*\)/);
  return m ? parseInt(m[2], 10) : 0;
}

/** پارس CREATE TABLE T-SQL */
export function parseCreateTable(stmt) {
  const m = stmt.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([#.\[\]\w"]+)/i);
  if (!m) return null;
  const tableName = cleanIdent(m[1]);
  const open = stmt.indexOf('(');
  const close = stmt.lastIndexOf(')');
  if (open < 0) return null;
  const inner = stmt.slice(open + 1, close > open ? close : undefined);
  const defs = topSplit(inner, ',');
  const columns = [];
  const fkTableConstraints = [];
  for (const def of defs) {
    const d = def.trim();
    if (!d) continue;
    if (/^CONSTRAINT\s+/i.test(d) || /^(PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK)\b/i.test(d)) {
      const fk = d.match(/FOREIGN\s+KEY\s*\(\s*([.\[\]\w"]+)\s*\)\s*REFERENCES\s+([.\[\]\w"]+)\s*\(\s*([.\[\]\w"]+)\s*\)/i);
      if (fk) fkTableConstraints.push({ cols: [cleanIdent(fk[1])], refTable: cleanIdent(fk[2]), refCols: [cleanIdent(fk[3])] });
      continue;
    }
    const cm = d.match(/^([#.\[\]\w"]+)\s+([A-Za-z_][\w]*)(\s*\(\s*[^)]*\))?(\s+max)?\s*(.*)$/i);
    if (!cm) continue;
    const name = cleanIdent(cm[1]);
    let type = cm[2] + (cm[3] || '') + (cm[4] || '');
    type = type.replace(/\s+/g, ' ').trim();
    const rest = cm[5] || '';
    const col = {
      name,
      type,
      notNull: /NOT\s+NULL/i.test(rest) || /PRIMARY\s+KEY/i.test(rest),
      pk: /PRIMARY\s+KEY/i.test(rest),
      unique: /UNIQUE/i.test(rest),
      identity: null,
      references: null,
    };
    const idm = rest.match(/IDENTITY(\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?/i);
    if (idm) col.identity = { seed: idm[2] ? parseInt(idm[2], 10) : 1, step: idm[3] ? parseInt(idm[3], 10) : 1 };
    const refm = rest.match(/FOREIGN\s+KEY\s+REFERENCES\s+([.\[\]\w"]+)\s*(\(\s*([.\[\]\w"]+)\s*\))?/i)
      || d.match(/REFERENCES\s+([.\[\]\w"]+)\s*(\(\s*([.\[\]\w"]+)\s*\))?/i);
    if (refm) col.references = { table: cleanIdent(refm[1]), col: refm[2] ? cleanIdent(refm[3]) : 'rowid' };
    columns.push(col);
  }
  return { table: tableName, columns };
}

export function cleanIdent(id) {
  if (!id) return id;
  return id.replace(/^\[/, '').replace(/\]$/, '').replace(/^"/, '').replace(/"$/, '').replace(/^dbo\./i, '').replace(/^#/, 'tmp_');
}

/** رجیستری اسکیما به‌ازای هر دیتابیس */
export class SchemaRegistry {
  constructor() {
    this.tables = {};   // name → {name, columns:[...]}
    this.views = [];    // {name, sql}
  }
  addTable(parsed) {
    this.tables[parsed.table.toLowerCase()] = parsed;
  }
  addCTAS(name, rawDb) {
    const cols = [];
    const res = rawDb.exec(`PRAGMA table_info("${name}")`);
    if (res.length) {
      for (const row of res[0].values) {
        cols.push({ name: row[1], type: guessTypeFromName(row[2]), sqliteType: row[2], notNull: !!row[3], pk: !!row[5], unique: false, identity: null, references: null });
      }
    }
    this.tables[name.toLowerCase()] = { table: name, columns: cols };
  }
  getTable(name) {
    return this.tables[String(name).toLowerCase()] || null;
  }
  dropTable(name) {
    delete this.tables[String(name).toLowerCase()];
  }
  /** لیست جدول/ستون برای autocomplete و دیاگرام */
  describe() {
    return Object.values(this.tables).map(t => ({
      name: t.table,
      columns: t.columns.map(c => ({ name: c.name, type: c.type, pk: c.pk, fk: c.references, notNull: c.notNull, identity: c.identity })),
      fks: t.columns.filter(c => c.references).map(c => ({ from: c.name, to: c.references.table, toCol: c.references.col })),
    }));
  }
}

function guessTypeFromName(st) {
  const t = (st || '').toUpperCase();
  if (t.includes('INT') || t === 'BIT') return 'int';
  if (t.includes('REAL') || t.includes('FLOA') || t.includes('DOUB')) return 'float';
  return 'text';
}
