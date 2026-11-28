import { createAsyncRouter } from '../utils/asyncRouter.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import bcrypt from 'bcryptjs';
import { execSql, isPostgres, queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, authorizeAdminOrCao, authorizeRoles, isChiefAdmin, logAudit } from '../middleware/auth.js';

const router = createAsyncRouter();

router.get('/', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const settings = await queryOne('SELECT * FROM college_settings WHERE id = 1');
  if (req.user.role !== 'Admin' && !isChiefAdmin(req.user)) {
    return res.json({ settings });
  }

  const users = await queryAll(
    `SELECT u.id, u.username, u.email, u.full_name, u.role_id, r.name AS role_name, u.staff_designation, u.is_active, u.must_change_password, u.last_login_at
     FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.id ASC LIMIT 100`
  );
  const roles = await queryAll('SELECT * FROM roles');
  const permissions = await queryAll('SELECT * FROM permissions ORDER BY module ASC, code ASC');
  const rolePermissions = await queryAll('SELECT * FROM role_permissions');
  let designationPermissions = [];
  let designationKeys = [];
  try {
    designationPermissions = await queryAll('SELECT * FROM designation_permissions');
    designationKeys = (await queryAll('SELECT DISTINCT designation_key FROM designation_permissions ORDER BY designation_key ASC')).map((d) => d.designation_key);
  } catch {}
  const auditLogs = await queryAll('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50');

  res.json({ settings, users, roles, permissions, rolePermissions, designationPermissions, designationKeys, auditLogs });
});

