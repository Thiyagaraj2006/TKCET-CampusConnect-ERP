import { createAsyncRouter } from '../utils/asyncRouter.js';
import crypto from 'crypto';
import { isPostgres, queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import {
  authenticate,
  authorizeStaffOrRoles,
  createNotification,
  isFinanceController,
  isPrincipal,
  isTreasurer,
  logAudit,
} from '../middleware/auth.js';
import { parsePagination } from '../middleware/validate.js';
import { generateReceiptPdf } from '../utils/pdfGenerator.js';

const router = createAsyncRouter();

function computeLedgerStatus(fee, nextPaid, nextDiscount) {
  const netTotal = Math.max(0, Number(fee.total_amount) - Number(nextDiscount));
  if (Number(nextPaid) >= netTotal) return 'Paid';
  if (Number(nextPaid) > 0) return 'Partial';
  return fee.status === 'Overdue' ? 'Overdue' : 'Pending';
}

function canApproveFeeConcessions(user) {
  return Boolean(user && (user.role === 'Admin' || isPrincipal(user) || isTreasurer(user) || isFinanceController(user)));
}

router.get('/summary', authenticate, authorizeStaffOrRoles(['Account']), async (_req, res) => {
  const stats = await queryOne(
    `SELECT COALESCE(SUM(total_amount - discount_amount), 0) AS total_billed,
            COALESCE(SUM(paid_amount), 0) AS total_collected,
            COALESCE(SUM(CASE WHEN status = 'Overdue' THEN (total_amount - discount_amount - paid_amount) ELSE 0 END), 0) AS overdue_amount,
            COUNT(CASE WHEN status IN ('Pending','Partial','Overdue') THEN 1 END) AS pending_accounts
     FROM student_fees`
  );
  const todayCollected = (await queryOne(
    "SELECT COALESCE(SUM(amount), 0) AS amt FROM payments WHERE date(payment_date) = date('now')"
  ))?.amt || 0;

  res.json({
    totalFees: stats?.total_billed || 0,
    totalCollected: stats?.total_collected || 0,
    pendingCollection: Math.max(0, (stats?.total_billed || 0) - (stats?.total_collected || 0)),
    overdueAmount: stats?.overdue_amount || 0,
    pendingAccounts: stats?.pending_accounts || 0,
    todayCollection: todayCollected,
  });
});

router.get('/structures', authenticate, authorizeStaffOrRoles(['Account'], ['Student']), async (_req, res) => {
  const rows = await queryAll(
    `SELECT fs.*, c.name AS course_name, ay.label AS academic_year
     FROM fee_structures fs
     JOIN courses c ON c.id = fs.course_id
     JOIN academic_years ay ON ay.id = fs.academic_year_id
     ORDER BY fs.id DESC`
  );
  res.json({ data: rows });
});

router.post('/structures', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const { course_id, semester_number, academic_year_id, fee_type, amount, due_date, description, apply_to_students } = req.body || {};
  if (!course_id || !semester_number || !fee_type || !amount) {
    return res.status(400).json({ error: 'Course, semester, fee type, and amount are required' });
  }
  const ay = academic_year_id || (await queryOne('SELECT id FROM academic_years WHERE is_current = 1'))?.id || 2;
  const fallbackDue = `${new Date().getFullYear()}-12-31`;

  const created = await transaction(async () => {
    const r = await runQuery(
      'INSERT INTO fee_structures (course_id, semester_number, academic_year_id, fee_type, amount, due_date, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [Number(course_id), Number(semester_number), Number(ay), fee_type, Number(amount), due_date || fallbackDue, description || '']
    );
    if (apply_to_students) {
      const students = await queryAll(
        "SELECT id FROM students WHERE course_id = ? AND semester_number = ? AND status = 'Active'",
        [Number(course_id), Number(semester_number)]
      );
      for (const s of students) {
        await runQuery(
          `INSERT INTO student_fees (student_id, fee_structure_id, fee_type, title, total_amount, discount_amount, paid_amount, due_date, status)
           VALUES (?, ?, ?, ?, ?, 0, 0, ?, 'Pending')`,
          [s.id, r.lastInsertRowid, fee_type, `${fee_type} - Sem ${semester_number}`, Number(amount), due_date || fallbackDue]
        );
      }
    }
    return await queryOne('SELECT * FROM fee_structures WHERE id = ?', [r.lastInsertRowid]);
  });

  res.status(201).json({ structure: created });
});

router.put('/structures/:id', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM fee_structures WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Fee structure not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE fee_structures SET fee_type=?, amount=?, due_date=?, semester_number=? WHERE id=?',
    [b.fee_type ?? ex.fee_type, Number(b.amount ?? ex.amount), b.due_date ?? ex.due_date, Number(b.semester_number ?? ex.semester_number), ex.id]
  );
  await logAudit(req, 'UPDATE_FEE_STRUCTURE', 'Fees', ex.id, b.fee_type ?? ex.fee_type);
  res.json({ structure: await queryOne('SELECT * FROM fee_structures WHERE id = ?', [ex.id]) });
});

router.delete('/structures/:id', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM fee_structures WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Fee structure not found' });
  await runQuery('DELETE FROM fee_structures WHERE id = ?', [ex.id]);
  await logAudit(req, 'DELETE_FEE_STRUCTURE', 'Fees', ex.id, ex.fee_type);
  res.json({ message: 'Fee structure deleted' });
});

