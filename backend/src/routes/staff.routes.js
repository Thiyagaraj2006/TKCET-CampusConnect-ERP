import { createAsyncRouter } from '../utils/asyncRouter.js';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeAdminOrCao, authorizeRoles, getTwoDayWindow, isPrincipal, logAudit, matchesDesignation, resolveDepartmentScope } from '../middleware/auth.js';
import { safeClientError } from '../middleware/validate.js';

const router = createAsyncRouter();

function canViewStaffComp(user, rowDepartmentId) {
  if (!user) return false;
  if (user.role === 'Admin' || user.is_institution_leader) return true;
  if (user.role === 'Staff' && matchesDesignation(user.staff_designation, ['HR', 'Account', 'Finance'])) return true;
  if (user.role === 'Faculty' && user.is_hod && user.department_id && rowDepartmentId === user.department_id) return true;
  return false;
}

function canMarkCentralStaffAttendance(user) {
  if (!user) return false;
  if (user.role === 'Admin' || isPrincipal(user)) return true;
  if (user.role === 'Staff' && matchesDesignation(user.staff_designation, ['HR', 'Chief Administrative'])) return true;
  return false;
}

const VALID_ATTENDANCE_STATUSES = new Set(['Present', 'Absent', 'Late', 'Leave']);

router.get('/', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const { search = '', category = '', department_id = '', status = '' } = req.query;
  const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
  const pageNum = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.limit) || 25));

  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ['1=1'];
  const params = [];
  if (search) {
    const l = `%${search}%`;
    where.push('(s.full_name LIKE ? OR s.employee_id LIKE ? OR s.designation LIKE ? OR s.email LIKE ?)');
    params.push(l, l, l, l);
  }
  if (category) { where.push('s.staff_category = ?'); params.push(category); }
  if (scope.departmentId) { where.push('s.department_id = ?'); params.push(scope.departmentId); }
  if (status) { where.push('s.status = ?'); params.push(status); }

  const whereClause = where.join(' AND ');
  const total = (await queryOne(`SELECT COUNT(*) AS cnt FROM staff s WHERE ${whereClause}`, params))?.cnt || 0;
  const limitClause = hasPagination ? 'LIMIT ? OFFSET ?' : '';
  const queryParams = hasPagination ? [...params, pageSize, (pageNum - 1) * pageSize] : params;

  const rows = (await queryAll(
    `SELECT s.*, d.name AS department_name, d.code AS department_code
     FROM staff s
     LEFT JOIN departments d ON d.id = s.department_id
     WHERE ${whereClause}
     ORDER BY s.id ASC
     ${limitClause}`,
    queryParams
  )).map((row) => {
    if (canViewStaffComp(req.user, row.department_id) || req.user.staff_id === row.id) {
      return row;
    }
    const publicRow = { ...row };
    delete publicRow.basic_salary;
    delete publicRow.allowances;
    delete publicRow.deductions;
    delete publicRow.address;
    return publicRow;
  });

  res.json({
    data: rows,
    total,
    page: hasPagination ? pageNum : 1,
    limit: hasPagination ? pageSize : (rows.length || pageSize),
    totalPages: hasPagination ? Math.max(1, Math.ceil(total / pageSize)) : 1,
  });
});