router.put('/rbac', authenticate, authorizeRoles('Admin'), async (req, res) => {
  const { targetType, targetId, permissionId, enabled } = req.body || {};
  if (!['role', 'designation'].includes(targetType) || !targetId || !permissionId) {
    return res.status(400).json({ error: 'targetType (role|designation), targetId, and permissionId are required' });
  }
  if (targetType === 'role') {
    if (enabled) {
      await runQuery('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [Number(targetId), Number(permissionId)]);
    } else {
      await runQuery('DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?', [Number(targetId), Number(permissionId)]);
    }
  } else {
    if (enabled) {
      await runQuery('INSERT OR IGNORE INTO designation_permissions (designation_key, permission_id) VALUES (?, ?)', [String(targetId), Number(permissionId)]);
    } else {
      await runQuery('DELETE FROM designation_permissions WHERE designation_key = ? AND permission_id = ?', [String(targetId), Number(permissionId)]);
    }
  }
  await logAudit(req, 'UPDATE_RBAC_PERMISSION', 'Settings', String(targetId), `${targetType} perm=${permissionId} enabled=${Boolean(enabled)}`);
  res.json({ message: 'DB permission updated cleanly' });
});

router.put('/college', authenticate, authorizeAdminOrCao, async (req, res) => {
  const b = req.body || {};
  const ex = await queryOne('SELECT * FROM college_settings WHERE id = 1');
  await runQuery(
    `UPDATE college_settings SET
      college_name=?, short_name=?, tagline=?, address=?, phone=?, email=?, website=?, logo_url=?,
      attendance_min_percentage=?, late_fee_per_day=?, library_fine_per_day=?, library_max_days=?,
      grading_rules_json=?, tax_percentage=?, updated_at=datetime('now')
     WHERE id = 1`,
    [
      b.college_name ?? ex.college_name,
      b.short_name ?? ex.short_name,
      b.tagline ?? ex.tagline,
      b.address ?? ex.address,
      b.phone ?? ex.phone,
      b.email ?? ex.email,
      b.website ?? ex.website,
      b.logo_url ?? ex.logo_url,
      Number(b.attendance_min_percentage ?? ex.attendance_min_percentage),
      Number(b.late_fee_per_day ?? ex.late_fee_per_day),
      Number(b.library_fine_per_day ?? ex.library_fine_per_day),
      Number(b.library_max_days ?? ex.library_max_days),
      typeof b.grading_rules_json === 'string' ? b.grading_rules_json : JSON.stringify(b.grading_rules_json || JSON.parse(ex.grading_rules_json)),
      Number(b.tax_percentage ?? ex.tax_percentage),
    ]
  );
  await logAudit(req, 'UPDATE_SETTINGS', 'Settings', 1, 'Updated college configuration');
  res.json({ settings: await queryOne('SELECT * FROM college_settings WHERE id = 1') });
});

router.patch('/users/:id/toggle', authenticate, authorizeAdminOrCao, async (req, res) => {
  const user = await queryOne('SELECT id, is_active, username FROM users WHERE id = ?', [req.params.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const next = user.is_active ? 0 : 1;
  await runQuery("UPDATE users SET is_active = ?, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?", [next, user.id]);
  await logAudit(req, 'TOGGLE_USER', 'Settings', user.id, `${user.username} active=${next}`);
  res.json({ is_active: next });
});

router.post('/users/:id/reset-password', authenticate, authorizeAdminOrCao, async (req, res) => {
  const newPass = String(req.body?.newPassword || 'Campus@123');
  if (newPass.length < 8) {
    return res.status(400).json({ error: 'Temporary password must be at least 8 characters' });
  }
  const hash = bcrypt.hashSync(newPass, 10);
  const result = await runQuery(
    "UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?",
    [hash, req.params.id]
  );
  if (result.changes === 0) return res.status(404).json({ error: 'User not found' });
  await logAudit(req, 'ADMIN_RESET_PASSWORD', 'Settings', req.params.id, 'Temporary password reset by Admin');
  res.json({ message: 'Password reset successfully. User will be required to change it on next login.' });
});

router.get('/backup', authenticate, authorizeAdminOrCao, async (req, res) => {
  const tableRows = isPostgres()
    ? await queryAll("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")
    : await queryAll("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const tables = tableRows.map((t) => t.name);

  const backup = {
    exported_at: new Date().toISOString(),
    schema_tables: tables.length,
    tables: {},
  };

  for (const table of tables) {
    const rows = await queryAll(`SELECT * FROM "${table}"`);
    if (table === 'users') {
      backup.tables[table] = rows.map((u) => {
        const safe = { ...u };
        delete safe.password_hash;
        return safe;
      });
    } else if (table === 'password_reset_tokens') {
      backup.tables[table] = [];
    } else {
      backup.tables[table] = rows;
    }
  }

  await logAudit(req, 'EXPORT_BACKUP', 'Settings', 'backup-json', `Downloaded full JSON backup (${tables.length} tables)`);
  res.setHeader('Content-Disposition', 'attachment; filename="campusconnect-backup.json"');
  res.json(backup);
});

router.get('/backup/sqlite', authenticate, authorizeRoles('Admin'), async (req, res) => {
  if (isPostgres()) {
    return res.status(400).json({ error: 'SQLite binary snapshot is only available when DB_CLIENT=sqlite; use JSON backup on PostgreSQL.' });
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccms-backup-'));
  const snapshotPath = path.join(tmpDir, `campusconnect-${Date.now()}.sqlite`);

  try {
    const { DatabaseSync } = await import('node:sqlite');
    const escapedPath = snapshotPath.replace(/'/g, "''");
    await execSql(`VACUUM INTO '${escapedPath}';`);
    const snapDb = new DatabaseSync(snapshotPath);
    try {
      snapDb.exec("UPDATE users SET password_hash = '[REDACTED]'; DELETE FROM password_reset_tokens;");
    } finally {
      snapDb.close();
    }
    await logAudit(req, 'EXPORT_BACKUP_SQLITE', 'Settings', 'backup-sqlite', 'Downloaded sanitized SQLite snapshot');
    return res.download(snapshotPath, 'campusconnect-snapshot.sqlite', () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
  } catch {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    return res.status(500).json({ error: 'Failed to create SQLite snapshot' });
  }
});

export default router;