router.get('/student-fees', authenticate, authorizeStaffOrRoles(['Account'], ['Student']), async (req, res) => {
  const { status = '', search = '', student_id = '', department_id = '' } = req.query;
  const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 200 });
  const where = ['1=1'];
  const params = [];

  if (req.user.role === 'Student') {
    where.push('sf.student_id = ?');
    params.push(req.user.student_id || 0);
  } else {
    if (department_id) { where.push('s.department_id = ?'); params.push(Number(department_id)); }
    if (status) { where.push('sf.status = ?'); params.push(status); }
    if (student_id) { where.push('sf.student_id = ?'); params.push(Number(student_id)); }
    if (search) {
      const l = `%${search}%`;
      where.push('(s.full_name LIKE ? OR s.register_number LIKE ? OR sf.title LIKE ?)');
      params.push(l, l, l);
    }
  }

  const total = (await queryOne(
    `SELECT COUNT(*) AS cnt
     FROM student_fees sf
     JOIN students s ON s.id = sf.student_id
     WHERE ${where.join(' AND ')}`,
    params
  ))?.cnt || 0;

  const rows = await queryAll(
    `SELECT sf.*, s.register_number, s.full_name, d.code AS department_code, c.name AS course_name,
            (sf.total_amount - sf.discount_amount - sf.paid_amount) AS balance
     FROM student_fees sf
     JOIN students s ON s.id = sf.student_id
     JOIN departments d ON d.id = s.department_id
     JOIN courses c ON c.id = s.course_id
     WHERE ${where.join(' AND ')}
     ORDER BY sf.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  res.json({ data: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.post('/student-fees', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const { student_id, fee_type, title, total_amount, discount_amount = 0, due_date } = req.body || {};
  if (!student_id || !fee_type || !title || !total_amount || !due_date) {
    return res.status(400).json({ error: 'All fee assignment fields are required' });
  }
  if (Number(discount_amount || 0) > 0) {
    return res.status(400).json({
      error: 'Direct inline fee discounts are disabled. Submit concessions through /api/fees/concessions for Treasurer/Principal approval.',
    });
  }
  const r = await runQuery(
    `INSERT INTO student_fees (student_id, fee_type, title, total_amount, discount_amount, paid_amount, due_date, status)
     VALUES (?, ?, ?, ?, 0, 0, ?, 'Pending')`,
    [Number(student_id), fee_type, title, Number(total_amount), due_date]
  );
  res.status(201).json({ fee: await queryOne('SELECT * FROM student_fees WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/student-fees/:id', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM student_fees WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Fee record not found' });
  const b = req.body || {};
  if (b.discount_amount !== undefined && Number(b.discount_amount) !== Number(ex.discount_amount)) {
    return res.status(400).json({ error: 'Discounts must be approved through /api/fees/concessions' });
  }
  const nextTotal = Number(b.total_amount ?? ex.total_amount);
  if (nextTotal < ex.paid_amount + ex.discount_amount) {
    return res.status(400).json({ error: 'Total fee cannot be reduced below already paid/waived amount' });
  }
  await runQuery(
    'UPDATE student_fees SET fee_type=?, title=?, total_amount=?, due_date=? WHERE id=?',
    [b.fee_type ?? ex.fee_type, b.title ?? ex.title, nextTotal, b.due_date ?? ex.due_date, ex.id]
  );
  await logAudit(req, 'UPDATE_STUDENT_FEE', 'Fees', ex.id, b.title ?? ex.title);
  res.json({ fee: await queryOne('SELECT * FROM student_fees WHERE id = ?', [ex.id]) });
});

router.delete('/student-fees/:id', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM student_fees WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Fee record not found' });
  if (ex.paid_amount > 0) {
    return res.status(409).json({ error: 'Cannot delete a fee ledger record that already has payments recorded' });
  }
  await runQuery('DELETE FROM student_fees WHERE id = ?', [ex.id]);
  await logAudit(req, 'DELETE_STUDENT_FEE', 'Fees', ex.id, ex.title);
  res.json({ message: 'Unpaid fee assignment deleted' });
});

router.get('/payments', authenticate, authorizeStaffOrRoles(['Account'], ['Student']), async (req, res) => {
  const { search = '' } = req.query;
  const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 200 });
  const where = ['1=1'];
  const params = [];

  if (req.user.role === 'Student') {
    where.push('p.student_id = ?');
    params.push(req.user.student_id || 0);
  }
  if (search) {
    const l = `%${search}%`;
    where.push('(p.receipt_number LIKE ? OR s.full_name LIKE ? OR s.register_number LIKE ? OR sf.title LIKE ?)');
    params.push(l, l, l, l);
  }

  const total = (await queryOne(
    `SELECT COUNT(*) AS cnt
     FROM payments p
     JOIN students s ON s.id = p.student_id
     JOIN student_fees sf ON sf.id = p.student_fee_id
     WHERE ${where.join(' AND ')}`,
    params
  ))?.cnt || 0;

  const rows = await queryAll(
    `SELECT p.*, s.register_number, s.full_name, sf.fee_type, sf.title
     FROM payments p
     JOIN students s ON s.id = p.student_id
     JOIN student_fees sf ON sf.id = p.student_fee_id
     WHERE ${where.join(' AND ')}
     ORDER BY p.payment_date DESC, p.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  res.json({ data: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.post('/payments', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const { student_fee_id, amount, payment_method = 'Online', transaction_ref = '', remarks = '' } = req.body || {};
  const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [Number(student_fee_id)]);
  if (!fee) return res.status(404).json({ error: 'Fee record not found' });

  const payAmt = Number(amount);
  const netDue = fee.total_amount - fee.discount_amount - fee.paid_amount;
  if (!Number.isFinite(payAmt) || payAmt <= 0 || payAmt > netDue) {
    return res.status(400).json({ error: `Payment amount must be between 1 and ${netDue}` });
  }

  const payment = await transaction(async () => {
    const tmpReceipt = `TMP-${crypto.randomUUID().slice(0, 10)}`;
    const pRes = await runQuery(
      `INSERT INTO payments (receipt_number, student_fee_id, student_id, amount, payment_method, transaction_ref, collected_by, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [tmpReceipt, fee.id, fee.student_id, payAmt, payment_method, transaction_ref || `TXN${Date.now()}`, req.user.id, remarks]
    );
    const receiptNo = `RCPT-${new Date().getFullYear()}-${String(pRes.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE payments SET receipt_number = ? WHERE id = ?', [receiptNo, pRes.lastInsertRowid]);

    const newPaid = fee.paid_amount + payAmt;
    const netTotal = fee.total_amount - fee.discount_amount;
    const newStatus = newPaid >= netTotal ? 'Paid' : 'Partial';
    await runQuery('UPDATE student_fees SET paid_amount = ?, status = ? WHERE id = ?', [newPaid, newStatus, fee.id]);

    return await queryOne('SELECT * FROM payments WHERE id = ?', [pRes.lastInsertRowid]);
  });

  const student = await queryOne('SELECT user_id FROM students WHERE id = ?', [fee.student_id]);
  await createNotification({
    userId: student?.user_id,
    title: 'Fee Payment Confirmed',
    message: `Payment of ₹${payAmt} received (${payment.receipt_number}).`,
    category: 'Fees',
    link: '/fees',
  });
  await logAudit(req, 'RECORD_PAYMENT', 'Fees', payment.id, `${payment.receipt_number}: ₹${payAmt}`);
  res.status(201).json({ payment });
});

router.put('/payments/:id', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const existing = await queryOne('SELECT * FROM payments WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Payment record not found' });

  const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [existing.student_fee_id]);
  if (!fee) return res.status(404).json({ error: 'Associated student fee ledger record not found' });

  const refunded = (await queryOne(
    "SELECT COALESCE(SUM(amount), 0) AS amt FROM fee_refunds WHERE payment_id = ? AND status IN ('Approved', 'Processed')",
    [existing.id]
  ))?.amt || 0;

  const b = req.body || {};
  const nextAmount = b.amount !== undefined ? Number(b.amount) : existing.amount;
  const nextMethod = b.payment_method !== undefined ? String(b.payment_method).trim() : existing.payment_method;
  const nextRef = b.transaction_ref !== undefined ? String(b.transaction_ref).trim() : existing.transaction_ref;
  const nextRemarks = b.remarks !== undefined ? String(b.remarks).trim() : existing.remarks;

  if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than zero' });
  }
  if (nextAmount < refunded) {
    return res.status(409).json({ error: `Cannot reduce payment below ₹${refunded} already approved/processed for refund` });
  }
  const paidWithoutThis = Math.max(0, Number(fee.paid_amount) - Number(existing.amount));
  const netTotal = Math.max(0, Number(fee.total_amount) - Number(fee.discount_amount));
  const maxAllowed = Math.max(0, netTotal - paidWithoutThis);
  if (nextAmount > maxAllowed) {
    return res.status(400).json({ error: `Updated payment amount cannot exceed remaining payable fee (₹${maxAllowed})` });
  }

  const nextPaid = paidWithoutThis + nextAmount;
  const nextStatus = computeLedgerStatus(fee, nextPaid, fee.discount_amount);

  await transaction(async () => {
    await runQuery(
      'UPDATE payments SET amount = ?, payment_method = ?, transaction_ref = ?, remarks = ? WHERE id = ?',
      [nextAmount, nextMethod || 'Online', nextRef || existing.transaction_ref, nextRemarks ?? '', existing.id]
    );
    await runQuery('UPDATE student_fees SET paid_amount = ?, status = ? WHERE id = ?', [nextPaid, nextStatus, fee.id]);
  });

  await logAudit(req, 'UPDATE_PAYMENT', 'Fees', existing.id, `${existing.receipt_number}: ₹${existing.amount} -> ₹${nextAmount}`);
  const updated = await queryOne(
    `SELECT p.*, s.register_number, s.full_name, sf.fee_type, sf.title
     FROM payments p
     JOIN students s ON s.id = p.student_id
     JOIN student_fees sf ON sf.id = p.student_fee_id
     WHERE p.id = ?`,
    [existing.id]
  );
  res.json({ payment: updated });
});

