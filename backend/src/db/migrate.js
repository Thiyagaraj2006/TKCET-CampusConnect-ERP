import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';
import { execSql, isPostgres, queryAll, runQuery, transaction } from './connection.js';

export async function runMigrations() {
  if (isPostgres()) {
    await execSql(`
      CREATE TABLE IF NOT EXISTS migrations (
        id BIGSERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const files = fs
      .readdirSync(env.pgMigrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const applied = new Set((await queryAll('SELECT name FROM migrations')).map((r) => r.name));
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(env.pgMigrationsDir, file), 'utf8');
      await transaction(async () => {
        await execSql(sql);
        await runQuery('INSERT INTO migrations (name) VALUES (?)', [file]);
      });
      console.log(`[migrate:pg] Applied ${file}`);
    }
    return;
  }

  await execSql(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const files = fs
    .readdirSync(env.migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied = new Set((await queryAll('SELECT name FROM migrations')).map((r) => r.name));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(env.migrationsDir, file), 'utf8');
    // Migrations that toggle PRAGMA foreign_keys must execute outside an open transaction in SQLite
    if (/PRAGMA\s+foreign_keys/i.test(sql)) {
      await execSql(sql);
      await runQuery('INSERT INTO migrations (name) VALUES (?)', [file]);
    } else {
      await transaction(async () => {
        await execSql(sql);
        await runQuery('INSERT INTO migrations (name) VALUES (?)', [file]);
      });
    }
    console.log(`[migrate] Applied ${file}`);
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runMigrations()
    .then(() => {
      console.log('[migrate] All migrations up to date.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[migrate] Failed:', err);
      process.exit(1);
    });
}
