import { createAsyncRouter } from '../utils/asyncRouter.js';
import crypto from 'crypto';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeRoles, authorizeStaffOrRoles, createNotification, isCOE, logAudit } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { generateCertificatePdf, generateHallTicketPdf } from '../utils/pdfGenerator.js';

const router = createAsyncRouter();

const verifyLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many certificate verification requests. Please wait a minute.',
});

async function loadHallTicketBundle(cert) {
  const student = await queryOne(
    `SELECT s.*, d.name AS department_name, d.code AS department_code, c.name AS course_name, ay.label AS academic_year
     FROM students s
     JOIN departments d ON d.id = s.department_id
     JOIN courses c ON c.id = s.course_id
     JOIN academic_years ay ON ay.id = s.academic_year_id
     WHERE s.id = ?`,
    [cert.student_id]
  );
  const exam = cert.exam_id
    ? await queryOne('SELECT * FROM exams WHERE id = ?', [cert.exam_id])
    : await queryOne(
        `SELECT e.* FROM exams e
         JOIN courses c ON c.id = e.course_id
         WHERE c.department_id = ? ORDER BY (e.exam_type = 'Semester') DESC, e.start_date DESC LIMIT 1`,
        [student?.department_id || 1]
      );
  const schedules = exam
    ? await queryAll(
        `SELECT es.*, COALESCE(es.session, CASE WHEN es.start_time < '12:30' THEN 'FN' ELSE 'AN' END) AS session,
                e.semester_number, sub.code AS subject_code, sub.name AS subject_name
         FROM exam_schedules es
         JOIN exams e ON e.id = es.exam_id
         JOIN subjects sub ON sub.id = es.subject_id
         WHERE es.exam_id = ?
         ORDER BY es.exam_date ASC, es.start_time ASC`,
        [exam.id]
      )
    : [];
  return { certificate: cert, student, exam, schedules };
}

router.get('/', authenticate, authorizeStaffOrRoles(['Exam', 'Admission'], ['Student', 'Faculty']), async (req, res) => {
  const { search = '', certificate_type = '' } = req.query;
  const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
  const pageNum = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.limit) || 25));

  const conditions = [];
  const params = [];
  if (req.user.role === 'Student') {
    conditions.push('c.student_id = ?');
    params.push(req.user.student_id || 0);
  } else if (req.user.role === 'Faculty' && !req.user.is_institution_leader) {
    conditions.push('c.staff_id = ?');
    params.push(req.user.staff_id || 0);
  }
  if (isCOE(req.user)) {
    conditions.push("c.certificate_type = 'Hall Ticket'");
  } else if (certificate_type) {
    conditions.push('c.certificate_type = ?');
    params.push(certificate_type);
  }
  if (search) {
    const l = `%${search.trim()}%`;
    conditions.push('(c.serial_number LIKE ? OR c.verification_code LIKE ? OR c.certificate_type LIKE ? OR s.full_name LIKE ? OR s.register_number LIKE ? OR st.full_name LIKE ? OR st.employee_id LIKE ?)');
    params.push(l, l, l, l, l, l, l);
  }
  const where = conditions.length ? conditions.join(' AND ') : '1=1';

  const baseFrom = `FROM certificates c
     LEFT JOIN students s ON s.id = c.student_id
     LEFT JOIN departments d ON d.id = s.department_id
     LEFT JOIN staff st ON st.id = c.staff_id
     LEFT JOIN exams e ON e.id = c.exam_id
     WHERE ${where}`;
  const total = (await queryOne(`SELECT COUNT(*) AS cnt ${baseFrom}`, params))?.cnt || 0;
  const limitClause = hasPagination ? 'LIMIT ? OFFSET ?' : '';
  const queryParams = hasPagination ? [...params, pageSize, (pageNum - 1) * pageSize] : params;

  const rows = await queryAll(
    `SELECT c.*, s.full_name AS student_name, s.register_number, s.department_id, d.code AS department_code,
            st.full_name AS staff_name, st.employee_id, e.name AS exam_name
     ${baseFrom}
     ORDER BY c.id DESC
     ${limitClause}`,
    queryParams
  );
  res.json({
    data: rows,
    total,
    page: hasPagination ? pageNum : 1,
    limit: hasPagination ? pageSize : (rows.length || pageSize),
    totalPages: hasPagination ? Math.max(1, Math.ceil(total / pageSize)) : 1,
  });
});