router.delete('/payments/:id', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const existing = await queryOne('SELECT * FROM payments WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Payment record not found' });

  const activeRefund = await queryOne(
    "SELECT id, status FROM fee_refunds WHERE payment_id = ? AND status IN ('Approved', 'Processed') LIMIT 1",
    [existing.id]
  );
  if (activeRefund) {
    return res.status(409).json({ error: 'Cannot delete a payment that has an Approved or Processed refund' });
  }

  await transaction(async () => {
    const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [existing.student_fee_id]);
    if (fee) {
      const nextPaid = Math.max(0, Number(fee.paid_amount) - Number(existing.amount));
      const nextStatus = computeLedgerStatus(fee, nextPaid, fee.discount_amount);
      await runQuery('UPDATE student_fees SET paid_amount = ?, status = ? WHERE id = ?', [nextPaid, nextStatus, fee.id]);
    }
    await runQuery('DELETE FROM fee_refunds WHERE payment_id = ?', [existing.id]);
    await runQuery('DELETE FROM payments WHERE id = ?', [existing.id]);
  });

  await logAudit(req, 'DELETE_PAYMENT', 'Fees', existing.id, `Reversed ${existing.receipt_number} (₹${existing.amount})`);
  res.json({ message: `Payment ${existing.receipt_number} deleted and fee ledger updated` });
});

