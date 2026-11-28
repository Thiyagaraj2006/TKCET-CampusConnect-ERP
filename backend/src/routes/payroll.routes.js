import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import {
  authenticate,
  authorizeRoles,
  authorizeStaffOrRoles,
  isFinanceController,
  isTreasurer,
  logAudit,
  resolveDepartmentScope,
} from '../middleware/auth.js';
import { generatePayslipPdf } from '../utils/pdfGenerator.js';

const router = createAsyncRouter();

/** Shared CSE helper for payroll administration & overview visibility. */
function isPayrollManager(user) {
  if (!user) return false;
  return (
    user.role === 'Admin' ||
    user.is_institution_leader ||
    ((user.role === 'Staff' || user.role === 'Management') && /hr|account|finance|treasurer/i.test(user.staff_designation || ''))
  );
}

function canApprovePayroll(user) {
  if (!user) return false;
  return (
    user.role === 'Admin' ||
    user.is_principal ||
    user.is_cao ||
    isFinanceController(user) ||
    isTreasurer(user)
  );
}

router.get('/', authenticate, authorizeStaffOrRoles(['HR', 'Account'], ['Faculty', 'Staff', 'Management']), async (req, res) => {
  const { pay_month = '' } = req.query;
  const isHrAdmin = isPayrollManager(req.user);

  const where = ['1=1'];
  const params = [];
  if (!isHrAdmin) {
    where.push('p.staff_id = ?');
    params.push(req.user.staff_id || 0);
  }
  if (pay_month) { where.push('p.pay_month = ?'); params.push(pay_month); }

  const rows = await queryAll(
    `SELECT p.*, s.employee_id, s.full_name, s.designation, s.staff_category, d.code AS department_code,
            au.full_name AS approved_by_name, pu.full_name AS processed_by_name
     FROM payroll p
     JOIN staff s ON s.id = p.staff_id
     LEFT JOIN departments d ON d.id = s.department_id
     LEFT JOIN users au ON au.id = p.approved_by
     LEFT JOIN users pu ON pu.id = p.processed_by
     WHERE ${where.join(' AND ')}
     ORDER BY p.pay_month DESC, s.employee_id ASC`,
    params
  );

  res.json({
    data: rows,
    canManage: isHrAdmin,
    canApprove: canApprovePayroll(req.user),
    canViewDeptReport: isHrAdmin || (req.user.is_hod && Boolean(req.user.department_id)),
  });
});

router.get('/dept-report', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const isHrAdmin = isPayrollManager(req.user);
  if (!isHrAdmin && !(req.user.is_hod && req.user.department_id)) {
    return res.status(403).json({ error: 'Department payroll report is restricted to Admin, HR/Finance, Management, and Department HODs' });
  }

  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const { pay_month = '' } = req.query;
  const where = ['1=1'];
  const params = [];
  if (scope.departmentId) { where.push('s.department_id = ?'); params.push(scope.departmentId); }
  if (pay_month) { where.push('p.pay_month = ?'); params.push(pay_month); }

  const rows = await queryAll(
    `SELECT p.*, s.employee_id, s.full_name, s.designation, s.staff_category, d.code AS department_code, d.name AS department_name
     FROM payroll p
     JOIN staff s ON s.id = p.staff_id
     LEFT JOIN departments d ON d.id = s.department_id
     WHERE ${where.join(' AND ')}
     ORDER BY p.pay_month DESC, s.employee_id ASC`,
    params
  );

  const summary = await queryOne(
    `SELECT COUNT(*) AS records_count,
            COALESCE(SUM(p.gross_salary), 0) AS total_gross,
            COALESCE(SUM(p.deductions + p.tax_amount + p.leave_deduction), 0) AS total_deductions,
            COALESCE(SUM(p.net_salary), 0) AS total_net,
            COUNT(CASE WHEN p.payment_status = 'Paid' THEN 1 END) AS paid_count
     FROM payroll p
     JOIN staff s ON s.id = p.staff_id
     WHERE ${where.join(' AND ')}`,
    params
  );

  res.json({ summary, data: rows });
});

