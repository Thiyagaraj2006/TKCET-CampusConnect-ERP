import { createAsyncRouter } from '../utils/asyncRouter.js';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeStaffOrRoles, createNotification, logAudit } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = createAsyncRouter();

const publicApplyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many admission submissions from this IP. Please try again later.',
});

router.get('/options', async (_req, res) => {
  const departments = await queryAll('SELECT id, code, name FROM departments ORDER BY id ASC');
  const courses = await queryAll('SELECT id, department_id, code, name, degree_type FROM courses ORDER BY id ASC');
  const college = await queryOne('SELECT college_name, short_name, tagline, logo_url, website FROM college_settings WHERE id = 1') || {};
  const academicYear = await queryOne('SELECT id, label FROM academic_years WHERE is_current = 1 LIMIT 1') || {};
  res.json({ departments, courses, college, academicYear });
});

router.get('/', authenticate, authorizeStaffOrRoles(['Admission']), async (req, res) => {
  const { search = '', status = '', department_id = '' } = req.query;
  const where = ['1=1'];
  const params = [];
  if (search) {
    const l = `%${search}%`;
    where.push('(a.full_name LIKE ? OR a.application_number LIKE ? OR a.email LIKE ?)');
    params.push(l, l, l);
  }
  if (status) { where.push('a.status = ?'); params.push(status); }
  if (department_id) { where.push('a.department_id = ?'); params.push(Number(department_id)); }

  const rows = await queryAll(
    `SELECT a.*, d.name AS department_name, d.code AS department_code, c.name AS course_name, ay.label AS academic_year
     FROM admissions a
     JOIN departments d ON d.id = a.department_id
     JOIN courses c ON c.id = a.course_id
     JOIN academic_years ay ON ay.id = a.academic_year_id
     WHERE ${where.join(' AND ')}
     ORDER BY a.created_at DESC`,
    params
  );

  const stats = await queryOne(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'Applied' THEN 1 ELSE 0 END) AS applied,
            SUM(CASE WHEN status = 'Under Review' THEN 1 ELSE 0 END) AS under_review,
            SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved,
            SUM(CASE WHEN status = 'Fee Paid' THEN 1 ELSE 0 END) AS fee_paid,
            SUM(CASE WHEN status = 'Admitted' THEN 1 ELSE 0 END) AS admitted,
            SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejected
     FROM admissions`
  );
  res.json({ data: rows, stats });
});

router.post('/', publicApplyLimiter, async (req, res) => {
  const b = req.body || {};
  const required = ['full_name', 'dob', 'gender', 'email', 'phone', 'address', 'parent_name', 'parent_phone', 'previous_qualification', 'previous_institution', 'marks_percentage', 'department_id', 'course_id'];
  for (const f of required) {
    if (b[f] === undefined || b[f] === '') {
      return res.status(400).json({ error: `Field '${f}' is required` });
    }
  }

  const ay = b.academic_year_id
    ? await queryOne('SELECT id FROM academic_years WHERE id = ?', [b.academic_year_id])
    : await queryOne('SELECT id FROM academic_years WHERE is_current = 1');

  const created = await transaction(async () => {
    const tmpAppNo = `TMP_${crypto.randomUUID().slice(0, 10)}`;
    const result = await runQuery(
      `INSERT INTO admissions (application_number, full_name, dob, gender, email, phone, address, parent_name, parent_phone, previous_qualification, previous_institution, marks_percentage, department_id, course_id, academic_year_id, documents_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Applied')`,
      [
        tmpAppNo, b.full_name, b.dob, b.gender, b.email, b.phone, b.address,
        b.parent_name, b.parent_phone, b.previous_qualification, b.previous_institution,
        Number(b.marks_percentage), Number(b.department_id), Number(b.course_id),
        ay?.id || 2, JSON.stringify(b.documents || []),
      ]
    );
    const appNo = `APP${new Date().getFullYear()}${String(result.lastInsertRowid).padStart(3, '0')}`;
    await runQuery('UPDATE admissions SET application_number = ? WHERE id = ?', [appNo, result.lastInsertRowid]);
    return await queryOne('SELECT * FROM admissions WHERE id = ?', [result.lastInsertRowid]);
  });

  await createNotification({
    roleTarget: 'Admin',
    title: 'New Admission Application',
    message: `${b.full_name} submitted application ${created.application_number}.`,
    category: 'Admissions',
    link: '/admissions',
  });

  res.status(201).json({ admission: created });
});