router.get('/payments/:id/receipt', authenticate, authorizeStaffOrRoles(['Account'], ['Student']), async (req, res) => {
  const payment = await queryOne('SELECT * FROM payments WHERE id = ?', [req.params.id]);
  if (!payment) return res.status(404).json({ error: 'Receipt not found' });
  if (req.user.role === 'Student' && payment.student_id !== req.user.student_id) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [payment.student_fee_id]);
  const student = await queryOne(
    `SELECT s.*, d.name AS department_name, c.name AS course_name
     FROM students s
     JOIN departments d ON d.id = s.department_id
     JOIN courses c ON c.id = s.course_id
     WHERE s.id = ?`,
    [payment.student_id]
  );
  const settings = await queryOne('SELECT * FROM college_settings WHERE id = 1') || {};
  generateReceiptPdf(res, { payment, fee, student, settings });
});

const SCHOLARSHIP_SELECT = `
  SELECT sc.*, s.register_number, s.full_name, ay.label AS academic_year,
         sf.title AS fee_title, sf.total_amount AS fee_total_amount,
         sf.discount_amount AS fee_discount_amount, sf.paid_amount AS fee_paid_amount,
         fc.status AS concession_status, fc.amount AS waiver_amount
  FROM scholarships sc
  JOIN students s ON s.id = sc.student_id
  JOIN academic_years ay ON ay.id = sc.academic_year_id
  LEFT JOIN student_fees sf ON sf.id = sc.student_fee_id
  LEFT JOIN fee_concessions fc ON fc.id = sc.concession_id
`;

function computeWaiverRupees(targetFee, discountType, amount) {
  if (!targetFee) return 0;
  const maxAllowed = Math.max(0, Number(targetFee.total_amount) - Number(targetFee.discount_amount) - Number(targetFee.paid_amount));
  const raw = discountType === 'Percentage'
    ? Math.round(((Number(targetFee.total_amount) * amount) / 100) * 100) / 100
    : amount;
  return Math.max(0, Math.min(raw, maxAllowed));
}

router.get('/scholarships', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer'], ['Student', 'Parent']), async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.user.role === 'Student') {
    where.push('sc.student_id = ?');
    params.push(req.user.student_id || 0);
  } else if (req.user.role === 'Parent') {
    const ids = req.user.parent_student_ids || [];
    if (ids.length === 0) return res.json({ data: [] });
    where.push(`sc.student_id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  const rows = await queryAll(
    `${SCHOLARSHIP_SELECT}
     WHERE ${where.join(' AND ')}
     ORDER BY sc.id DESC`,
    params
  );
  res.json({ data: rows });
});

router.post('/scholarships', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer']), async (req, res) => {
  const b = req.body || {};
  const studentId = Number(b.student_id);
  const requestedFeeId = b.student_fee_id ? Number(b.student_fee_id) : null;
  const name = String(b.name || '').trim();
  const discountType = b.discount_type === 'Percentage' ? 'Percentage' : 'Fixed';
  const amount = Number(b.amount_or_percent);
  const requestedStatus = ['Pending Approval', 'Active', 'Inactive'].includes(b.status) ? b.status : 'Pending Approval';

  if (!studentId || !name || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'student_id, scholarship name, and positive benefit amount are required' });
  }
  if (discountType === 'Percentage' && amount > 100) {
    return res.status(400).json({ error: 'Percentage scholarship cannot exceed 100%' });
  }
  const student = await queryOne('SELECT id, user_id, academic_year_id FROM students WHERE id = ?', [studentId]);
  if (!student) return res.status(404).json({ error: 'Student not found' });

  let targetFee = null;
  if (requestedFeeId) {
    targetFee = await queryOne('SELECT * FROM student_fees WHERE id = ? AND student_id = ?', [requestedFeeId, studentId]);
    if (!targetFee) return res.status(404).json({ error: 'Selected student fee ledger record not found' });
  } else {
    targetFee = (await queryOne(
      'SELECT * FROM student_fees WHERE student_id = ? AND (total_amount - discount_amount - paid_amount) > 0 ORDER BY id DESC LIMIT 1',
      [studentId]
    )) || (await queryOne('SELECT * FROM student_fees WHERE student_id = ? ORDER BY id DESC LIMIT 1', [studentId]));
  }

  const ayId = Number(b.academic_year_id) || student.academic_year_id || (await queryOne('SELECT id FROM academic_years WHERE is_current = 1 LIMIT 1'))?.id || 1;
  const waiverAmount = computeWaiverRupees(targetFee, discountType, amount);
  const isDirectApprove = requestedStatus === 'Active' && canApproveFeeConcessions(req.user) && Boolean(targetFee && waiverAmount > 0);
  const initialScholarshipStatus = requestedStatus === 'Inactive'
    ? 'Inactive'
    : (isDirectApprove || !(targetFee && waiverAmount > 0) ? requestedStatus : 'Pending Approval');

  const scholId = await transaction(async () => {
    const r = await runQuery(
      `INSERT INTO scholarships (student_id, student_fee_id, name, discount_type, amount_or_percent, academic_year_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [studentId, targetFee?.id || null, name, discountType, amount, ayId, initialScholarshipStatus]
    );
    const createdId = r.lastInsertRowid;

    if (targetFee && waiverAmount > 0 && requestedStatus !== 'Inactive') {
      const conStatus = isDirectApprove ? 'Approved' : 'Pending Approval';
      const benefitLabel = discountType === 'Percentage' ? `${amount}%` : `₹${amount}`;
      const conRes = await runQuery(
        `INSERT INTO fee_concessions (student_fee_id, student_id, scholarship_id, concession_type, amount, reason, status, requested_by, approved_by, approved_at)
         VALUES (?, ?, ?, 'Scholarship Waiver', ?, ?, ?, ?, ?, ${isDirectApprove ? "datetime('now')" : 'NULL'})`,
        [
          targetFee.id,
          studentId,
          createdId,
          waiverAmount,
          `Scholarship: ${name} (${benefitLabel})`,
          conStatus,
          req.user.id,
          isDirectApprove ? req.user.id : null,
        ]
      );
      await runQuery('UPDATE scholarships SET concession_id = ? WHERE id = ?', [conRes.lastInsertRowid, createdId]);

      if (isDirectApprove) {
        const nextDiscount = Number(targetFee.discount_amount) + waiverAmount;
        const nextFeeStatus = computeLedgerStatus(targetFee, targetFee.paid_amount, nextDiscount);
        await runQuery('UPDATE student_fees SET discount_amount = ?, status = ? WHERE id = ?', [nextDiscount, nextFeeStatus, targetFee.id]);
      }
    }

    return createdId;
  });

  await logAudit(req, 'CREATE_SCHOLARSHIP', 'Fees', scholId, `${name} (${discountType} ${amount}, ${initialScholarshipStatus})`);
  res.status(201).json({
    scholarship: await queryOne(`${SCHOLARSHIP_SELECT} WHERE sc.id = ?`, [scholId]),
  });
});

