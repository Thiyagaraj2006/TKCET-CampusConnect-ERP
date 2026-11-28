import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { env } from '../config/env.js';

// Parse PostgreSQL BIGINT (COUNT, SUM, IDs), NUMERIC, and TIMESTAMPTZ/DATE consistently with SQLite JS types
pg.types.setTypeParser(20, (val) => (val === null ? null : Number(val)));
pg.types.setTypeParser(1700, (val) => (val === null ? null : Number(val)));
pg.types.setTypeParser(1082, (val) => val);
pg.types.setTypeParser(1184, (val) => val);

const txStore = new AsyncLocalStorage();

let sqliteDb = null;
let pgPool = null;

export function isPostgres() {
  return env.dbClient === 'postgres' || env.dbClient === 'postgresql';
}

async function getSqliteDb() {
  if (!sqliteDb) {
    const { DatabaseSync } = await import('node:sqlite');
    fs.mkdirSync(path.dirname(env.sqlitePath), { recursive: true });
    sqliteDb = new DatabaseSync(env.sqlitePath);
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA busy_timeout = 5000;');
  }
  return sqliteDb;
}

function getPgPool() {
  if (!pgPool) {
    if (!env.databaseUrl) {
      throw new Error('FATAL: DATABASE_URL is required when DB_CLIENT=postgres');
    }
    const isLocalHost = /localhost|127\.0\.0\.1/.test(env.databaseUrl);
    pgPool = new pg.Pool({
      connectionString: env.databaseUrl,
      ssl: env.pgSsl && !isLocalHost ? { rejectUnauthorized: false } : false,
      max: 15,
      idleTimeoutMillis: 30_000,
    });
  }
  return pgPool;
}

export function getDb() {
  return isPostgres() ? getPgPool() : getSqliteDb();
}

export async function closeDb() {
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
}

/**
 * Translates SQLite-dialect queries (`?` placeholders, datetime/date helpers, INSERT OR IGNORE, GROUP_CONCAT, LIKE)
 * to PostgreSQL while leaving quoted string literals untouched.
 */
function splitTopLevelArgs(innerSql) {
  const args = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let i = 0; i < innerSql.length; i += 1) {
    const ch = innerSql[i];
    if (ch === "'") {
      if (inQuote && innerSql[i + 1] === "'") { i += 1; continue; }
      inQuote = !inQuote;
      continue;
    }
    if (inQuote) continue;
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      args.push(innerSql.slice(start, i));
      start = i + 1;
    }
  }
  args.push(innerSql.slice(start));
  return args;
}

