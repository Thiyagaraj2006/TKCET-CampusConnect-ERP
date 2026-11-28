import { createAsyncRouter } from '../utils/asyncRouter.js';
import crypto from 'crypto';
import { queryAll, queryOne } from '../db/connection.js';
import { authenticate, authorizeRoles, isCoreManagement, isFinanceController } from '../middleware/auth.js';
import { parsePagination } from '../middleware/validate.js';

const router = createAsyncRouter();

const canViewAuditLogs = (user) =>
  Boolean(user && (user.role === 'Admin' || user.is_cao || isCoreManagement(user) || isFinanceController(user)));

router.get('/', authenticate, authorizeRoles('Admin', 'Staff', 'Management'), async (req, res) => {
  if (!canViewAuditLogs(req.user)) {
    return res.status(403).json({ error: 'Audit Logs are restricted to Admin, CAO, Finance Controller, and Management' });
  }

  const { module: mod = '', search = '', action = '' } = req.query;
  const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });
  const where = ['1=1'];
  const params = [];
  if (mod) { where.push('module = ?'); params.push(mod); }
  if (action) { where.push('action LIKE ?'); params.push(`%${action.trim()}%`); }
  if (search) {
    const l = `%${search.trim()}%`;
    where.push('(username LIKE ? OR action LIKE ? OR module LIKE ? OR details LIKE ? OR entity_id LIKE ?)');
    params.push(l, l, l, l, l);
  }

  const total = (await queryOne(`SELECT COUNT(*) AS cnt FROM audit_logs WHERE ${where.join(' AND ')}`, params))?.cnt || 0;
  const data = await queryAll(
    `SELECT * FROM audit_logs WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const modules = (await queryAll('SELECT DISTINCT module FROM audit_logs ORDER BY module ASC')).map((m) => m.module);

  res.json({ data, modules, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.get('/verify-chain', authenticate, authorizeRoles('Admin', 'Management', 'Staff'), async (req, res) => {
  if (!canViewAuditLogs(req.user)) {
    return res.status(403).json({ error: 'Audit verification is restricted' });
  }
  const hashedRows = await queryAll('SELECT * FROM audit_logs WHERE row_hash IS NOT NULL ORDER BY id ASC');
  let valid = true;
  let brokenId = null;

  for (let i = 0; i < hashedRows.length; i++) {
    const r = hashedRows[i];
    if (i > 0 && r.prev_hash !== hashedRows[i - 1].row_hash) {
      valid = false;
      brokenId = r.id;
      break;
    }
    const recomputed = crypto
      .createHash('sha256')
      .update(`${r.prev_hash}|${r.user_id || ''}|${r.username || 'system'}|${r.action}|${r.module}|${r.entity_id || ''}|${r.details || ''}|${r.ip_address || '127.0.0.1'}`)
      .digest('hex');
    if (recomputed !== r.row_hash) {
      valid = false;
      brokenId = r.id;
      break;
    }
  }

  res.json({ valid, verifiedCount: hashedRows.length, brokenId });
});

export default router;
