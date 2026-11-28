import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';

export const SESSION_COOKIE_NAME = 'ccms_session';

export function parseCookies(cookieHeader = '') {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isHttpsRequest(req) {
  return Boolean(
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ||
    process.env.COOKIE_SECURE === 'true'
  );
}

export function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role_name,
      staff_designation: user.staff_designation || null,
      tv: Number(user.token_version || 1),
      jti: crypto.randomUUID(),
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

const DESIGNATION_ALIASES = {
  account: ['account', 'finance', 'treasurer'],
  finance: ['finance', 'account', 'treasurer'],
  'finance controller': ['finance controller'],
  treasurer: ['treasurer'],
  admission: ['admission'],
  library: ['library'],
  hostel: ['hostel', 'welfare'],
  welfare: ['welfare', 'hostel'],
  sports: ['sports', 'physical director'],
  transport: ['transport', 'it administrator'],
  placement: ['placement', 'tpo'],
  hr: ['hr'],
  exam: ['exam', 'controller'],
  settings: ['it administrator', 'admin'],
};

/** Shared CSE helper for reading a user's normalized lowercase designation once. */
export function getEffectiveDesignation(user) {
  if (!user) return '';
  return String(user.staff_designation || user.staff_profile?.designation || '').toLowerCase();
}

function matchesStaffPattern(user, regex, { excludeCao = true } = {}) {
  if (!user) return false;
  const role = user.role || user.role_name;
  const desig = getEffectiveDesignation(user);
  if (role !== 'Staff' && role !== 'Management') return false;
  if (excludeCao && /chief administrative/.test(desig)) return false;
  return regex.test(desig);
}

export function matchesDesignation(userDesignation = '', allowedDesignations = []) {
  if (!allowedDesignations || allowedDesignations.length === 0) return true;
  const desig = String(userDesignation || '').toLowerCase();
  return allowedDesignations.some((key) => {
    const aliases = DESIGNATION_ALIASES[key.toLowerCase()] || [key.toLowerCase()];
    return aliases.some((a) => desig.includes(a));
  });
}

export function resolveDesignationKey(effectiveDesignation = '', roleName = '') {
  const desig = String(effectiveDesignation || '').toLowerCase();
  if (roleName === 'Management') {
    if (/treasurer/.test(desig)) return 'treasurer';
    return 'management_board';
  }
  if (/treasurer/.test(desig)) return 'treasurer';
  if (/finance\s*controller/.test(desig)) return 'finance_controller';
  if (/chief administrative/.test(desig)) return 'cao';
  if (/\bprincipal\b/.test(desig) && !/vice\s+principal/.test(desig)) return 'principal';
  if (/vice\s+principal/.test(desig)) return 'vice_principal';
  if (/dean.*academics/.test(desig)) return 'dean_academics';
  if (/dean.*research/.test(desig)) return 'dean_research';
  if (/dean.*student\s*affairs/.test(desig)) return 'dean_student_affairs';
  if (/controller\s*of\s*examinations|\bcoe\b/.test(desig)) return 'coe';
  if (/finance|account/.test(desig)) return 'finance_officer';
  if (/\bhr\b|placement|\btpo\b/.test(desig)) return 'hr_placement';
  if (/library/.test(desig)) return 'library_officer';
  if (/hostel|welfare/.test(desig)) return 'hostel_officer';
  if (/admission/.test(desig)) return 'admission_officer';
  if (/transport|it administrator/.test(desig)) return 'transport_officer';
  if (/physical\s*director/.test(desig)) return 'physical_director';
  return null;
}

/**
 * Hydrates normalized role, department scope, DB-backed permissions, and executive scope for a user.
 * Used identically by login and JWT authentication middleware to prevent drift.
 */
export async function buildUserContext(userRow, { includePermissions = true } = {}) {
  const student = await queryOne(
    `SELECT s.id, s.student_id, s.register_number, s.department_id, s.course_id, s.semester_number, s.section_id,
            d.code AS department_code, d.name AS department_name
     FROM students s
     LEFT JOIN departments d ON d.id = s.department_id
     WHERE s.user_id = ?`,
    [userRow.id]
  );

  const staff = await queryOne(
    `SELECT st.id, st.employee_id, st.department_id, st.staff_category, st.designation,
            d.code AS department_code, d.name AS department_name
     FROM staff st
     LEFT JOIN departments d ON d.id = st.department_id
     WHERE st.user_id = ?`,
    [userRow.id]
  );

  const hodDept = staff
    ? await queryOne('SELECT id, code, name FROM departments WHERE hod_staff_id = ?', [staff.id])
    : null;

  const effectiveDesignation = staff?.designation || userRow.staff_designation || '';
  const desigLower = String(effectiveDesignation).toLowerCase();
  const designationKey = resolveDesignationKey(effectiveDesignation, userRow.role_name);

  let permissions;
  if (includePermissions) {
    const rolePerms = (await queryAll(
      `SELECT p.code FROM permissions p
       JOIN role_permissions rp ON rp.permission_id = p.id
       WHERE rp.role_id = ?`,
      [userRow.role_id]
    )).map((p) => p.code);

    let desigPerms = [];
    if (designationKey) {
      try {
        desigPerms = (await queryAll(
          `SELECT p.code FROM permissions p
           JOIN designation_permissions dp ON dp.permission_id = p.id
           WHERE dp.designation_key = ?`,
          [designationKey]
        )).map((p) => p.code);
      } catch {
        // designation_permissions may not exist prior to migration 008
      }
    }
    permissions = Array.from(new Set([...rolePerms, ...desigPerms]));
  }

  const isVicePrincipal = /vice\s+principal/i.test(desigLower);
  const deanScope = /dean.*research/i.test(desigLower)
    ? 'research'
    : /dean.*student\s*affairs/i.test(desigLower)
    ? 'student_affairs'
    : /dean.*academics/i.test(desigLower)
    ? 'academics'
    : null;
  const isCoreManagement =
    userRow.role_name === 'Management' ||
    /chairman|secretary|managing director|treasurer/i.test(desigLower);
  // Institution Leaders exclude Deans & Vice Principal from blanket operational bypasses
  const isInstitutionLeader =
    userRow.role_name === 'Admin' ||
    isCoreManagement ||
    (/\bprincipal\b/i.test(desigLower) && !isVicePrincipal) ||
    (userRow.role_name === 'Staff' && /chief administrative/i.test(desigLower));

  const guardianLinks = userRow.role_name === 'Parent'
    ? (await queryAll('SELECT student_id FROM student_guardians WHERE parent_user_id = ?', [userRow.id])).map((g) => g.student_id)
    : [];

  const departmentId = student?.department_id || hodDept?.id || staff?.department_id || null;
  const departmentCode = student?.department_code || hodDept?.code || staff?.department_code || null;
  const departmentName = student?.department_name || hodDept?.name || staff?.department_name || null;

  return {
    id: userRow.id,
    username: userRow.username,
    email: userRow.email,
    full_name: userRow.full_name,
    role_id: userRow.role_id,
    role_name: userRow.role_name,
    role: userRow.role_name,
    staff_designation: userRow.staff_designation,
    designation_key: designationKey,
    avatar_url: userRow.avatar_url,
    is_active: userRow.is_active,
    must_change_password: Boolean(userRow.must_change_password),
    ...(permissions ? { permissions } : {}),
    student_id: student?.id || null,
    student_profile: student || null,
    staff_id: staff?.id || null,
    staff_profile: staff || null,
    department_id: departmentId,
    department_code: departmentCode,
    department_name: departmentName,
    is_hod: Boolean(hodDept) || desigLower.startsWith('hod'),
    is_coe: userRow.role_name === 'Staff' && /controller\s*of\s*examinations|\bcoe\b/.test(desigLower),
    is_principal: /\bprincipal\b/i.test(desigLower) && !isVicePrincipal,
    is_vice_principal: isVicePrincipal,
    dean_scope: deanScope,
    is_cao: userRow.role_name === 'Staff' && /chief administrative/i.test(desigLower),
    is_finance_controller: /finance\s*controller/i.test(desigLower),
    is_treasurer: /treasurer/i.test(desigLower),
    is_core_management: isCoreManagement,
    is_parent: userRow.role_name === 'Parent',
    parent_student_ids: guardianLinks,
    is_institution_leader: isInstitutionLeader,
  };
}

export async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const bearerToken = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME] || null;
  const token = bearerToken || cookieToken;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }

  try {
    if (decoded.jti) {
      try {
        if (await queryOne('SELECT jti FROM revoked_tokens WHERE jti = ?', [decoded.jti])) {
          return res.status(401).json({ error: 'Session has been logged out. Please sign in again.' });
        }
      } catch {
        // revoked_tokens may not exist prior to migration 009
      }
    }
    const user = await queryOne(
      `SELECT u.id, u.username, u.email, u.full_name, u.role_id, u.staff_designation, u.avatar_url,
              u.is_active, u.must_change_password, u.token_version, r.name AS role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`,
      [decoded.id]
    );

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'User account is inactive or missing' });
    }

    if (decoded.tv !== undefined && Number(decoded.tv) !== Number(user.token_version || 1)) {
      return res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
    }

    req.authJti = decoded.jti || null;
    req.user = await buildUserContext(user, { includePermissions: true });

    if (
      req.user.must_change_password &&
      !['/api/auth/me', '/api/auth/logout', '/api/auth/change-password'].includes(req.originalUrl.split('?')[0])
    ) {
      return res.status(403).json({
        error: 'Password change required before accessing ERP modules.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
    }

    next();
  } catch (err) {
    console.error('[auth] Session context resolution failed:', err.message);
    return res.status(500).json({ error: 'Authentication service error' });
  }
}

