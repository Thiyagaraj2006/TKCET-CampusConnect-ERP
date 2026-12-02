import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DB_CLIENT = 'sqlite';
const tmpDb = path.join(os.tmpdir(), `cc-refund-conc-${Date.now()}.db`);
process.env.SQLITE_PATH = tmpDb;

const { execSql, queryOne, runQuery, transaction, closeDb } = await import('../src/db/connection.js');

test('Concurrent refund requests and approvals cannot exceed original payment amount', async () => {
  await execSql(`
    CREATE TABLE payments (id INTEGER PRIMARY KEY AUTOINCREMENT, student_id INTEGER, student_fee_id INTEGER, amount REAL);
    CREATE TABLE fee_refunds (id INTEGER PRIMARY KEY AUTOINCREMENT, payment_id INTEGER, student_id INTEGER, amount REAL, status TEXT DEFAULT 'Pending');
    INSERT INTO payments (student_id, student_fee_id, amount) VALUES (1, 1, 1000);
  `);

  const createRefund = async (amt) => transaction(async () => {
    const p = await queryOne('SELECT * FROM payments WHERE id = 1');
    const sum = await queryOne("SELECT COALESCE(SUM(amount), 0) AS total FROM fee_refunds WHERE payment_id = 1 AND status != 'Rejected'");
    if (Number(sum.total) + amt > Number(p.amount)) {
      throw new Error('Cumulative refund amount exceeds original payment amount');
    }
    const ins = await runQuery('INSERT INTO fee_refunds (payment_id, student_id, amount, status) VALUES (1, 1, ?, ?)', [amt, 'Pending']);
    return ins.lastInsertRowid;
  });

  // 1. Two concurrent 600-rupee refund requests on a 1000-rupee payment: only 1 can succeed
  const results = await Promise.allSettled([createRefund(600), createRefund(600)]);
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);

  // 2. Duplicate/concurrent processing of an Approved refund: only 1 can transition Approved -> Processed
  const rId = fulfilled[0].value;
  await runQuery("UPDATE fee_refunds SET status = 'Approved' WHERE id = ?", [rId]);
  const processRefund = async () => transaction(async () => {
    const upd = await runQuery("UPDATE fee_refunds SET status = 'Processed' WHERE id = ? AND status = 'Approved'", [rId]);
    if (!upd.changes) throw new Error('Duplicate processing prevented');
    return true;
  });
  const procResults = await Promise.allSettled([processRefund(), processRefund()]);
  assert.equal(procResults.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(procResults.filter((r) => r.status === 'rejected').length, 1);

  await closeDb();
  try { fs.unlinkSync(tmpDb); } catch {}
});