router.post('/generate', authenticate, authorizeStaffOrRoles(['HR', 'Account']), async (req, res) => {
  const { pay_month, default_bonus = 0 } = req.body || {};
  if (!pay_month) return res.status(400).json({ error: 'pay_month (YYYY-MM) is required' });

  const taxPct = (await queryOne('SELECT tax_percentage FROM college_settings WHERE id = 1'))?.tax_percentage ?? 10;
  const staffList = await queryAll("SELECT * FROM staff WHERE status = 'Active'");
  let generatedCount = 0;

  await transaction(async () => {
    for (const st of staffList) {
      const exists = await queryOne('SELECT id FROM payroll WHERE staff_id = ? AND pay_month = ?', [st.id, pay_month]);
      if (exists) continue;

      const leaveDays = (await queryOne(
        `SELECT COALESCE(SUM(days_count), 0) AS days FROM staff_leaves
         WHERE staff_id = ? AND status = 'Approved' AND substr(start_date, 1, 7) = ?`,
        [st.id, pay_month]
      ))?.days || 0;

      const perDay = st.basic_salary / 30;
      const leaveDeduction = Number((Math.max(0, leaveDays - 1) * perDay).toFixed(2));
      const bonus = Number(default_bonus || 0);
      const gross = Number((st.basic_salary + st.allowances + bonus).toFixed(2));
      const tax = Number(((gross * taxPct) / 100).toFixed(2));
      const net = Number(Math.max(0, gross - st.deductions - tax - leaveDeduction).toFixed(2));
      const payslipNo = `PAY-${pay_month.replace('-', '')}-${st.employee_id}`;

      await runQuery(
        `INSERT INTO payroll (staff_id, pay_month, basic_salary, allowances, bonuses, deductions, tax_amount, leave_deduction, gross_salary, net_salary, payment_status, approval_status, payslip_number, processed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 'Pending Finance', ?, ?)`,
        [st.id, pay_month, st.basic_salary, st.allowances, bonus, st.deductions, tax, leaveDeduction, gross, net, payslipNo, req.user.id]
      );
      generatedCount++;
    }
  });

  await logAudit(req, 'GENERATE_PAYROLL', 'Payroll', pay_month, `Generated ${generatedCount} payslips`);
  res.status(201).json({ message: `Generated ${generatedCount} payroll records for ${pay_month}` });
});

router.patch('/:id/approve', authenticate, async (req, res) => {
  if (!canApprovePayroll(req.user)) {
    return res.status(403).json({ error: 'Only Finance Controller, Treasurer, Principal, or Admin can approve payroll' });
  }
  const payslip = await queryOne('SELECT * FROM payroll WHERE id = ?', [req.params.id]);
  if (!payslip) return res.status(404).json({ error: 'Payslip not found' });

  const { decision = 'Approved', rejection_reason = '' } = req.body || {};
  if (!['Approved', 'Rejected'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be Approved or Rejected' });
  }
  if (req.user.staff_id && Number(payslip.staff_id) === Number(req.user.staff_id)) {
    return res.status(403).json({ error: 'Self-approval violation: cannot approve or reject your own payroll record' });
  }
  if (payslip.processed_by && Number(payslip.processed_by) === Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Separation of duties violation: payroll preparer cannot approve the same payslip' });
  }
  if (payslip.payment_status === 'Paid') {
    return res.status(409).json({ error: 'Paid salary records cannot be re-decided' });
  }
  if (decision === 'Rejected' && !String(rejection_reason).trim()) {
    return res.status(400).json({ error: 'A rejection_reason is required when rejecting payroll' });
  }

  await runQuery(
    "UPDATE payroll SET approval_status = ?, approved_by = ?, approved_at = datetime('now'), rejection_reason = ? WHERE id = ?",
    [decision, req.user.id, decision === 'Rejected' ? String(rejection_reason).trim() : null, req.params.id]
  );
  await logAudit(req, decision === 'Approved' ? 'APPROVE_PAYROLL' : 'REJECT_PAYROLL', 'Payroll', req.params.id, decision === 'Rejected' ? rejection_reason : 'Approved for disbursement');
  res.json({ message: `Payroll ${decision}`, approval_status: decision });
});

router.patch('/:id/pay', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller', 'Treasurer']), async (req, res) => {
  const payslip = await queryOne('SELECT * FROM payroll WHERE id = ?', [req.params.id]);
  if (!payslip) return res.status(404).json({ error: 'Payslip not found' });

  if (payslip.payment_status === 'Paid') {
    return res.status(409).json({ error: 'Salary has already been disbursed for this payslip' });
  }
  if (req.user.staff_id && Number(payslip.staff_id) === Number(req.user.staff_id)) {
    return res.status(403).json({ error: 'Self-disbursement violation: cannot release salary to your own account' });
  }
  if (payslip.approval_status !== 'Approved') {
    return res.status(400).json({ error: 'Payroll must be approved by Finance Controller / Treasurer / Principal before disbursement' });
  }

  await runQuery(
    "UPDATE payroll SET payment_status = 'Paid', approval_status = 'Paid', paid_by = ?, paid_date = date('now') WHERE id = ?",
    [req.user.id, req.params.id]
  );
  await logAudit(req, 'PAY_SALARY', 'Payroll', req.params.id, 'Disbursed Paid');
  res.json({ message: 'Salary marked as Paid' });
});

router.get('/:id/payslip', authenticate, async (req, res) => {
  const payslip = await queryOne('SELECT * FROM payroll WHERE id = ?', [req.params.id]);
  if (!payslip) return res.status(404).json({ error: 'Payslip not found' });

  const isHrAdmin = isPayrollManager(req.user);
  if (!isHrAdmin && req.user.staff_id !== payslip.staff_id) {
    return res.status(403).json({ error: 'Access denied to another employee payslip' });
  }

  const staff = await queryOne(
    'SELECT s.*, d.name AS department_name FROM staff s LEFT JOIN departments d ON d.id = s.department_id WHERE s.id = ?',
    [payslip.staff_id]
  );
  const settings = await queryOne('SELECT * FROM college_settings WHERE id = 1') || {};
  generatePayslipPdf(res, { payslip, staff, settings });
});

export default router;