router.post('/', authenticate, authorizeAdminOrCao, async (req, res) => {
  const b = req.body || {};
  const required = ['full_name', 'email', 'phone', 'staff_category', 'designation', 'joining_date'];
  for (const f of required) {
    if (!b[f]) return res.status(400).json({ error: `Field '${f}' is required` });
  }

  try {
    const created = await transaction(async () => {
      const prefix = b.staff_category === 'Faculty' ? 'FAC' : 'STF';
      const roleId = b.staff_category === 'Faculty' ? 2 : 3;
      const hash = bcrypt.hashSync(b.password || 'Campus@123', 10);
      const tmpKey = `tmp_${crypto.randomUUID().slice(0, 12)}`;

      const uRes = await runQuery(
        'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation, avatar_url, must_change_password) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        [b.employee_id ? b.employee_id.toLowerCase() : tmpKey, b.email, hash, b.full_name, roleId, b.designation, b.photo_url || null]
      );

      const sRes = await runQuery(
        `INSERT INTO staff (user_id, employee_id, full_name, photo_url, email, phone, address, department_id, staff_category, designation, qualification, experience_years, joining_date, employment_type, basic_salary, allowances, deductions, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uRes.lastInsertRowid, b.employee_id || tmpKey, b.full_name, b.photo_url || null, b.email, b.phone,
          b.address || '', b.department_id ? Number(b.department_id) : null, b.staff_category,
          b.designation, b.qualification || '', Number(b.experience_years || 0),
          b.joining_date, b.employment_type || 'Full-Time',
          Number(b.basic_salary || 40000), Number(b.allowances || 8000), Number(b.deductions || 2000),
          b.status || 'Active',
        ]
      );
      const seq = sRes.lastInsertRowid;
      const empId = b.employee_id || `${prefix}${String(seq).padStart(3, '0')}`;
      if (!b.employee_id) {
        await runQuery('UPDATE staff SET employee_id = ? WHERE id = ?', [empId, seq]);
        await runQuery('UPDATE users SET username = ? WHERE id = ?', [empId.toLowerCase(), uRes.lastInsertRowid]);
      }
      return await queryOne('SELECT * FROM staff WHERE id = ?', [seq]);
    });

    await logAudit(req, 'CREATE_STAFF', 'Staff', created.id, `Created ${created.employee_id}`);
    res.status(201).json({ staff: created });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to create staff record') });
  }
});

router.put('/:id', authenticate, authorizeAdminOrCao, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM staff WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Employee not found' });
  if (existing.user_id && Number(existing.user_id) === Number(req.user.id)) {
    return res.status(403).json({ error: 'Self-privilege modification denied: cannot change your own designation' });
  }

  const b = req.body || {};
  await runQuery(
    `UPDATE staff SET
      full_name = ?, photo_url = ?, email = ?, phone = ?, address = ?, department_id = ?,
      staff_category = ?, designation = ?, qualification = ?, experience_years = ?,
      employment_type = ?, basic_salary = ?, allowances = ?, deductions = ?, status = ?
     WHERE id = ?`,
    [
      b.full_name ?? existing.full_name,
      b.photo_url ?? existing.photo_url,
      b.email ?? existing.email,
      b.phone ?? existing.phone,
      b.address ?? existing.address,
      b.department_id !== undefined ? b.department_id : existing.department_id,
      b.staff_category ?? existing.staff_category,
      b.designation ?? existing.designation,
      b.qualification ?? existing.qualification,
      b.experience_years ?? existing.experience_years,
      b.employment_type ?? existing.employment_type,
      b.basic_salary ?? existing.basic_salary,
      b.allowances ?? existing.allowances,
      b.deductions ?? existing.deductions,
      b.status ?? existing.status,
      id,
    ]
  );

  if (existing.user_id) {
    await runQuery('UPDATE users SET full_name = ?, email = ?, staff_designation = ? WHERE id = ?', [
      b.full_name ?? existing.full_name,
      b.email ?? existing.email,
      b.designation ?? existing.designation,
      existing.user_id,
    ]);
  }
  await logAudit(req, 'UPDATE_STAFF', 'Staff', id, `Updated ${existing.employee_id}`);
  res.json({ staff: await queryOne('SELECT * FROM staff WHERE id = ?', [id]) });
});

// Principal-only: Allocate / update staff & faculty designation
router.patch('/:id/designation', authenticate, async (req, res) => {
  if (!isPrincipal(req.user)) {
    return res.status(403).json({ error: 'Only Principal can allocate or update staff designations' });
  }
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM staff WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Employee not found' });
  if (existing.user_id && Number(existing.user_id) === Number(req.user.id)) {
    return res.status(403).json({ error: 'Self-privilege modification denied: cannot change your own designation' });
  }

  const { designation, department_id } = req.body || {};
  if (!designation || !String(designation).trim()) {
    return res.status(400).json({ error: 'Designation is required' });
  }
  const nextDesig = String(designation).trim();
  const nextDeptId = department_id !== undefined && department_id !== '' ? Number(department_id) : existing.department_id;

  await transaction(async () => {
    await runQuery('UPDATE staff SET designation = ?, department_id = ? WHERE id = ?', [nextDesig, nextDeptId, id]);
    if (existing.user_id) {
      await runQuery('UPDATE users SET staff_designation = ? WHERE id = ?', [nextDesig, existing.user_id]);
    }
    if (/^hod\b/i.test(nextDesig) && nextDeptId) {
      await runQuery('UPDATE departments SET hod_staff_id = ? WHERE id = ?', [id, nextDeptId]);
    }
  });

  await logAudit(req, 'ALLOCATE_STAFF_DESIGNATION', 'Staff', id, `${existing.employee_id} -> ${nextDesig}`);
  res.json({
    message: 'Staff designation allocated',
    staff: await queryOne(
      `SELECT s.*, d.name AS department_name, d.code AS department_code
       FROM staff s LEFT JOIN departments d ON d.id = s.department_id WHERE s.id = ?`,
      [id]
    ),
  });
});

router.delete('/:id', authenticate, authorizeAdminOrCao, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM staff WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Employee not found' });
  if (existing.user_id && Number(existing.user_id) === Number(req.user.id)) {
    return res.status(403).json({ error: 'Self-privilege modification denied: cannot change your own designation' });
  }
  await transaction(async () => {
    await runQuery('DELETE FROM staff WHERE id = ?', [id]);
    if (existing.user_id) await runQuery('DELETE FROM users WHERE id = ?', [existing.user_id]);
  });
  await logAudit(req, 'DELETE_STAFF', 'Staff', id, `Deleted ${existing.employee_id}`);
  res.json({ message: 'Employee deleted' });
});

// Staff Attendance
router.get('/attendance/list', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const where = scope.departmentId ? 'WHERE s.department_id = ?' : '';
  const params = scope.departmentId ? [date, scope.departmentId] : [date];
  const rows = await queryAll(
    `SELECT sa.id AS attendance_id, sa.attendance_date, sa.status, sa.check_in, sa.check_out, sa.remarks,
            s.id AS id, s.id AS staff_id, s.employee_id, s.full_name, s.staff_category,
            s.designation, s.department_id, d.code AS department_code
     FROM staff s
     LEFT JOIN departments d ON d.id = s.department_id
     LEFT JOIN staff_attendance sa ON sa.staff_id = s.id AND sa.attendance_date = ?
     ${where}
     ORDER BY s.id ASC`,
    params
  );
  res.json({ date, data: rows });
});

router.post('/attendance/mark', authenticate, authorizeRoles('Admin', 'Staff', 'Faculty'), async (req, res) => {
  const { date, records } = req.body || {};
  if (!date || !Array.isArray(records)) {
    return res.status(400).json({ error: 'date and records array required' });
  }

  const isHod = Boolean(req.user.is_hod && req.user.department_id);
  const isCentralMarker = canMarkCentralStaffAttendance(req.user);

  // Departmental staff attendance belongs to the Department HOD; central non-departmental staff belongs to Admin/HR
  if (!isHod && !isCentralMarker) {
    return res.status(403).json({
      error: 'Only the Department HOD (departmental staff) or Admin/HR (central non-departmental staff) can mark or update staff attendance.',
    });
  }

  // Only allow marking/updating staff attendance for today and yesterday (2-day window)
  const { todayStr, yesterdayStr, isAllowed } = getTwoDayWindow();
  if (!isAllowed(date)) {
    return res.status(403).json({
      error: `Staff attendance changes are allowed only for today (${todayStr}) and yesterday (${yesterdayStr}).`,
    });
  }

  if (records.length === 0) {
    return res.status(400).json({ error: 'At least one attendance record is required' });
  }

  const normalized = [];
  for (const r of records) {
    const staffId = Number(r.staff_id);
    if (!Number.isInteger(staffId) || staffId <= 0) {
      return res.status(400).json({ error: 'Each attendance record must reference a valid staff_id' });
    }
    if (!VALID_ATTENDANCE_STATUSES.has(r.status)) {
      return res.status(400).json({ error: `Invalid attendance status '${r.status}'` });
    }
    normalized.push({ ...r, staff_id: staffId });
  }

  const uniqueStaffIds = [...new Set(normalized.map((r) => r.staff_id))];
  const targetRows = await queryAll(
    `SELECT id, department_id FROM staff WHERE id IN (${uniqueStaffIds.map(() => '?').join(',')})`,
    uniqueStaffIds
  );
  if (targetRows.length !== uniqueStaffIds.length) {
    return res.status(404).json({ error: 'One or more target staff records were not found' });
  }

  for (const row of targetRows) {
    if (row.department_id === null) {
      if (!isCentralMarker) {
        return res.status(403).json({ error: 'Central non-departmental staff attendance can only be marked by Admin/HR' });
      }
    } else if (!isHod || row.department_id !== req.user.department_id) {
      const msg = isHod
        ? 'HOD can only update staff attendance for their own department'
        : 'Departmental staff attendance can only be marked by their own Department HOD';
      return res.status(403).json({ error: msg });
    }
  }

  await transaction(async () => {
    for (const r of normalized) {
      await runQuery(
        `INSERT INTO staff_attendance (staff_id, attendance_date, status, check_in, check_out, remarks)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(staff_id, attendance_date) DO UPDATE SET status=excluded.status, check_in=excluded.check_in, check_out=excluded.check_out, remarks=excluded.remarks`,
        [r.staff_id, date, r.status, r.check_in || '09:00', r.check_out || '17:00', r.remarks || null]
      );
    }
  });
  await logAudit(req, 'MARK_STAFF_ATTENDANCE', 'Staff', date, `Marked ${normalized.length} records`);
  res.json({ message: 'Staff attendance saved' });
});

// Leaves (Multi-level: Dept Staff -> HOD -> Principal)
router.get('/leaves/list', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const isPrincipalOrAdmin = req.user.role === 'Admin' || req.user.role === 'Management' || isPrincipal(req.user);
  let where = 'l.staff_id = ?';
  let params = [req.user.staff_id || 0];

  if (isPrincipalOrAdmin) {
    // Dept staff leave requests must NOT go directly to Principal; Principal only sees Pending Principal + completed
    where = "l.status != 'Pending HOD'";
    params = [];
  } else if (req.user.is_hod && req.user.department_id) {
    where = 's.department_id = ?';
    params = [req.user.department_id];
  }

  const rows = await queryAll(
    `SELECT l.*, s.employee_id, s.full_name, s.designation, s.department_id, d.code AS department_code,
            hu.full_name AS hod_approver_name, pu.full_name AS principal_approver_name
     FROM staff_leaves l
     JOIN staff s ON s.id = l.staff_id
     LEFT JOIN departments d ON d.id = s.department_id
     LEFT JOIN users hu ON hu.id = l.hod_approved_by
     LEFT JOIN users pu ON pu.id = l.approved_by
     WHERE ${where}
     ORDER BY l.created_at DESC`,
    params
  );
  res.json({ data: rows });
});

router.post('/leaves', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff'), async (req, res) => {
  const b = req.body || {};
  const staffId = req.user.role === 'Admin' && b.staff_id ? Number(b.staff_id) : req.user.staff_id;
  if (!staffId || !b.leave_type || !b.start_date || !b.end_date || !b.reason) {
    return res.status(400).json({ error: 'Missing required leave fields' });
  }

  const applicant = await queryOne('SELECT id, department_id, designation FROM staff WHERE id = ?', [staffId]);
  const isHodApplicant = applicant && (
    String(applicant.designation || '').toLowerCase().startsWith('hod') ||
    Boolean(await queryOne('SELECT id FROM departments WHERE hod_staff_id = ?', [staffId]))
  );
  // Dept staff go to HOD first ('Pending HOD'); HOD / central staff go directly to Principal ('Pending Principal')
  const initialStatus = applicant?.department_id && !isHodApplicant ? 'Pending HOD' : 'Pending Principal';

  const resIns = await runQuery(
    'INSERT INTO staff_leaves (staff_id, leave_type, start_date, end_date, days_count, reason, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [staffId, b.leave_type, b.start_date, b.end_date, Number(b.days_count || 1), b.reason, initialStatus]
  );
  res.status(201).json({ leave: await queryOne('SELECT * FROM staff_leaves WHERE id = ?', [resIns.lastInsertRowid]) });
});

router.patch('/leaves/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const { status, rejection_reason = '' } = req.body || {};
  if (!['Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be Approved or Rejected' });
  }
  if (status === 'Rejected' && !String(rejection_reason).trim()) {
    return res.status(400).json({ error: 'A rejection_reason is required when rejecting a leave request' });
  }
  const leave = await queryOne(
    'SELECT l.*, s.department_id, s.full_name FROM staff_leaves l JOIN staff s ON s.id = l.staff_id WHERE l.id = ?',
    [req.params.id]
  );
  if (!leave) return res.status(404).json({ error: 'Leave request not found' });

  if (req.user.staff_id && Number(leave.staff_id) === Number(req.user.staff_id)) {
    return res.status(403).json({ error: 'Self-approval violation: cannot approve or reject your own leave request' });
  }

  const isPrincipalOrAdmin = req.user.role === 'Admin' || isPrincipal(req.user);

  if (leave.status === 'Pending HOD') {
    if (!req.user.is_hod || !req.user.department_id || leave.department_id !== req.user.department_id) {
      return res.status(403).json({
        error: 'Department staff leave must first be approved by the Department HOD before forwarding to Principal.',
      });
    }
    if (status === 'Approved') {
      await runQuery(
        "UPDATE staff_leaves SET status = 'Pending Principal', hod_approved_by = ?, hod_approved_at = datetime('now') WHERE id = ?",
        [req.user.id, req.params.id]
      );
      await logAudit(req, 'HOD_FORWARD_LEAVE', 'Staff', req.params.id, `HOD approved and forwarded to Principal`);
      return res.json({ message: 'Approved by HOD and forwarded to Principal for final approval', status: 'Pending Principal' });
    }
    await runQuery(
      "UPDATE staff_leaves SET status = 'Rejected', hod_approved_by = ?, hod_approved_at = datetime('now'), rejection_reason = ? WHERE id = ?",
      [req.user.id, String(rejection_reason).trim(), req.params.id]
    );
    await logAudit(req, 'HOD_REJECT_LEAVE', 'Staff', req.params.id, `Rejected by HOD: ${rejection_reason}`);
    return res.json({ message: 'Leave rejected by HOD', status: 'Rejected' });
  }

  if (leave.status === 'Pending Principal') {
    if (!isPrincipalOrAdmin) {
      return res.status(403).json({ error: 'Only Principal / Admin can give final approval on forwarded leaves' });
    }
    await runQuery(
      'UPDATE staff_leaves SET status = ?, approved_by = ?, rejection_reason = ? WHERE id = ?',
      [status, req.user.id, status === 'Rejected' ? String(rejection_reason).trim() : null, req.params.id]
    );
    await logAudit(req, 'PRINCIPAL_DECIDE_LEAVE', 'Staff', req.params.id, `Principal ${status}${status === 'Rejected' ? `: ${rejection_reason}` : ''}`);
    return res.json({ message: `Leave ${status} by Principal`, status });
  }

  return res.status(400).json({ error: `Leave is already ${leave.status}` });
});

export default router;