router.get('/verify/:code', verifyLimiter, async (req, res) => {
  const cert = await queryOne(
    `SELECT c.serial_number, c.verification_code, c.certificate_type, c.holder_type, c.purpose, c.issue_date, c.status,
            s.full_name AS student_name, s.register_number, st.full_name AS staff_name, st.employee_id
     FROM certificates c
     LEFT JOIN students s ON s.id = c.student_id
     LEFT JOIN staff st ON st.id = c.staff_id
     WHERE c.verification_code = ? OR c.serial_number = ?`,
    [req.params.code, req.params.code]
  );
  if (!cert) return res.status(404).json({ valid: false, error: 'Certificate record not found' });
  res.json({ valid: cert.status === 'Issued', certificate: cert });
});

router.post('/', authenticate, authorizeStaffOrRoles(['Exam', 'Admission']), async (req, res) => {
  const { certificate_type, holder_type = 'Student', student_id, staff_id, exam_id = null, purpose = '' } = req.body || {};
  if (!certificate_type) return res.status(400).json({ error: 'certificate_type is required' });
  if (isCOE(req.user) && certificate_type !== 'Hall Ticket') {
    return res.status(403).json({ error: 'COE can only generate Hall Ticket documents' });
  }
  if (holder_type === 'Student' && !student_id) return res.status(400).json({ error: 'student_id required' });
  if (holder_type === 'Staff' && !staff_id) return res.status(400).json({ error: 'staff_id required' });

  const created = await transaction(async () => {
    const yr = new Date().getFullYear();
    const prefix = certificate_type === 'Hall Ticket' ? `HT-${yr}` : `CERT-${yr}`;
    const tmpSerial = `TMP-${crypto.randomUUID().slice(0, 10)}`;
    const verify = `TKCET-VER-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;

    const r = await runQuery(
      `INSERT INTO certificates (serial_number, verification_code, certificate_type, holder_type, student_id, staff_id, exam_id, purpose, issued_by, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Issued')`,
      [tmpSerial, verify, certificate_type, holder_type, holder_type === 'Student' ? Number(student_id) : null, holder_type === 'Staff' ? Number(staff_id) : null, exam_id ? Number(exam_id) : null, purpose, req.user.id]
    );
    const serial = `${prefix}-${String(r.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE certificates SET serial_number = ? WHERE id = ?', [serial, r.lastInsertRowid]);
    return await queryOne('SELECT * FROM certificates WHERE id = ?', [r.lastInsertRowid]);
  });

  if (holder_type === 'Student') {
    const stu = await queryOne('SELECT user_id FROM students WHERE id = ?', [Number(student_id)]);
    await createNotification({
      userId: stu?.user_id,
      title: certificate_type === 'Hall Ticket' ? 'Exam Hall Ticket Issued' : 'Certificate Issued',
      message: `Your ${certificate_type} (${created.serial_number}) is ready for download.`,
      category: 'Certificates',
      link: '/certificates',
    });
  }
  await logAudit(req, 'ISSUE_CERTIFICATE', 'Certificates', created.id, `${certificate_type} (${created.serial_number})`);
  res.status(201).json({ certificate: created });
});

// Self-service Certificate Request (Student / Faculty -> Requested -> Issued / Revoked)
router.post('/request', authenticate, authorizeRoles('Student', 'Faculty', 'Staff'), async (req, res) => {
  const { certificate_type, purpose = '' } = req.body || {};
  if (!certificate_type || certificate_type === 'Hall Ticket') {
    return res.status(400).json({ error: 'Valid non-Hall Ticket certificate_type is required' });
  }
  const holderType = req.user.role === 'Student' ? 'Student' : 'Staff';
  const studentId = holderType === 'Student' ? req.user.student_id : null;
  const staffId = holderType === 'Staff' ? req.user.staff_id : null;
  if (!studentId && !staffId) return res.status(400).json({ error: 'Applicant student/staff profile missing' });

  const created = await transaction(async () => {
    const tmpSerial = `REQ-${crypto.randomUUID().slice(0, 10)}`;
    const verify = `TKCET-VER-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const r = await runQuery(
      `INSERT INTO certificates (serial_number, verification_code, certificate_type, holder_type, student_id, staff_id, purpose, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Requested')`,
      [tmpSerial, verify, certificate_type, holderType, studentId, staffId, String(purpose || '').trim()]
    );
    const serial = `CERT-${new Date().getFullYear()}-${String(r.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE certificates SET serial_number = ? WHERE id = ?', [serial, r.lastInsertRowid]);
    return await queryOne('SELECT * FROM certificates WHERE id = ?', [r.lastInsertRowid]);
  });
  await logAudit(req, 'REQUEST_CERTIFICATE', 'Certificates', created.id, `${certificate_type} (${created.serial_number})`);
  res.status(201).json({ certificate: created });
});

router.patch('/:id/decide', authenticate, authorizeStaffOrRoles(['Exam', 'Admission']), async (req, res) => {
  const cert = await queryOne('SELECT * FROM certificates WHERE id = ?', [req.params.id]);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });
  if (isCOE(req.user) && cert.certificate_type !== 'Hall Ticket') {
    return res.status(403).json({ error: 'COE can only manage Hall Ticket certificates' });
  }
  const { status } = req.body || {};
  if (!['Issued', 'Revoked'].includes(status)) {
    return res.status(400).json({ error: 'Status must be Issued or Revoked' });
  }
  await runQuery(
    "UPDATE certificates SET status = ?, issued_by = ?, issue_date = CASE WHEN ? = 'Issued' THEN date('now') ELSE issue_date END WHERE id = ?",
    [status, req.user.id, status, cert.id]
  );
  await logAudit(req, `CERTIFICATE_${status.toUpperCase()}`, 'Certificates', cert.id, cert.serial_number);
  res.json({ certificate: await queryOne('SELECT * FROM certificates WHERE id = ?', [cert.id]) });
});

router.delete('/:id', authenticate, authorizeStaffOrRoles(['Exam', 'Admission']), async (req, res) => {
  const cert = await queryOne('SELECT * FROM certificates WHERE id = ?', [req.params.id]);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });
  if (isCOE(req.user) && cert.certificate_type !== 'Hall Ticket') {
    return res.status(403).json({ error: 'COE can only remove Hall Ticket records' });
  }
  if (cert.status === 'Issued') {
    return res.status(409).json({ error: 'Revoke an Issued certificate before deleting it' });
  }
  await runQuery('DELETE FROM certificates WHERE id = ?', [cert.id]);
  await logAudit(req, 'DELETE_CERTIFICATE', 'Certificates', cert.id, cert.serial_number);
  res.json({ message: 'Certificate record removed' });
});

// COE Bulk Hall Ticket Generation for a Whole Department
router.post('/hall-tickets/department', authenticate, async (req, res) => {
  if (!isCOE(req.user) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only COE or Admin can bulk generate department hall tickets' });
  }
  const { department_id, exam_id, semester_number = '', purpose = 'End Semester Examination Hall Ticket' } = req.body || {};
  if (!department_id || !exam_id) {
    return res.status(400).json({ error: 'department_id and exam_id are required' });
  }

  const where = ["department_id = ? AND status = 'Active'"];
  const params = [Number(department_id)];
  if (semester_number) {
    where.push('semester_number = ?');
    params.push(Number(semester_number));
  }
  const students = await queryAll(`SELECT * FROM students WHERE ${where.join(' AND ')} ORDER BY register_number ASC`, params);
  if (students.length === 0) {
    return res.status(404).json({ error: 'No active students found in the selected department' });
  }

  const createdIds = [];
  await transaction(async () => {
    for (const stu of students) {
      const tmpSerial = `TMP-${crypto.randomUUID().slice(0, 10)}-${stu.id}`;
      const verify = `TKCET-HT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const ins = await runQuery(
        `INSERT INTO certificates (serial_number, verification_code, certificate_type, holder_type, student_id, exam_id, purpose, issued_by, status)
         VALUES (?, ?, 'Hall Ticket', 'Student', ?, ?, ?, ?, 'Issued')`,
        [tmpSerial, verify, stu.id, Number(exam_id), purpose, req.user.id]
      );
      const serial = `HT-${new Date().getFullYear()}-${String(ins.lastInsertRowid).padStart(4, '0')}-${stu.id}`;
      await runQuery('UPDATE certificates SET serial_number = ? WHERE id = ?', [serial, ins.lastInsertRowid]);
      createdIds.push(ins.lastInsertRowid);

      await runQuery(
        `INSERT INTO exam_registrations (exam_id, student_id, hall_ticket_number, status)
         VALUES (?, ?, ?, 'Registered')
         ON CONFLICT(exam_id, student_id) DO UPDATE SET hall_ticket_number = excluded.hall_ticket_number`,
        [Number(exam_id), stu.id, serial]
      );
    }
  });

  await logAudit(req, 'BULK_HALL_TICKETS', 'Certificates', department_id, `Generated ${createdIds.length} hall tickets for Exam ${exam_id}`);
  const created = await queryAll(
    `SELECT c.*, s.full_name AS student_name, s.register_number, d.code AS department_code
     FROM certificates c
     JOIN students s ON s.id = c.student_id
     JOIN departments d ON d.id = s.department_id
     WHERE c.id IN (${createdIds.map(() => '?').join(',')})`,
    createdIds
  );
  res.status(201).json({ count: created.length, certificates: created });
});

