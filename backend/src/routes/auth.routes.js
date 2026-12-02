import crypto from 'crypto';
import { createAsyncRouter } from '../utils/asyncRouter.js';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { queryOne, runQuery } from '../db/connection.js';
import { authenticate, buildUserContext, isHttpsRequest, logAudit, SESSION_COOKIE_NAME, signToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = createAsyncRouter();

function buildCookieOptions(req, { includeMaxAge = true, remember = true } = {}) {
  const isHttps = isHttpsRequest(req);
  const sameSite = env.cookieSameSite || (isHttps && env.nodeEnv === 'production' ? 'none' : 'strict');
  return {
    httpOnly: true,
    sameSite,
    secure: isHttps || sameSite === 'none',
    path: '/',
    ...(includeMaxAge && remember ? { maxAge: 24 * 60 * 60 * 1000 } : {}),
  };
}

function isStrongPassword(pw = '') {
  const s = String(pw);
  return s.length >= 8 && /[A-Za-z]/.test(s) && /\d/.test(s) && s !== 'Campus@123';
}

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many login attempts. Please wait 15 minutes and try again.',
});

const resetLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password reset attempts. Please try again later.',
});

router.post('/login', loginLimiter, async (req, res) => {
  const { identifier, password, remember = true } = req.body || {};
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Email/username and password are required' });
  }

  const user = await queryOne(
    `SELECT u.*, r.name AS role_name
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE LOWER(u.email) = LOWER(?) OR LOWER(u.username) = LOWER(?)`,
    [String(identifier).trim(), String(identifier).trim()]
  );

  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials. Please check your email/username and password.' });
  }

  if (!user.is_active) {
    return res.status(403).json({ error: 'Account is deactivated. Contact the administrator.' });
  }

  await runQuery("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", [user.id]);
  const token = signToken(user);
  const contextUser = await buildUserContext(user, { includePermissions: true });

  res.cookie(SESSION_COOKIE_NAME, token, buildCookieOptions(req, { includeMaxAge: true, remember }));

  req.user = { id: user.id, username: user.username };
  await logAudit(req, 'LOGIN', 'Auth', user.id, `Role: ${user.role_name}`);

  res.json({
    token,
    user: {
      id: contextUser.id,
      username: contextUser.username,
      email: contextUser.email,
      full_name: contextUser.full_name,
      role: contextUser.role,
      staff_designation: contextUser.staff_designation,
      designation_key: contextUser.designation_key,
      permissions: contextUser.permissions,
      avatar_url: contextUser.avatar_url,
      must_change_password: contextUser.must_change_password,
      student_id: contextUser.student_id,
      student_profile: contextUser.student_profile,
      staff_id: contextUser.staff_id,
      staff_profile: contextUser.staff_profile,
      department_id: contextUser.department_id,
      department_code: contextUser.department_code,
      department_name: contextUser.department_name,
      is_hod: contextUser.is_hod,
      is_coe: contextUser.is_coe,
      is_principal: contextUser.is_principal,
      is_vice_principal: contextUser.is_vice_principal,
      dean_scope: contextUser.dean_scope,
      is_cao: contextUser.is_cao,
      is_finance_controller: contextUser.is_finance_controller,
      is_treasurer: contextUser.is_treasurer,
      is_core_management: contextUser.is_core_management,
      is_parent: contextUser.is_parent,
      parent_student_ids: contextUser.parent_student_ids,
      is_institution_leader: contextUser.is_institution_leader,
    },
  });
});

router.get('/me', authenticate, async (req, res) => {
  res.json({ user: req.user });
});

router.post('/logout', authenticate, async (req, res) => {
  if (req.authJti) {
    await runQuery('INSERT OR IGNORE INTO revoked_tokens (jti) VALUES (?)', [req.authJti]);
  }
  await logAudit(req, 'LOGOUT', 'Auth', req.user.id, 'User logged out and token revoked');
  res.clearCookie(SESSION_COOKIE_NAME, buildCookieOptions(req, { includeMaxAge: false }));
  res.json({ message: 'Logged out successfully' });
});

router.post('/forgot-password', resetLimiter, async (req, res) => {
  const { email } = req.body || {};
  if (!email) return res.status(400).json({ error: 'Email is required' });
  const user = await queryOne('SELECT id, username, email FROM users WHERE LOWER(email) = LOWER(?) AND is_active = 1', [String(email).trim()]);
  let devResetToken;
  if (user) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await runQuery("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL", [user.id]);
    await runQuery(
      "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+30 minutes'))",
      [user.id, tokenHash]
    );
    await logAudit({ user, ip: req.ip }, 'PASSWORD_RESET_REQUEST', 'Auth', user.id, `Time-bound reset token issued for ${user.email}`);
    if (process.env.NODE_ENV === 'development' && process.env.ALLOW_DEV_RESET_TOKEN === 'true') {
      devResetToken = rawToken;
    }
  }
  res.json({
    message: 'If the account exists, a time-bound password reset token has been generated.',
    ...(devResetToken ? { devResetToken } : {}),
  });
});

router.post('/reset-password', resetLimiter, async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (!token || !isStrongPassword(newPassword)) {
    return res.status(400).json({ error: 'Valid reset token and strong password (min 8 chars with letters & digits, non-default) are required' });
  }
  const tokenHash = crypto.createHash('sha256').update(String(token).trim()).digest('hex');
  const row = await queryOne(
    "SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')",
    [tokenHash]
  );
  if (!row) {
    return res.status(400).json({ error: 'Invalid or expired reset token' });
  }
  const newHash = bcrypt.hashSync(String(newPassword), 10);
  await runQuery(
    "UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?",
    [newHash, row.user_id]
  );
  await runQuery("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?", [row.id]);
  await logAudit({ user: { id: row.user_id, username: `user#${row.user_id}` }, ip: req.ip }, 'RESET_PASSWORD', 'Auth', row.user_id, 'Password reset via token');
  res.json({ message: 'Password reset completed. Please sign in with your new password.' });
});

router.post('/change-password', authenticate, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ error: 'Valid current password and new password (min 8 chars with letters and numbers) are required' });
  }
  if (!isStrongPassword(newPassword)) {
    return res.status(400).json({ error: 'New password must be at least 8 characters, include letters and numbers, and cannot be the default password' });
  }
  const user = await queryOne('SELECT * FROM users WHERE id = ?', [req.user.id]);
  if (!bcrypt.compareSync(String(currentPassword), user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  const newHash = bcrypt.hashSync(String(newPassword), 10);
  await runQuery(
    "UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?",
    [newHash, req.user.id]
  );
  const refreshed = await queryOne(
    'SELECT u.*, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?',
    [req.user.id]
  );
  const nextToken = signToken(refreshed);
  res.cookie(SESSION_COOKIE_NAME, nextToken, buildCookieOptions(req, { includeMaxAge: true, remember: true }));
  await logAudit(req, 'CHANGE_PASSWORD', 'Auth', req.user.id, 'User changed password and rotated session');
  res.json({ message: 'Password updated successfully', must_change_password: false, token: nextToken });
});

export default router;