/**
 * Resolves the effective department scope for a request.
 * - Admin / Institution Leaders / Central Staff can view all departments or filter by requestedDeptId.
 * - Department Faculty/HODs and Students are locked to their assigned department_id (never auto-promoted to global).
 */
export function resolveDepartmentScope(user, requestedDeptId) {
  const requested = requestedDeptId ? Number(requestedDeptId) : null;
  if (!user) return { isGlobal: false, departmentId: null };

  if (user.role === 'Admin' || user.is_institution_leader || user.role === 'Staff' || user.role === 'Management' || user.dean_scope || user.is_vice_principal) {
    return { isGlobal: true, departmentId: requested || null };
  }

  // Faculty (including HODs) & Students are strictly scoped and never promoted to global scope
  if (user.department_id) {
    return { isGlobal: false, departmentId: user.department_id };
  }

  if (user.role === 'Student' || user.role === 'Parent') {
    return { isGlobal: false, departmentId: 0 };
  }

  return { isGlobal: false, departmentId: requested || null };
}

export function isCOE(user) {
  return matchesStaffPattern(user, /controller\s*of\s*examinations|\bcoe\b/, { excludeCao: false });
}

export function isPrincipal(user) {
  if (!user) return false;
  const desig = getEffectiveDesignation(user);
  return /\bprincipal\b/.test(desig) && !/vice\s+principal/.test(desig);
}

