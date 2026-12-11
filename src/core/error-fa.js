/* error-fa.js — تبدیل خطاهای SQLite/T-SQL/Shim به پیام آموزشی فارسی:
   «چه شد + چرا + چطور درستش کنی» + لینک به مرحلهٔ مرتبط. */

import { t } from './i18n.js';

const PATTERNS = [
  {
    re: /no such table:?\s*([\w"'.]+)/i,
    title: () => t('err.noSuchTable.title'),
    why: (m) => t('err.noSuchTable.why', { name: clean(m[1]) }),
    fix: () => t('err.noSuchTable.fix'),
    link: 'w0-01',
  },
  {
    re: /no such column:?\s*([\w"'.]+)/i,
    title: () => t('err.noSuchColumn.title'),
    why: (m) => t('err.noSuchColumn.why', { name: clean(m[1]) }),
    fix: () => t('err.noSuchColumn.fix'),
    link: 'w3-04',
  },
  {
    re: /syntax error near "([^"]+)"/i,
    title: () => t('err.syntaxNear.title'),
    why: (m) => t('err.syntaxNear.why', { name: clean(m[1]) }),
    fix: () => t('err.syntaxNear.fix'),
    link: 'w3-05',
  },
  {
    re: /near "([A-Za-z_]+)":\s*syntax error/i,
    title: () => t('err.nearSyntax.title'),
    why: (m) => t('err.nearSyntax.why', { name: clean(m[1]) }),
    fix: () => t('err.nearSyntax.fix'),
    link: 'w3-05',
  },
  {
    re: /UNIQUE constraint failed:?\s*([\w"'.]+)/i,
    title: () => t('err.uniqueConstraint.title'),
    why: (m) => t('err.uniqueConstraint.why', { name: clean(m[1]) }),
    fix: () => t('err.uniqueConstraint.fix'),
    link: 'w1-03',
  },
  {
    re: /NOT NULL constraint failed:?\s*([\w"'.]+)/i,
    title: () => t('err.notNull.title'),
    why: (m) => t('err.notNull.why', { name: clean(m[1]) }),
    fix: () => t('err.notNull.fix'),
    link: 'w1-03',
  },
  {
    re: /FOREIGN KEY constraint failed/i,
    title: () => t('err.fkConstraint.title'),
    why: () => t('err.fkConstraint.why'),
    fix: () => t('err.fkConstraint.fix'),
    link: 'w1-04',
  },
  {
    re: /no such function:?\s*([\w]+)/i,
    title: () => t('err.noSuchFunction.title'),
    why: (m) => t('err.noSuchFunction.why', { name: clean(m[1]) }),
    fix: () => t('err.noSuchFunction.fix'),
    link: 'w4-06',
  },
  {
    re: /misuse of aggregate/i,
    title: () => t('err.aggregateMisuse.title'),
    why: () => t('err.aggregateMisuse.why'),
    fix: () => t('err.aggregateMisuse.fix'),
    link: 'w5-04',
  },
  {
    re: /aggregate functions are not allowed in the WHERE clause/i,
    title: () => t('err.aggregateWhere.title'),
    why: () => t('err.aggregateWhere.why'),
    fix: () => t('err.aggregateWhere.fix'),
    link: 'w5-04',
  },
  {
    re: /wrong number of arguments/i,
    title: () => t('err.wrongArgCount.title'),
    why: () => t('err.wrongArgCount.why'),
    fix: () => t('err.wrongArgCount.fix'),
    link: 'w4-06',
  },
  {
    re: /ORDER BY term does not match|ORDER BY clause is invalid/i,
    title: () => t('err.orderBy.title'),
    why: () => t('err.orderBy.why'),
    fix: () => t('err.orderBy.fix'),
    link: 'w3-08',
  },
  {
    re: /GROUP BY term does not match|column .* must appear in the GROUP BY/i,
    title: () => t('err.groupBy.title'),
    why: () => t('err.groupBy.why'),
    fix: () => t('err.groupBy.fix'),
    link: 'w5-03',
  },
  {
    re: /UNION.*column.*mismatch|SELECTs to the left and right of UNION do not have the same number of result columns/i,
    title: () => t('err.unionColumns.title'),
    why: () => t('err.unionColumns.why'),
    fix: () => t('err.unionColumns.fix'),
    link: 'w7-01',
  },
  {
    re: /ambiguous column name/i,
    title: () => t('err.ambiguousColumn.title'),
    why: (m) => t('err.ambiguousColumn.why', { name: clean(m[1]) }),
    fix: () => t('err.ambiguousColumn.fix'),
    link: 'w6-01',
  },
  {
    re: /RIGHT and FULL (LEFT )?JOIN|unsupported use of JOIN/i,
    title: () => t('err.unsupportedJoin.title'),
    why: () => t('err.unsupportedJoin.why'),
    fix: () => t('err.unsupportedJoin.fix'),
    link: 'w6-04',
  },
  {
    re: /table \[?(\w+)\]? has no column named/i,
    title: () => t('err.noColumnInTable.title'),
    why: (m) => t('err.noColumnInTable.why', { name: clean(m[1]) }),
    fix: () => t('err.noColumnInTable.fix'),
    link: 'w2-01',
  },
  {
    re: /cannot start a transaction within a transaction|cannot commit.*no transaction/i,
    title: () => t('err.transaction.title'),
    why: () => t('err.transaction.why'),
    fix: () => t('err.transaction.fix'),
  },
];

function clean(s) {
  return String(s || '').replace(/["']/g, '');
}

/** خطا را به پیام آموزشی فارسی تبدیل می‌کند */
export function faError(err) {
  if (err && err.isTsql) {
    const fixMap = {
      VIEW_ORDER_BY: () => t('err.fixViewOrderBy'),
      IDENTITY_INSERT_OFF: () => t('err.fixIdentityInsertOff'),
      PROC_PARAM: () => t('err.fixProcParam'),
    };
    return {
      title: t('err.tsqlRejected'),
      why: err.message,
      fix: fixMap[err.code] ? fixMap[err.code]() : (err.detail || ''),
      raw: err.message,
      relatedLevel: err.code === 'VIEW_ORDER_BY' ? 'w8-04' : err.code === 'IDENTITY_INSERT_OFF' ? 'w8-06' : null,
    };
  }
  const msg = String((err && err.message) || err || '');
  for (const p of PATTERNS) {
    const m = msg.match(p.re);
    if (m) {
      return {
        title: typeof p.title === 'function' ? p.title() : p.title,
        why: typeof p.why === 'function' ? p.why(m) : p.why,
        fix: typeof p.fix === 'function' ? p.fix(m) : p.fix,
        raw: msg,
        relatedLevel: p.link || null,
      };
    }
  }
  return {
    title: t('err.runtime.title'),
    why: t('err.runtime.why'),
    fix: t('err.runtime.fix'),
    raw: msg,
  };
}