router.put('/scholarships/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer']), async (req, res) => {
  const existing = await queryOne('SELECT * FROM scholarships WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Scholarship record not found' });
  if (existing.status === 'Revoked') {
    return res.status(409).json({ error: 'Revoked scholarships cannot be edited' });
  }
  const linkedCon = existing.concession_id
    ? await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [existing.concession_id])
    : null;
  if (linkedCon && linkedCon.status === 'Approved' && req.body?.status !== 'Inactive') {
    const bCheck = req.body || {};
    if (
      (bCheck.amount_or_percent !== undefined && Number(bCheck.amount_or_percent) !== Number(existing.amount_or_percent)) ||
      (bCheck.discount_type !== undefined && bCheck.discount_type !== existing.discount_type)
    ) {
      return res.status(409).json({ error: 'Approved scholarship fee deduction cannot be altered directly. Revoke it first.' });
    }
  }

  const b = req.body || {};
  const name = b.name !== undefined ? String(b.name).trim() : existing.name;
  const discountType = b.discount_type !== undefined
    ? (['Fixed', 'Percentage'].includes(b.discount_type) ? b.discount_type : null)
    : existing.discount_type;
  const amount = b.amount_or_percent !== undefined ? Number(b.amount_or_percent) : existing.amount_or_percent;
  const status = b.status !== undefined ? b.status : existing.status;

  if (!name || !discountType || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Valid name, discount_type (Fixed/Percentage), and positive amount are required' });
  }
  if (discountType === 'Percentage' && amount > 100) {
    return res.status(400).json({ error: 'Percentage scholarship cannot exceed 100%' });
  }
  if (!['Pending Approval', 'Active', 'Inactive', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be Pending Approval, Active, Inactive, or Rejected' });
  }

  await transaction(async () => {
    await runQuery(
      'UPDATE scholarships SET name=?, discount_type=?, amount_or_percent=?, status=? WHERE id=?',
      [name, discountType, amount, status, existing.id]
    );
    if (linkedCon && linkedCon.status === 'Pending Approval' && existing.student_fee_id) {
      const targetFee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [existing.student_fee_id]);
      const nextWaiver = computeWaiverRupees(targetFee, discountType, amount);
      const benefitLabel = discountType === 'Percentage' ? `${amount}%` : `₹${amount}`;
      if (nextWaiver > 0) {
        await runQuery(
          'UPDATE fee_concessions SET amount = ?, reason = ? WHERE id = ?',
          [nextWaiver, `Scholarship: ${name} (${benefitLabel})`, linkedCon.id]
        );
      }
    }
  });
  await logAudit(req, 'UPDATE_SCHOLARSHIP', 'Fees', existing.id, `${name} (${status})`);
  res.json({
    scholarship: await queryOne(`${SCHOLARSHIP_SELECT} WHERE sc.id = ?`, [existing.id]),
  });
});

router.patch('/scholarships/:id/revoke', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer']), async (req, res) => {
  const existing = await queryOne('SELECT * FROM scholarships WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Scholarship record not found' });
  if (existing.status === 'Revoked') {
    return res.status(409).json({ error: 'Scholarship is already revoked' });
  }
  const reason = String(req.body?.reason || req.body?.revoke_reason || 'Revoked by Finance Administration').trim();

  await transaction(async () => {
    const linkedCon = existing.concession_id
      ? await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [existing.concession_id])
      : await queryOne('SELECT * FROM fee_concessions WHERE scholarship_id = ? ORDER BY id DESC LIMIT 1', [existing.id]);

    if (linkedCon) {
      if (linkedCon.status === 'Approved') {
        const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [linkedCon.student_fee_id]);
        if (fee) {
          const nextDiscount = Math.max(0, Number(fee.discount_amount) - Number(linkedCon.amount));
          const nextStatus = computeLedgerStatus(fee, fee.paid_amount, nextDiscount);
          await runQuery('UPDATE student_fees SET discount_amount = ?, status = ? WHERE id = ?', [nextDiscount, nextStatus, fee.id]);
        }
      }
      await runQuery(
        "UPDATE fee_concessions SET status = 'Revoked', rejection_reason = ? WHERE id = ?",
        [`Revoked: ${reason}`, linkedCon.id]
      );
    }

    await runQuery(
      "UPDATE scholarships SET status = 'Revoked', revoke_reason = ?, revoked_by = ?, revoked_at = datetime('now') WHERE id = ?",
      [reason, req.user.id, existing.id]
    );
  });

  const stu = await queryOne('SELECT user_id FROM students WHERE id = ?', [existing.student_id]);
  if (stu?.user_id) {
    await createNotification({
      userId: stu.user_id,
      title: 'Scholarship Revoked',
      message: `${existing.name} has been revoked (${reason}). Your fee ledger has been updated accordingly.`,
      category: 'Fees',
      link: '/fees',
    });
  }
  await logAudit(req, 'REVOKE_SCHOLARSHIP', 'Fees', existing.id, `${existing.name}: ${reason}`);
  res.json({ scholarship: await queryOne(`${SCHOLARSHIP_SELECT} WHERE sc.id = ?`, [existing.id]) });
});