export function isFinanceOfficer(user) {
  return matchesStaffPattern(user, /finance|account|treasurer/);
}

export function isFinanceController(user) {
  return matchesStaffPattern(user, /finance\s*controller/);
}

export function isTreasurer(user) {
  return Boolean(user && /treasurer/.test(getEffectiveDesignation(user)));
}

export function isCoreManagement(user) {
  return Boolean(user && (user.role === 'Management' || user.is_core_management));
}

export function isLibraryOfficer(user) {
  return matchesStaffPattern(user, /library/);
}

export function isHrPlacementOfficer(user) {
  return matchesStaffPattern(user, /\bhr\b|placement|\btpo\b/);
}

export function isHostelOfficer(user) {
  return matchesStaffPattern(user, /hostel|welfare/);
}

export function isChiefAdmin(user) {
  return matchesStaffPattern(user, /chief administrative/, { excludeCao: false });
}

export function authorizeAdminOrCao(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  if (req.user.role === 'Admin' || isChiefAdmin(req.user)) return next();
  return res.status(403).json({ error: 'Access denied: Admin or Chief Administrative Officer role required' });
}

export function isPhysicalDirector(user) {
  return /physical\s*director/.test(getEffectiveDesignation(user));
}

export function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (req.user.role === 'Admin') return next();
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied for your role' });
    }
    next();
  };
}