function rewriteSqlCall(sql, fnUpper, handler) {
  let out = '';
  let i = 0;
  let inQuote = false;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inQuote && sql[i + 1] === "'") {
        out += sql[i + 1];
        i += 2;
        continue;
      }
      inQuote = !inQuote;
      i += 1;
      continue;
    }
    if (!inQuote && /[A-Za-z_]/.test(ch) && (i === 0 || !/[A-Za-z0-9_.]/.test(sql[i - 1]))) {
      let end = i + 1;
      while (end < sql.length && /[A-Za-z0-9_]/.test(sql[end])) end += 1;
      const name = sql.slice(i, end);
      if (name.toUpperCase() === fnUpper && sql[end] === '(') {
        let depth = 0;
        let q = false;
        let closeIdx = -1;
        for (let j = end; j < sql.length; j += 1) {
          const c = sql[j];
          if (c === "'") {
            if (q && sql[j + 1] === "'") { j += 1; continue; }
            q = !q;
            continue;
          }
          if (q) continue;
          if (c === '(') depth += 1;
          else if (c === ')') {
            depth -= 1;
            if (depth === 0) { closeIdx = j; break; }
          }
        }
        if (closeIdx !== -1) {
          const rawInner = sql.slice(end + 1, closeIdx);
          const args = splitTopLevelArgs(rawInner).map((a) => rewriteSqlCall(a, fnUpper, handler));
          out += handler(args, name);
          i = closeIdx + 1;
          continue;
        }
      }
      out += name;
      i = end;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function translateSqlForPg(rawSql) {
  let sql = String(rawSql);

  sql = sql.replace(/datetime\(\s*'now'\s*,\s*'([+-][^']+)'\s*\)/gi, (_, offset) => `(NOW() + INTERVAL '${offset.replace(/^\+/, '')}')`);
  sql = sql.replace(/datetime\(\s*'now'\s*\)/gi, 'NOW()');
  sql = sql.replace(/date\(\s*'now'\s*\)/gi, "TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD')");
  sql = sql.replace(/\bdate\(([^()]+)\)/gi, "TO_CHAR(($1)::DATE, 'YYYY-MM-DD')");
  sql = sql.replace(/julianday\(\s*'now'\s*\)\s*-\s*julianday\(([^)]+)\)/gi, '(CURRENT_DATE - ($1)::DATE)');
  sql = sql.replace(/\bGROUP_CONCAT\(/gi, 'STRING_AGG(');
  sql = sql.replace(/\bLIKE\b/g, 'ILIKE');

  sql = rewriteSqlCall(sql, 'MAX', (args, orig) => (args.length > 1 ? `GREATEST(${args.join(',')})` : `${orig}(${args.join(',')})`));
  sql = rewriteSqlCall(sql, 'MIN', (args, orig) => (args.length > 1 ? `LEAST(${args.join(',')})` : `${orig}(${args.join(',')})`));
  sql = rewriteSqlCall(sql, 'ROUND', (args, orig) => (args.length === 2 ? `${orig}((${args[0].trim()})::NUMERIC, ${args[1].trim()})` : `${orig}(${args.join(',')})`));

  let insertIgnore = false;
  if (/^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(sql)) {
    insertIgnore = true;
    sql = sql.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i, 'INSERT INTO');
  }

  let paramIndex = 0;
  let out = '';
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += sql[i + 1];
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (ch === '?' && !inSingleQuote) {
      paramIndex += 1;
      out += `$${paramIndex}`;
    } else {
      out += ch;
    }
  }

  if (insertIgnore && !/\bON\s+CONFLICT\b/i.test(out)) {
    out = out.replace(/;?\s*$/, ' ON CONFLICT DO NOTHING');
  }

  const trimmed = out.trim();
  const isSingleStmt = !trimmed.replace(/;+\s*$/, '').includes(';');
  if (isSingleStmt && /^\s*INSERT\s+INTO\b/i.test(trimmed) && !/\bRETURNING\b/i.test(trimmed)) {
    out = out.replace(/;?\s*$/, ' RETURNING *');
  }

  return out;
}

function getPgExecutor() {
  return txStore.getStore()?.pgClient || getPgPool();
}

export async function execSql(sql) {
  if (isPostgres()) {
    await getPgExecutor().query(sql);
    return;
  }
  (await getSqliteDb()).exec(sql);
}

export async function queryAll(sql, params = []) {
  if (isPostgres()) {
    const res = await getPgExecutor().query(translateSqlForPg(sql), params);
    return res.rows;
  }
  return (await getSqliteDb()).prepare(sql).all(...params);
}

export async function queryOne(sql, params = []) {
  if (isPostgres()) {
    const res = await getPgExecutor().query(translateSqlForPg(sql), params);
    return res.rows[0] || null;
  }
  return (await getSqliteDb()).prepare(sql).get(...params) || null;
}

export async function runQuery(sql, params = []) {
  if (isPostgres()) {
    const res = await getPgExecutor().query(translateSqlForPg(sql), params);
    const firstRow = res.rows?.[0];
    return {
      changes: res.rowCount ?? 0,
      lastInsertRowid: firstRow && firstRow.id !== undefined ? Number(firstRow.id) : undefined,
    };
  }
  return (await getSqliteDb()).prepare(sql).run(...params);
}

export async function transaction(fn) {
  if (isPostgres()) {
    const existing = txStore.getStore();
    if (existing?.pgClient) {
      return await fn(existing.pgClient);
    }
    const client = await getPgPool().connect();
    try {
      await client.query('BEGIN');
      const result = await txStore.run({ pgClient: client }, () => fn(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const db = await getSqliteDb();
  const existing = txStore.getStore();
  if (existing?.sqliteActive) {
    return await fn(db);
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = await txStore.run({ sqliteActive: true }, () => fn(db));
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