router.delete('/scholarships/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer']), async (req, res) => {
  const existing = await queryOne('SELECT * FROM scholarships WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Scholarship record not found' });
  const linkedCon = existing.concession_id
    ? await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [existing.concession_id])
    : null;
  if (existing.status === 'Active' && linkedCon?.status === 'Approved') {
    return res.status(409).json({ error: 'Active approved scholarship has reduced student fees. Please Revoke it first before deleting.' });
  }
  await transaction(async () => {
    await runQuery('UPDATE scholarships SET concession_id = NULL WHERE id = ?', [existing.id]);
    if (linkedCon && linkedCon.status !== 'Approved') {
      await runQuery('DELETE FROM fee_concessions WHERE id = ?', [linkedCon.id]);
    }
    await runQuery('DELETE FROM scholarships WHERE id = ?', [existing.id]);
  });
  await logAudit(req, 'DELETE_SCHOLARSHIP', 'Fees', existing.id, existing.name);
  res.json({ message: 'Scholarship deleted' });
});

// Fee Concessions (Request -> Principal / Finance Controller / Treasurer Approval)
router.get('/concessions', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer']), async (_req, res) => {
  const rows = await queryAll(
    `SELECT fc.*, s.register_number, s.full_name, sf.fee_type, sf.title, sf.total_amount,
            sc.name AS scholarship_name, sc.status AS scholarship_status,
            ru.full_name AS requested_by_name, au.full_name AS approved_by_name
     FROM fee_concessions fc
     JOIN students s ON s.id = fc.student_id
     JOIN student_fees sf ON sf.id = fc.student_fee_id
     LEFT JOIN scholarships sc ON sc.id = fc.scholarship_id
     LEFT JOIN users ru ON ru.id = fc.requested_by
     LEFT JOIN users au ON au.id = fc.approved_by
     ORDER BY fc.id DESC`
  );
  res.json({ data: rows });
});

router.post('/concessions', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const { student_fee_id, concession_type = 'Merit Waiver', amount, reason } = req.body || {};
  const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [Number(student_fee_id)]);
  if (!fee) return res.status(404).json({ error: 'Student fee ledger record not found' });
  const amt = Number(amount);
  const maxAllowed = Math.max(0, fee.total_amount - fee.discount_amount - fee.paid_amount);
  if (!Number.isFinite(amt) || amt <= 0 || amt > maxAllowed || !String(reason || '').trim()) {
    return res.status(400).json({ error: `Valid concession reason and amount (1 to ${maxAllowed}) are required` });
  }
  const ins = await runQuery(
    `INSERT INTO fee_concessions (student_fee_id, student_id, concession_type, amount, reason, requested_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [fee.id, fee.student_id, concession_type, amt, String(reason).trim(), req.user.id]
  );
  await logAudit(req, 'REQUEST_FEE_CONCESSION', 'Fees', ins.lastInsertRowid, `Fee #${fee.id}: ₹${amt}`);
  res.status(201).json({ concession: await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [ins.lastInsertRowid]) });
});

router.patch('/concessions/:id', authenticate, async (req, res) => {
  const canDecide = canApproveFeeConcessions(req.user);
  if (!canDecide) {
    return res.status(403).json({ error: 'Only Principal, Treasurer, Finance Controller, or Admin can approve fee concessions' });
  }
  const row = await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Concession request not found' });
  if (row.status !== 'Pending Approval') {
    return res.status(409).json({ error: `Concession request is already ${row.status}` });
  }
  if (Number(row.requested_by) === Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Separation of duties violation: requester cannot approve own fee concession request' });
  }

  const { status, rejection_reason = '' } = req.body || {};
  if (!['Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be Approved or Rejected' });
  }
  if (status === 'Rejected' && !String(rejection_reason).trim()) {
    return res.status(400).json({ error: 'rejection_reason is required when rejecting a concession' });
  }

  await transaction(async () => {
    await runQuery(
      "UPDATE fee_concessions SET status = ?, approved_by = ?, approved_at = datetime('now'), rejection_reason = ? WHERE id = ?",
      [status, req.user.id, status === 'Rejected' ? String(rejection_reason).trim() : null, row.id]
    );
    if (status === 'Approved') {
      const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [row.student_fee_id]);
      if (fee) {
        const nextDiscount = Number(fee.discount_amount) + Number(row.amount);
        const nextStatus = computeLedgerStatus(fee, fee.paid_amount, nextDiscount);
        await runQuery('UPDATE student_fees SET discount_amount = ?, status = ? WHERE id = ?', [nextDiscount, nextStatus, fee.id]);
      }
      if (row.scholarship_id) {
        await runQuery("UPDATE scholarships SET status = 'Active' WHERE id = ?", [row.scholarship_id]);
      }
    } else if (row.scholarship_id) {
      await runQuery(
        "UPDATE scholarships SET status = 'Rejected', revoke_reason = ? WHERE id = ?",
        [String(rejection_reason).trim(), row.scholarship_id]
      );
    }
  });
  await logAudit(req, status === 'Approved' ? 'APPROVE_CONCESSION' : 'REJECT_CONCESSION', 'Fees', row.id, `₹${row.amount}`);
  res.json({ concession: await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [row.id]) });
});