router.get('/hall-tickets/department/pdf', authenticate, async (req, res) => {
  if (!isCOE(req.user) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only COE or Admin can download department hall tickets' });
  }
  const { department_id = '', exam_id = '' } = req.query;
  if (!department_id) return res.status(400).json({ error: 'department_id is required' });

  const where = ["c.certificate_type = 'Hall Ticket'", 's.department_id = ?'];
  const params = [Number(department_id)];
  if (exam_id) {
    where.push('c.exam_id = ?');
    params.push(Number(exam_id));
  }
  const certs = await queryAll(
    `SELECT c.* FROM certificates c
     JOIN students s ON s.id = c.student_id
     WHERE ${where.join(' AND ')}
     ORDER BY s.register_number ASC`,
    params
  );
  if (certs.length === 0) return res.status(404).json({ error: 'No hall tickets generated for this department yet' });

  const settings = await queryOne('SELECT * FROM college_settings WHERE id = 1') || {};
  const items = await Promise.all(certs.map((cert) => loadHallTicketBundle(cert)));
  generateHallTicketPdf(res, { items, settings, filename: `hall-tickets-dept-${department_id}.pdf` });
});

router.get('/:id/pdf', authenticate, authorizeStaffOrRoles(['Exam', 'Admission'], ['Student', 'Faculty']), async (req, res) => {
  const cert = await queryOne('SELECT * FROM certificates WHERE id = ?', [req.params.id]);
  if (!cert) return res.status(404).json({ error: 'Certificate not found' });
  if (req.user.role === 'Student' && cert.student_id !== req.user.student_id) {
    return res.status(403).json({ error: 'Access denied' });
  }
  if (req.user.role === 'Faculty' && !req.user.is_institution_leader && cert.staff_id !== req.user.staff_id) {
    return res.status(403).json({ error: 'Access denied' });
  }
  if (cert.status !== 'Issued') {
    return res.status(400).json({ error: `Certificate is ${cert.status} and cannot be downloaded until Issued` });
  }
  if (isCOE(req.user) && cert.certificate_type !== 'Hall Ticket') {
    return res.status(403).json({ error: 'COE can only access Hall Ticket documents' });
  }

  const settings = await queryOne('SELECT * FROM college_settings WHERE id = 1') || {};
  if (cert.certificate_type === 'Hall Ticket' && cert.student_id) {
    const bundle = await loadHallTicketBundle(cert);
    return generateHallTicketPdf(res, { items: [bundle], settings, filename: `hall-ticket-${cert.serial_number}.pdf` });
  }

  const holder = cert.holder_type === 'Student'
    ? await queryOne(
        `SELECT s.*, d.name AS department_name, c.name AS course_name, ay.label AS academic_year
         FROM students s
         JOIN departments d ON d.id = s.department_id
         JOIN courses c ON c.id = s.course_id
         JOIN academic_years ay ON ay.id = s.academic_year_id
         WHERE s.id = ?`,
        [cert.student_id]
      )
    : await queryOne(
        `SELECT st.*, d.name AS department_name
         FROM staff st LEFT JOIN departments d ON d.id = st.department_id
         WHERE st.id = ?`,
        [cert.staff_id]
      );

  generateCertificatePdf(res, { certificate: cert, holder, settings });
});

export default router;