const DESIGNATION_TO_PERM = {
  account: 'fees.manage',
  finance: 'fees.manage',
  'finance controller': 'payroll.approve',
  treasurer: 'procurement.approve',
  admission: 'admissions.manage',
  library: 'library.manage',
  hostel: 'hostel.manage',
  welfare: 'hostel.manage',
  transport: 'transport.manage',
  placement: 'placements.manage',
  hr: 'staff.manage',
  exam: 'exams.manage',
};

/** DB-backed permission enforcement guard (checks role_permissions + designation_permissions). */
export function authorizePermission(...requiredCodes) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (req.user.role === 'Admin') return next();
    const userPerms = new Set(req.user.permissions || []);
    if (requiredCodes.some((code) => userPerms.has(code))) {
      return next();
    }
    return res.status(403).json({ error: `Missing required permission: ${requiredCodes.join(' or ')}` });
  };
}

export function authorizeStaffOrRoles(allowedDesignations = [], extraRoles = [], { allowInstitutionLeaders = true } = {}) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (req.user.role === 'Admin') return next();
    if (allowInstitutionLeaders && req.user.is_institution_leader) return next();
    if (extraRoles.includes(req.user.role)) return next();

    // Check live DB-backed permissions mapped from designation profiles first
    const userPerms = new Set(req.user.permissions || []);
    if (allowedDesignations.length > 0 && req.user.designation_key) {
      const hasMappedDbPerm = allowedDesignations.some((d) => {
        const permCode = DESIGNATION_TO_PERM[String(d).toLowerCase()];
        return permCode && userPerms.has(permCode);
      });
      if (hasMappedDbPerm) return next();
    }

    if (req.user.role === 'Staff' && matchesDesignation(req.user.staff_designation, allowedDesignations)) {
      return next();
    }
    return res.status(403).json({ error: 'Insufficient module permissions' });
  };
}

export function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && env.corsOrigins.length > 0 && !env.corsOrigins.includes(origin) && env.nodeEnv !== 'test') {
    return res.status(403).json({ error: 'CSRF origin check failed' });
  }
  const cookies = parseCookies(req.headers.cookie);
  const usesCookieAuth = Boolean(cookies[SESSION_COOKIE_NAME]) && !req.headers.authorization;
  if (usesCookieAuth && env.nodeEnv !== 'test' && req.headers['x-requested-with'] !== 'CampusConnect') {
    return res.status(403).json({ error: 'Missing required CSRF verification header' });
  }
  next();
}

export async function logAudit(req, action, moduleName, entityId = null, details = '') {
  try {
    const prev = (await queryOne('SELECT row_hash FROM audit_logs ORDER BY id DESC LIMIT 1'))?.row_hash || 'GENESIS';
    const userId = req.user?.id || null;
    const username = req.user?.username || 'system';
    const entId = entityId ? String(entityId) : null;
    const detailStr = typeof details === 'string' ? details : JSON.stringify(details);
    const ipAddr = req.ip || '127.0.0.1';
    const rowHash = crypto
      .createHash('sha256')
      .update(`${prev}|${userId || ''}|${username}|${action}|${moduleName}|${entId || ''}|${detailStr}|${ipAddr}`)
      .digest('hex');

    await runQuery(
      `INSERT INTO audit_logs (user_id, username, action, module, entity_id, details, ip_address, prev_hash, row_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, username, action, moduleName, entId, detailStr, ipAddr, prev, rowHash]
    );
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err.message);
  }
}

export async function createNotification({ userId = null, roleTarget = null, title, message, category = 'General', link = null }) {
  try {
    await runQuery(
      `INSERT INTO notifications (user_id, role_target, title, message, category, link)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, roleTarget, title, message, category, link]
    );
  } catch (err) {
    console.error('[notify] Failed:', err.message);
  }
}

function toLocalDateString(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Returns today and yesterday (YYYY-MM-DD in server local time) for 2-day attendance edit enforcement. */
export function getTwoDayWindow() {
  const now = new Date();
  const todayStr = toLocalDateString(now);
  const yesterdayStr = toLocalDateString(new Date(now.getTime() - 86400000));
  return {
    todayStr,
    yesterdayStr,
    isAllowed: (dateStr) => dateStr === todayStr || dateStr === yesterdayStr,
  };
}
