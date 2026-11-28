import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { translateSqlForPg } from '../src/db/connection.js';

describe('PostgreSQL / Supabase Compatibility & Production Schema Suite', () => {
  it('translates ? placeholders, date/datetime, INSERT OR IGNORE, GROUP_CONCAT, LIKE, and RETURNING cleanly', () => {
    const ins = translateSqlForPg('INSERT OR IGNORE INTO revoked_tokens (jti) VALUES (?)');
    assert.equal(ins, 'INSERT INTO revoked_tokens (jti) VALUES ($1) ON CONFLICT DO NOTHING RETURNING *');

    const sel = translateSqlForPg("SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND name LIKE ? AND expires_at > datetime('now')");
    assert.equal(sel, 'SELECT * FROM users WHERE LOWER(email) = LOWER($1) AND name ILIKE $2 AND expires_at > NOW()');

    const reset = translateSqlForPg("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+30 minutes'))");
    assert.equal(
      reset,
      "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, (NOW() + INTERVAL '30 minutes')) RETURNING *"
    );

    const dateCmp = translateSqlForPg("SELECT COALESCE(SUM(amount), 0) AS amt FROM payments WHERE date(payment_date) = date('now')");
    assert.equal(
      dateCmp,
      "SELECT COALESCE(SUM(amount), 0) AS amt FROM payments WHERE TO_CHAR((payment_date)::DATE, 'YYYY-MM-DD') = TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD')"
    );

    const agg = translateSqlForPg("SELECT GROUP_CONCAT(tr.title, '; ') FROM tournaments tr WHERE tr.title LIKE '%?'");
    assert.equal(agg, "SELECT STRING_AGG(tr.title, '; ') FROM tournaments tr WHERE tr.title ILIKE '%?'");

    const math = translateSqlForPg(
      "SELECT ROUND(100.0 * SUM(a.cnt) / MAX(1, COUNT(*)), 1), MAX(0, CAST(julianday('now') - julianday(bt.due_date) AS INTEGER)), MIN(quantity, available_copies + 1) FROM tbl"
    );
    assert.equal(
      math,
      'SELECT ROUND((100.0 * SUM(a.cnt) / GREATEST(1, COUNT(*)))::NUMERIC, 1), GREATEST(0, CAST((CURRENT_DATE - (bt.due_date)::DATE) AS INTEGER)), LEAST(quantity, available_copies + 1) FROM tbl'
    );
  });

  it('ships complete PostgreSQL/Supabase schema matching all core ERP tables', () => {
    const schemaPath = path.resolve('..', 'database/postgresql/001_enterprise_schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    for (const table of [
      'users', 'departments', 'courses', 'subjects', 'students', 'staff',
      'admissions', 'attendance', 'fee_structures', 'scholarships', 'student_fees', 'payments',
      'fee_concessions', 'fee_refunds', 'exams', 'marks', 'results', 'books', 'hostels',
      'buses', 'routes', 'transport_assignments', 'sports', 'companies', 'jobs',
      'payroll', 'certificates', 'timetables', 'assignments', 'purchase_requests',
      'vendor_invoices', 'job_requisitions', 'research_projects', 'student_grievances',
      'file_uploads', 'designation_permissions', 'audit_logs',
    ]) {
      assert.ok(schemaSql.includes(`CREATE TABLE IF NOT EXISTS ${table} `), `Missing PG table ${table}`);
    }
  });
});