const ALLOWED_ADMISSION_STATUSES = new Set([
  'Applied', 'Submitted', 'Under Review', 'Verified', 'Approved', 'Fee Paid', 'Admitted', 'Rejected',
]);

router.patch('/:id/workflow', authenticate, authorizeStaffOrRoles(['Admission']), async (req, res) => {
  const id = Number(req.params.id);
  const adm = await queryOne('SELECT * FROM admissions WHERE id = ?', [id]);
  if (!adm) return res.status(404).json({ error: 'Admission application not found' });

  const { status, certificates_verified, eligibility_verified, fee_paid, review_notes } = req.body || {};
  if (fee_paid !== undefined && Boolean(fee_paid) !== Boolean(adm.fee_paid)) {
    const canVerifyFee = req.user.role === 'Admin' || req.user.is_institution_leader || (req.user.permissions || []).includes('fees.manage');
    if (!canVerifyFee) {
      return res.status(403).json({ error: 'Financial payment verification is restricted to Accounts/Finance or Admin' });
    }
  }
  if (status !== undefined && !ALLOWED_ADMISSION_STATUSES.has(status)) {
    return res.status(400).json({ error: 'Invalid admission workflow status' });
  }
  if (status === 'Rejected' && !String(review_notes ?? adm.review_notes ?? '').trim()) {
    return res.status(400).json({ error: 'Review / rejection reason is required when rejecting an application' });
  }

  await runQuery(
    `UPDATE admissions SET
      status = ?, certificates_verified = ?, eligibility_verified = ?,
      fee_paid = ?, review_notes = ?, reviewed_by = ?, updated_at = datetime('now')
     WHERE id = ?`,
    [
      status ?? adm.status,
      certificates_verified !== undefined ? (certificates_verified ? 1 : 0) : adm.certificates_verified,
      eligibility_verified !== undefined ? (eligibility_verified ? 1 : 0) : adm.eligibility_verified,
      fee_paid !== undefined ? (fee_paid ? 1 : 0) : adm.fee_paid,
      review_notes !== undefined ? review_notes : adm.review_notes,
      req.user.id,
      id,
    ]
  );

  await logAudit(req, 'UPDATE_ADMISSION', 'Admissions', id, `Status -> ${status ?? adm.status}`);
  res.json({ admission: await queryOne('SELECT * FROM admissions WHERE id = ?', [id]) });
});

