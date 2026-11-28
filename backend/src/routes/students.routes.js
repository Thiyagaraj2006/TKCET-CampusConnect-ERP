import { createAsyncRouter } from '../utils/asyncRouter.js';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeAdminOrCao, authorizeStaffOrRoles, logAudit, resolveDepartmentScope } from '../middleware/auth.js';
import { parsePositiveInt, safeClientError } from '../middleware/validate.js';

const router = createAsyncRouter();

const canReadStudents = authorizeStaffOrRoles(
  ['Admission', 'Exam', 'Placement', 'Welfare', 'Hostel', 'Account'],
  ['Faculty', 'Student']
);

router.get('/', authenticate, canReadStudents, async (req, res) => {
  const { search = '', department_id = '', course_id = '', semester = '', section_id = '', status = '', page = 1, limit = 15, sortBy = 'id', sortOrder = 'DESC' } = req.query;

  if (req.user.role === 'Student') {
    const mine = await queryAll(
      `SELECT s.*, d.name AS department_name, d.code AS department_code, c.name AS course_name,
              sec.name AS section_name, ay.label AS academic_year
       FROM students s
       JOIN departments d ON d.id = s.department_id
       JOIN courses c ON c.id = s.course_id
       LEFT JOIN sections sec ON sec.id = s.section_id
       JOIN academic_years ay ON ay.id = s.academic_year_id
       WHERE s.id = ?`,
      [req.user.student_id || 0]
    );
    return res.json({ data: mine, total: mine.length, page: 1, limit: 15 });
  }

  const allowedSorts = new Set(['id', 'student_id', 'register_number', 'full_name', 'semester_number', 'status', 'admission_date']);
  const safeSort = allowedSorts.has(sortBy) ? `s.${sortBy}` : 's.id';
  const safeOrder = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const scope = resolveDepartmentScope(req.user, department_id);

  const where = ['1=1'];
  const params = [];
  if (search) {
    where.push('(s.full_name LIKE ? OR s.register_number LIKE ? OR s.student_id LIKE ? OR s.email LIKE ?)');
    const l = `%${search}%`;
    params.push(l, l, l, l);
  }
  if (scope.departmentId) { where.push('s.department_id = ?'); params.push(scope.departmentId); }
  if (course_id) { where.push('s.course_id = ?'); params.push(Number(course_id)); }
  if (semester) { where.push('s.semester_number = ?'); params.push(Number(semester)); }
  if (section_id) { where.push('s.section_id = ?'); params.push(Number(section_id)); }
  if (status) { where.push('s.status = ?'); params.push(status); }

  const offset = (Math.max(1, Number(page)) - 1) * Number(limit);
  const total = (await queryOne(`SELECT COUNT(*) AS cnt FROM students s WHERE ${where.join(' AND ')}`, params))?.cnt || 0;
  const rows = await queryAll(
    `SELECT s.*, d.name AS department_name, d.code AS department_code, c.name AS course_name,
            sec.name AS section_name, ay.label AS academic_year
     FROM students s
     JOIN departments d ON d.id = s.department_id
     JOIN courses c ON c.id = s.course_id
     LEFT JOIN sections sec ON sec.id = s.section_id
     JOIN academic_years ay ON ay.id = s.academic_year_id
     WHERE ${where.join(' AND ')}
     ORDER BY ${safeSort} ${safeOrder}
     LIMIT ? OFFSET ?`,
    [...params, Number(limit), offset]
  );

  res.json({ data: rows, total, page: Number(page), limit: Number(limit) });
});

router.get('/:id', authenticate, canReadStudents, async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid student ID' });
  if (req.user.role === 'Student' && req.user.student_id !== id) {
    return res.status(403).json({ error: 'Students can only access their own record' });
  }
  const student = await queryOne(
    `SELECT s.*, d.name AS department_name, d.code AS department_code, c.name AS course_name,
            sec.name AS section_name, ay.label AS academic_year
     FROM students s
     JOIN departments d ON d.id = s.department_id
     JOIN courses c ON c.id = s.course_id
     LEFT JOIN sections sec ON sec.id = s.section_id
     JOIN academic_years ay ON ay.id = s.academic_year_id
     WHERE s.id = ?`,
    [id]
  );
  if (!student) return res.status(404).json({ error: 'Student not found' });
  const scope = resolveDepartmentScope(req.user);
  if (!scope.isGlobal && scope.departmentId && student.department_id !== scope.departmentId) {
    return res.status(403).json({ error: 'Access denied: student belongs to another department' });
  }

  const history = await queryAll(
    `SELECT h.*, ay.label AS academic_year
     FROM student_academic_history h
     JOIN academic_years ay ON ay.id = h.academic_year_id
     WHERE h.student_id = ? ORDER BY h.semester_number ASC`,
    [id]
  );
  res.json({ student, academic_history: history });
});