router.put('/concessions/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const row = await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Concession request not found' });
  if (row.status !== 'Pending Approval') {
    return res.status(409).json({ error: `Cannot edit concession request with status ${row.status}` });
  }
  if (Number(row.requested_by) !== Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only the requester or Admin can edit a pending concession request' });
  }
  const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [row.student_fee_id]);
  const maxAllowed = fee ? Math.max(0, fee.total_amount - fee.discount_amount - fee.paid_amount) : row.amount;
  const b = req.body || {};
  const concessionType = b.concession_type !== undefined ? String(b.concession_type).trim() : row.concession_type;
  const amt = b.amount !== undefined ? Number(b.amount) : row.amount;
  const reason = b.reason !== undefined ? String(b.reason).trim() : row.reason;
  if (!concessionType || !Number.isFinite(amt) || amt <= 0 || amt > maxAllowed || !reason) {
    return res.status(400).json({ error: `Valid concession type, reason, and amount (1 to ${maxAllowed}) are required` });
  }
  await runQuery(
    'UPDATE fee_concessions SET concession_type = ?, amount = ?, reason = ? WHERE id = ?',
    [concessionType, amt, reason, row.id]
  );
  await logAudit(req, 'UPDATE_FEE_CONCESSION', 'Fees', row.id, `${concessionType}: ₹${amt}`);
  res.json({ concession: await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [row.id]) });
});

router.delete('/concessions/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const row = await queryOne('SELECT * FROM fee_concessions WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Concession request not found' });
  if (row.status === 'Approved') {
    return res.status(409).json({ error: 'Approved fee concessions cannot be deleted' });
  }
  if (Number(row.requested_by) !== Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only the requester or Admin can delete this concession request' });
  }
  await transaction(async () => {
    if (row.scholarship_id) {
      await runQuery(
        "UPDATE scholarships SET concession_id = NULL, status = CASE WHEN status = 'Pending Approval' THEN 'Inactive' ELSE status END WHERE id = ?",
        [row.scholarship_id]
      );
    }
    await runQuery('DELETE FROM fee_concessions WHERE id = ?', [row.id]);
  });
  await logAudit(req, 'DELETE_FEE_CONCESSION', 'Fees', row.id, `₹${row.amount}`);
  res.json({ message: 'Concession request removed' });
});

// Fee Refunds Workflow
router.get('/refunds', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer']), async (_req, res) => {
  const rows = await queryAll(
    `SELECT fr.*, s.register_number, s.full_name, p.receipt_number, p.amount AS original_paid
     FROM fee_refunds fr
     JOIN students s ON s.id = fr.student_id
     JOIN payments p ON p.id = fr.payment_id
     ORDER BY fr.id DESC`
  );
  res.json({ data: rows });
});

router.post('/refunds', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const { payment_id, amount, reason } = req.body || {};
  const payment = await queryOne('SELECT * FROM payments WHERE id = ?', [Number(payment_id)]);
  if (!payment) return res.status(404).json({ error: 'Payment receipt not found' });
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0 || amt > payment.amount || !String(reason || '').trim()) {
    return res.status(400).json({ error: `Valid refund reason and amount (1 to ${payment.amount}) are required` });
  }
  const createdRefund = await transaction(async () => {
    const lockedPayment = await queryOne(
      `SELECT * FROM payments WHERE id = ?${isPostgres() ? ' FOR UPDATE' : ''}`,
      [payment.id]
    );
    const existingRefunds = await queryOne(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM fee_refunds WHERE payment_id = ? AND status != 'Rejected'",
      [lockedPayment.id]
    );
    if (Number(existingRefunds?.total || 0) + amt > Number(lockedPayment.amount)) {
      throw Object.assign(new Error('Cumulative refund amount exceeds original payment amount'), { status: 400 });
    }
    const ins = await runQuery(
      'INSERT INTO fee_refunds (payment_id, student_id, amount, reason, requested_by) VALUES (?, ?, ?, ?, ?)',
      [lockedPayment.id, lockedPayment.student_id, amt, String(reason).trim(), req.user.id]
    );
    return await queryOne('SELECT * FROM fee_refunds WHERE id = ?', [ins.lastInsertRowid]);
  });
  await logAudit(req, 'REQUEST_FEE_REFUND', 'Fees', createdRefund.id, `${payment.receipt_number}: ₹${amt}`);
  res.status(201).json({ refund: createdRefund });
});