router.post('/:id/admit', authenticate, authorizeStaffOrRoles(['Admission']), async (req, res) => {
  const id = Number(req.params.id);
  const adm = await queryOne('SELECT * FROM admissions WHERE id = ?', [id]);
  if (!adm) return res.status(404).json({ error: 'Admission not found' });
  if (adm.converted_student_id) {
    return res.status(400).json({ error: 'Applicant already converted to student record' });
  }
  if (!adm.certificates_verified || !adm.eligibility_verified || !adm.fee_paid) {
    return res.status(400).json({ error: 'Cannot admit applicant before certificates, eligibility, and admission fee are verified' });
  }

  try {
    const output = await transaction(async () => {
      const dept = await queryOne('SELECT code FROM departments WHERE id = ?', [adm.department_id]);
      const sec = await queryOne(
        'SELECT id FROM sections WHERE course_id = ? AND semester_number = 1 LIMIT 1',
        [adm.course_id]
      );
      const passwordHash = bcrypt.hashSync('Campus@123', 10);
      const tmpKey = `tmp_${crypto.randomUUID().slice(0, 12)}`;

      const uRes = await runQuery(
        'INSERT INTO users (username, email, password_hash, full_name, role_id, must_change_password) VALUES (?, ?, ?, ?, 4, 1)',
        [tmpKey, adm.email, passwordHash, adm.full_name]
      );

      const sRes = await runQuery(
        `INSERT INTO students (user_id, student_id, register_number, full_name, dob, gender, phone, email, address, parent_name, parent_phone, department_id, course_id, semester_number, section_id, admission_date, academic_year_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, date('now'), ?, 'Active')`,
        [
          uRes.lastInsertRowid, tmpKey, tmpKey, adm.full_name, adm.dob, adm.gender,
          adm.phone, adm.email, adm.address, adm.parent_name, adm.parent_phone,
          adm.department_id, adm.course_id, sec?.id || null, adm.academic_year_id,
        ]
      );

      const seq = sRes.lastInsertRowid;
      const yr = new Date().getFullYear();
      const stuId = `STU${yr}${String(seq).padStart(3, '0')}`;
      const regNo = `${yr}${dept?.code || 'GEN'}${String(seq).padStart(3, '0')}`;
      await runQuery('UPDATE users SET username = ? WHERE id = ?', [regNo.toLowerCase(), uRes.lastInsertRowid]);
      await runQuery('UPDATE students SET student_id = ?, register_number = ? WHERE id = ?', [stuId, regNo, seq]);

      await runQuery(
        "UPDATE admissions SET status = 'Admitted', fee_paid = 1, certificates_verified = 1, eligibility_verified = 1, converted_student_id = ?, reviewed_by = ?, updated_at = datetime('now') WHERE id = ?",
        [seq, req.user.id, id]
      );

      return {
        student: await queryOne('SELECT * FROM students WHERE id = ?', [sRes.lastInsertRowid]),
        login: { username: regNo.toLowerCase(), email: adm.email, defaultPassword: 'Campus@123' },
      };
    });

    await logAudit(req, 'CONVERT_ADMISSION', 'Admissions', id, `Admitted as ${output.student.register_number}`);
    await createNotification({
      userId: output.student.user_id,
      title: 'Welcome to CampusConnect!',
      message: `Your admission ${adm.application_number} is confirmed. Register No: ${output.student.register_number}.`,
      category: 'Admissions',
    });

    res.status(201).json(output);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', authenticate, authorizeStaffOrRoles(['Admission']), async (req, res) => {
  const id = Number(req.params.id);
  const adm = await queryOne('SELECT * FROM admissions WHERE id = ?', [id]);
  if (!adm) return res.status(404).json({ error: 'Admission application not found' });
  if (adm.converted_student_id) {
    return res.status(409).json({ error: 'Admitted applications converted to student records cannot be modified here' });
  }
  const b = req.body || {};
  await runQuery(
    `UPDATE admissions SET full_name=?, phone=?, email=?, address=?, parent_name=?, parent_phone=?,
     previous_qualification=?, previous_institution=?, marks_percentage=?, department_id=?, course_id=?, updated_at=datetime('now')
     WHERE id=?`,
    [
      b.full_name ?? adm.full_name, b.phone ?? adm.phone, b.email ?? adm.email, b.address ?? adm.address,
      b.parent_name ?? adm.parent_name, b.parent_phone ?? adm.parent_phone,
      b.previous_qualification ?? adm.previous_qualification, b.previous_institution ?? adm.previous_institution,
      Number(b.marks_percentage ?? adm.marks_percentage), Number(b.department_id ?? adm.department_id),
      Number(b.course_id ?? adm.course_id), id,
    ]
  );
  await logAudit(req, 'EDIT_ADMISSION', 'Admissions', id, b.full_name ?? adm.full_name);
  res.json({ admission: await queryOne('SELECT * FROM admissions WHERE id = ?', [id]) });
});

router.delete('/:id', authenticate, authorizeStaffOrRoles(['Admission']), async (req, res) => {
  const id = Number(req.params.id);
  const adm = await queryOne('SELECT * FROM admissions WHERE id = ?', [id]);
  if (!adm) return res.status(404).json({ error: 'Admission application not found' });
  if (adm.converted_student_id) {
    return res.status(409).json({ error: 'Cannot delete an admitted application linked to a student record' });
  }
  await runQuery('DELETE FROM admissions WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_ADMISSION', 'Admissions', id, adm.application_number);
  res.json({ message: 'Admission application deleted' });
});

export default router;