router.post('/', authenticate, authorizeAdminOrCao, async (req, res) => {
  const b = req.body || {};
  const required = ['full_name', 'dob', 'gender', 'phone', 'email', 'address', 'parent_name', 'parent_phone', 'department_id', 'course_id'];
  for (const f of required) {
    if (!b[f]) return res.status(400).json({ error: `Field '${f}' is required` });
  }

  try {
    const created = await transaction(async () => {
      const dept = await queryOne('SELECT code FROM departments WHERE id = ?', [b.department_id]);
      const ay = b.academic_year_id
        ? await queryOne('SELECT * FROM academic_years WHERE id = ?', [b.academic_year_id])
        : await queryOne('SELECT * FROM academic_years WHERE is_current = 1');

      const passwordHash = bcrypt.hashSync(b.password || 'Campus@123', 10);
      const tmpKey = `tmp_${crypto.randomUUID().slice(0, 12)}`;

      const uRes = await runQuery(
        'INSERT INTO users (username, email, password_hash, full_name, role_id, avatar_url, must_change_password) VALUES (?, ?, ?, ?, 4, ?, 1)',
        [b.register_number ? b.register_number.toLowerCase() : tmpKey, b.email, passwordHash, b.full_name, b.photo_url || null]
      );

      const sRes = await runQuery(
        `INSERT INTO students (user_id, student_id, register_number, full_name, photo_url, dob, gender, phone, email, address, parent_name, parent_phone, department_id, course_id, semester_number, section_id, admission_date, academic_year_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uRes.lastInsertRowid, b.student_id || tmpKey, b.register_number || tmpKey, b.full_name, b.photo_url || null,
          b.dob, b.gender, b.phone, b.email, b.address, b.parent_name, b.parent_phone,
          Number(b.department_id), Number(b.course_id), Number(b.semester_number || 1),
          b.section_id ? Number(b.section_id) : null,
          b.admission_date || new Date().toISOString().slice(0, 10),
          ay?.id || 2, b.status || 'Active',
        ]
      );
      const seq = sRes.lastInsertRowid;
      const yr = new Date().getFullYear();
      const stuId = b.student_id || `STU${yr}${String(seq).padStart(3, '0')}`;
      const regNo = b.register_number || `${yr}${dept?.code || 'GEN'}${String(seq).padStart(3, '0')}`;
      if (!b.student_id || !b.register_number) {
        await runQuery('UPDATE students SET student_id = ?, register_number = ? WHERE id = ?', [stuId, regNo, seq]);
      }
      if (!b.register_number) {
        await runQuery('UPDATE users SET username = ? WHERE id = ?', [regNo.toLowerCase(), uRes.lastInsertRowid]);
      }
      // ── Auto-assign department tuition + miscellaneous fees ──────────────
      const dueDate = `${new Date().getFullYear()}-12-31`;
      const deptCode = String(dept?.code || '').trim().toLowerCase();
      const isComputerDept = /^(cse|cs|it|aids|ai|ds|aiml|csbs|mca|bca)\b/.test(deptCode);
      const tuitionKey = isComputerDept ? 'computer' : 'core';
      const tuitionCfg = await queryOne('SELECT * FROM dept_fee_configs WHERE config_key = ? AND is_active = 1', [tuitionKey]);
      if (tuitionCfg) {
        await runQuery(
          "INSERT INTO student_fees (student_id, fee_type, title, total_amount, discount_amount, paid_amount, due_date, status) VALUES (?, ?, ?, ?, 0, 0, ?, 'Pending')",
          [seq, 'Tuition', tuitionCfg.label, Number(tuitionCfg.amount), dueDate]
        );
      }
      const miscCfg = await queryOne('SELECT * FROM dept_fee_configs WHERE config_key = ? AND is_active = 1', ['misc']);
      if (miscCfg) {
        await runQuery(
          "INSERT INTO student_fees (student_id, fee_type, title, total_amount, discount_amount, paid_amount, due_date, status) VALUES (?, ?, ?, ?, 0, 0, ?, 'Pending')",
          [seq, 'Miscellaneous', miscCfg.label, Number(miscCfg.amount), dueDate]
        );
      }
      // ─────────────────────────────────────────────────────────────────────

      return await queryOne('SELECT * FROM students WHERE id = ?', [seq]);
    });

    await logAudit(req, 'CREATE_STUDENT', 'Students', created.id, `Created ${created.register_number}`);
    res.status(201).json({ student: created });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to create student record') });
  }
});

router.put('/:id', authenticate, authorizeAdminOrCao, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM students WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Student not found' });

  const b = req.body || {};
  try {
    await runQuery(
      `UPDATE students SET
        full_name = ?, photo_url = ?, dob = ?, gender = ?, phone = ?, email = ?,
        address = ?, parent_name = ?, parent_phone = ?, department_id = ?, course_id = ?,
        semester_number = ?, section_id = ?, status = ?
       WHERE id = ?`,
      [
        b.full_name ?? existing.full_name,
        b.photo_url !== undefined ? (b.photo_url || null) : existing.photo_url,
        b.dob ?? existing.dob,
        b.gender ?? existing.gender,
        b.phone ?? existing.phone,
        b.email ?? existing.email,
        b.address ?? existing.address,
        b.parent_name ?? existing.parent_name,
        b.parent_phone ?? existing.parent_phone,
        b.department_id ? Number(b.department_id) : existing.department_id,
        b.course_id ? Number(b.course_id) : existing.course_id,
        b.semester_number ? Number(b.semester_number) : existing.semester_number,
        b.section_id !== undefined ? (b.section_id ? Number(b.section_id) : null) : existing.section_id,
        b.status ?? existing.status,
        id,
      ]
    );

    if (existing.user_id && (b.full_name || b.email)) {
      await runQuery('UPDATE users SET full_name = ?, email = ? WHERE id = ?', [
        b.full_name ?? existing.full_name,
        b.email ?? existing.email,
        existing.user_id,
      ]);
    }
    await logAudit(req, 'UPDATE_STUDENT', 'Students', id, `Updated ${existing.register_number}`);
    res.json({ student: await queryOne('SELECT * FROM students WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update student record') });
  }
});

router.delete('/:id', authenticate, authorizeAdminOrCao, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM students WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Student not found' });

  await transaction(async () => {
    await runQuery('DELETE FROM students WHERE id = ?', [id]);
    if (existing.user_id) {
      await runQuery('DELETE FROM users WHERE id = ?', [existing.user_id]);
    }
  });
  await logAudit(req, 'DELETE_STUDENT', 'Students', id, `Deleted ${existing.register_number}`);
  res.json({ message: 'Student record deleted' });
});

export default router;