router.patch('/refunds/:id', authenticate, async (req, res) => {
  const canAuthorize = req.user.role === 'Admin' || isPrincipal(req.user) || isTreasurer(req.user) || isFinanceController(req.user);
  if (!canAuthorize) {
    return res.status(403).json({ error: 'Only Finance Controller, Treasurer, Principal, or Admin can authorize fee refunds' });
  }
  const row = await queryOne('SELECT * FROM fee_refunds WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Refund request not found' });
  const { status, rejection_reason = '', refund_ref = '' } = req.body || {};
  if (!['Approved', 'Processed', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be Approved, Processed, or Rejected' });
  }
  if (Number(row.requested_by) === Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Separation of duties violation: requester cannot authorize own fee refund' });
  }
  if (status === 'Rejected' && !String(rejection_reason).trim()) {
    return res.status(400).json({ error: 'rejection_reason is required when rejecting a refund' });
  }
  if (row.status === 'Processed' || row.status === 'Rejected') {
    return res.status(409).json({ error: `Refund is already ${row.status} and cannot be modified` });
  }
  if (status === 'Processed' && row.status !== 'Approved') {
    return res.status(400).json({ error: 'Refund must be Approved before it can be Processed' });
  }

  await transaction(async () => {
    if (status === 'Processed') {
      const payment = await queryOne(
        `SELECT * FROM payments WHERE id = ?${isPostgres() ? ' FOR UPDATE' : ''}`,
        [row.payment_id]
      );
      if (!payment) throw Object.assign(new Error('Original payment not found'), { status: 404 });
      const processedSum = await queryOne(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM fee_refunds WHERE payment_id = ? AND status = 'Processed'",
        [row.payment_id]
      );
      if (Number(processedSum?.total || 0) + Number(row.amount) > Number(payment.amount)) {
        throw Object.assign(new Error('Cumulative processed refunds exceed original payment amount'), { status: 400 });
      }
      const upd = await runQuery(
        "UPDATE fee_refunds SET status = 'Processed', processed_by = ?, processed_at = datetime('now'), refund_ref = COALESCE(NULLIF(?, ''), 'RF-' || id) WHERE id = ? AND status = 'Approved'",
        [req.user.id, refund_ref, row.id]
      );
      if (!upd.changes) {
        throw Object.assign(new Error('Refund state changed concurrently; duplicate processing prevented'), { status: 409 });
      }
      const fee = await queryOne('SELECT * FROM student_fees WHERE id = ?', [payment.student_fee_id]);
      if (fee) {
        const nextPaid = Math.max(0, fee.paid_amount - row.amount);
        const netTotal = Math.max(0, fee.total_amount - fee.discount_amount);
        const nextStatus = nextPaid >= netTotal ? 'Paid' : nextPaid > 0 ? 'Partial' : 'Pending';
        await runQuery('UPDATE student_fees SET paid_amount = ?, status = ? WHERE id = ?', [nextPaid, nextStatus, fee.id]);
      }
    } else {
      await runQuery(
        "UPDATE fee_refunds SET status = ?, approved_by = ?, approved_at = datetime('now'), rejection_reason = ? WHERE id = ? AND status = 'Pending'",
        [status, req.user.id, status === 'Rejected' ? String(rejection_reason).trim() : null, row.id]
      );
    }
  });
  await logAudit(req, `REFUND_${status.toUpperCase()}`, 'Fees', row.id, `₹${row.amount}`);
  res.json({ refund: await queryOne('SELECT * FROM fee_refunds WHERE id = ?', [row.id]) });
});

router.put('/refunds/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const row = await queryOne('SELECT * FROM fee_refunds WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Refund request not found' });
  if (row.status !== 'Pending Approval') {
    return res.status(409).json({ error: `Cannot edit refund request with status ${row.status}` });
  }
  if (Number(row.requested_by) !== Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only the requester or Admin can edit a pending refund request' });
  }
  const payment = await queryOne('SELECT * FROM payments WHERE id = ?', [row.payment_id]);
  const maxAllowed = payment ? payment.amount : row.amount;
  const b = req.body || {};
  const amt = b.amount !== undefined ? Number(b.amount) : row.amount;
  const reason = b.reason !== undefined ? String(b.reason).trim() : row.reason;
  if (!Number.isFinite(amt) || amt <= 0 || amt > maxAllowed || !reason) {
    return res.status(400).json({ error: `Valid refund reason and amount (1 to ${maxAllowed}) are required` });
  }
  await runQuery('UPDATE fee_refunds SET amount = ?, reason = ? WHERE id = ?', [amt, reason, row.id]);
  await logAudit(req, 'UPDATE_FEE_REFUND', 'Fees', row.id, `₹${amt}`);
  res.json({ refund: await queryOne('SELECT * FROM fee_refunds WHERE id = ?', [row.id]) });
});

router.delete('/refunds/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const row = await queryOne('SELECT * FROM fee_refunds WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Refund request not found' });
  if (['Approved', 'Processed'].includes(row.status)) {
    return res.status(409).json({ error: `${row.status} fee refunds cannot be deleted` });
  }
  if (Number(row.requested_by) !== Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only the requester or Admin can delete this refund request' });
  }
  await runQuery('DELETE FROM fee_refunds WHERE id = ?', [row.id]);
  await logAudit(req, 'DELETE_FEE_REFUND', 'Fees', row.id, `₹${row.amount}`);
  res.json({ message: 'Refund request removed' });
});

// ── Department Fee Configuration CRUD ────────────────────────────────────────
// GET all configs (Finance staff + Admin)
router.get('/dept-configs', authenticate, authorizeStaffOrRoles(['Account']), async (_req, res) => {
  const rows = await queryAll('SELECT * FROM dept_fee_configs ORDER BY id ASC');
  res.json({ data: rows });
});

// PUT update a config (amount / label / description / is_active)
router.put('/dept-configs/:key', authenticate, authorizeStaffOrRoles(['Account']), async (req, res) => {
  const key = req.params.key;
  const cfg = await queryOne('SELECT * FROM dept_fee_configs WHERE config_key = ?', [key]);
  if (!cfg) return res.status(404).json({ error: 'Fee config not found' });
  const b = req.body || {};
  if (b.amount !== undefined && (isNaN(Number(b.amount)) || Number(b.amount) < 0)) {
    return res.status(400).json({ error: 'Amount must be a non-negative number' });
  }
  await runQuery(
    "UPDATE dept_fee_configs SET label = ?, amount = ?, description = ?, is_active = ?, updated_at = datetime('now') WHERE config_key = ?",
    [
      b.label ?? cfg.label,
      b.amount !== undefined ? Number(b.amount) : cfg.amount,
      b.description ?? cfg.description,
      b.is_active !== undefined ? (b.is_active ? 1 : 0) : cfg.is_active,
      key,
    ]
  );
  await logAudit(req, 'UPDATE_DEPT_FEE_CONFIG', 'Fees', cfg.id, `${key} → ₹${b.amount ?? cfg.amount}`);
  res.json({ config: await queryOne('SELECT * FROM dept_fee_configs WHERE config_key = ?', [key]) });
});

export default router;
