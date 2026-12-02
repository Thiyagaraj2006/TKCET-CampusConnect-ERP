import { createAsyncRouter } from '../utils/asyncRouter.js';
import bcrypt from 'bcryptjs';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeRoles, isPrincipal, logAudit, resolveDepartmentScope } from '../middleware/auth.js';

const router = createAsyncRouter();

const isHrManager = (user) =>
  Boolean(user && (user.role === 'Admin' || user.is_cao || (user.role === 'Staff' && /\bhr\b/i.test(user.staff_designation || ''))));

router.get('/overview', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const deptWhere = scope.departmentId ? 'WHERE jr.department_id = ?' : '';
  const deptArg = scope.departmentId ? [scope.departmentId] : [];

  const requisitions = await queryAll(
    `SELECT jr.*, d.code AS department_code, d.name AS department_name,
            ru.full_name AS requested_by_name, au.full_name AS approved_by_name
     FROM job_requisitions jr
     LEFT JOIN departments d ON d.id = jr.department_id
     LEFT JOIN users ru ON ru.id = jr.requested_by
     LEFT JOIN users au ON au.id = jr.approved_by
     ${deptWhere}
     ORDER BY jr.id DESC`,
    deptArg
  );
  const applicants = await queryAll(
    `SELECT ja.*, jr.req_number, jr.title AS requisition_title, d.code AS department_code
     FROM job_applicants ja
     JOIN job_requisitions jr ON jr.id = ja.requisition_id
     LEFT JOIN departments d ON d.id = jr.department_id
     ${scope.departmentId ? 'WHERE jr.department_id = ?' : ''}
     ORDER BY ja.id DESC`,
    deptArg
  );

  res.json({
    requisitions,
    applicants,
    canApproveRequisition: req.user.role === 'Admin' || req.user.role === 'Management' || isPrincipal(req.user),
    canManageRecruitment: isHrManager(req.user) || req.user.is_hod || req.user.is_institution_leader,
  });
});

router.post('/requisitions', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const { title, department_id = null, staff_category = 'Faculty', vacancies = 1, salary_band = '', justification = '' } = req.body || {};
  if (!String(title || '').trim() || !String(justification || '').trim()) {
    return res.status(400).json({ error: 'Job title and justification are required' });
  }
  const effDept = req.user.is_hod && req.user.department_id ? req.user.department_id : (department_id ? Number(department_id) : null);
  const created = await transaction(async () => {
    const tmp = `REQ-${Date.now()}`;
    const r = await runQuery(
      `INSERT INTO job_requisitions (req_number, title, department_id, staff_category, vacancies, salary_band, justification, requested_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [tmp, String(title).trim(), effDept, staff_category, Math.max(1, Number(vacancies || 1)), salary_band, String(justification).trim(), req.user.id]
    );
    const reqNo = `REQ-${new Date().getFullYear()}-${String(r.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE job_requisitions SET req_number = ? WHERE id = ?', [reqNo, r.lastInsertRowid]);
    return await queryOne('SELECT * FROM job_requisitions WHERE id = ?', [r.lastInsertRowid]);
  });
  await logAudit(req, 'CREATE_REQUISITION', 'Recruitment', created.id, `${created.req_number}: ${created.title}`);
  res.status(201).json({ requisition: created });
});

router.patch('/requisitions/:id/decide', authenticate, async (req, res) => {
  if (!(req.user.role === 'Admin' || req.user.role === 'Management' || isPrincipal(req.user))) {
    return res.status(403).json({ error: 'Only Principal, Management, or Admin can approve recruitment requisitions' });
  }
  const row = await queryOne('SELECT * FROM job_requisitions WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Job requisition not found' });
  if (Number(row.requested_by) === Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Self-approval violation: requester cannot approve own requisition' });
  }
  const { decision, rejection_reason = '' } = req.body || {};
  if (!['Open', 'Rejected', 'Closed'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be Open, Rejected, or Closed' });
  }
  if (decision === 'Rejected' && !String(rejection_reason).trim()) {
    return res.status(400).json({ error: 'rejection_reason is required' });
  }
  await runQuery(
    "UPDATE job_requisitions SET status = ?, approved_by = ?, approved_at = datetime('now'), rejection_reason = ? WHERE id = ?",
    [decision, req.user.id, decision === 'Rejected' ? String(rejection_reason).trim() : null, row.id]
  );
  await logAudit(req, 'DECIDE_REQUISITION', 'Recruitment', row.id, `${row.req_number} -> ${decision}`);
  res.json({ requisition: await queryOne('SELECT * FROM job_requisitions WHERE id = ?', [row.id]) });
});

router.post('/applicants', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const { requisition_id, full_name, email, phone, qualification, experience_years = 0 } = req.body || {};
  const jr = await queryOne("SELECT * FROM job_requisitions WHERE id = ? AND status = 'Open'", [Number(requisition_id)]);
  if (!jr) return res.status(404).json({ error: 'Open job requisition not found' });
  if (!full_name || !email || !phone || !qualification) {
    return res.status(400).json({ error: 'Applicant name, email, phone, and qualification are required' });
  }
  const ins = await runQuery(
    'INSERT INTO job_applicants (requisition_id, full_name, email, phone, qualification, experience_years) VALUES (?, ?, ?, ?, ?, ?)',
    [jr.id, full_name, email, phone, qualification, Number(experience_years || 0)]
  );
  await logAudit(req, 'ADD_JOB_APPLICANT', 'Recruitment', ins.lastInsertRowid, `${full_name} for ${jr.req_number}`);
  res.status(201).json({ applicant: await queryOne('SELECT * FROM job_applicants WHERE id = ?', [ins.lastInsertRowid]) });
});

router.patch('/applicants/:id', authenticate, async (req, res) => {
  if (!(req.user.role === 'Admin' || isHrManager(req.user) || isPrincipal(req.user) || req.user.role === 'Management')) {
    return res.status(403).json({ error: 'Only HR Manager, Principal, Management, or Admin can update applicant records' });
  }
  const app = await queryOne('SELECT * FROM job_applicants WHERE id = ?', [req.params.id]);
  if (!app) return res.status(404).json({ error: 'Applicant not found' });
  const { stage, interview_notes = app.interview_notes, offered_salary = app.offered_salary, rejection_reason = '' } = req.body || {};
  if (!['Applied', 'Shortlisted', 'Interview', 'Recommended', 'Appointed', 'Rejected'].includes(stage)) {
    return res.status(400).json({ error: 'Invalid recruitment stage' });
  }
  if (stage === 'Appointed' && !(req.user.role === 'Admin' || req.user.role === 'Management' || isPrincipal(req.user))) {
    return res.status(403).json({ error: 'Final employee appointment requires Principal, Management, or Admin approval' });
  }
  if (stage === 'Rejected' && !String(rejection_reason).trim()) {
    return res.status(400).json({ error: 'rejection_reason is required when rejecting an applicant' });
  }
  await runQuery(
    'UPDATE job_applicants SET stage = ?, interview_notes = ?, offered_salary = ?, approved_by = ?, rejection_reason = ? WHERE id = ?',
    [stage, interview_notes, offered_salary, stage === 'Appointed' ? req.user.id : app.approved_by, stage === 'Rejected' ? String(rejection_reason).trim() : null, app.id]
  );
  await logAudit(req, 'UPDATE_APPLICANT_STAGE', 'Recruitment', app.id, `${app.full_name} -> ${stage}`);
  res.json({ applicant: await queryOne('SELECT * FROM job_applicants WHERE id = ?', [app.id]) });
});

router.post('/applicants/:id/onboard', authenticate, async (req, res) => {
  if (!(req.user.role === 'Admin' || isHrManager(req.user) || isPrincipal(req.user))) {
    return res.status(403).json({ error: 'Only HR Manager, Principal, or Admin can onboard an appointed candidate' });
  }
  const app = await queryOne('SELECT * FROM job_applicants WHERE id = ?', [req.params.id]);
  if (!app) return res.status(404).json({ error: 'Applicant not found' });
  if (app.stage !== 'Appointed') return res.status(400).json({ error: 'Candidate must be Appointed before onboarding to Staff Directory' });
  const existingStaff = await queryOne('SELECT id FROM staff WHERE LOWER(email) = LOWER(?)', [app.email]);
  if (existingStaff) return res.status(409).json({ error: 'Employee record already exists for this candidate email' });

  const reqRow = await queryOne('SELECT * FROM job_requisitions WHERE id = ?', [app.requisition_id]);
  const created = await transaction(async () => {
    const roleId = reqRow?.staff_category === 'Faculty' ? 2 : 3;
    const hash = bcrypt.hashSync('Campus@123', 10);
    const uname = app.email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '') + Date.now().toString().slice(-3);
    const uRes = await runQuery(
      'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation, must_change_password) VALUES (?, ?, ?, ?, ?, ?, 1)',
      [uname, app.email, hash, app.full_name, roleId, reqRow?.title || 'Lecturer']
    );
    const tmpEmp = `TMP-${Date.now()}`;
    const sRes = await runQuery(
      `INSERT INTO staff (user_id, employee_id, full_name, email, phone, department_id, staff_category, designation, qualification, experience_years, joining_date, basic_salary, allowances, deductions, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now'), ?, 10000, 2500, 'Active')`,
      [uRes.lastInsertRowid, tmpEmp, app.full_name, app.email, app.phone, reqRow?.department_id || null, reqRow?.staff_category || 'Faculty', reqRow?.title || 'Faculty', app.qualification, Number(app.experience_years || 0), Number(app.offered_salary || 55000)]
    );
    const empId = `${reqRow?.staff_category === 'Faculty' ? 'FAC' : 'STF'}${String(sRes.lastInsertRowid).padStart(3, '0')}`;
    await runQuery('UPDATE staff SET employee_id = ? WHERE id = ?', [empId, sRes.lastInsertRowid]);
    return await queryOne('SELECT * FROM staff WHERE id = ?', [sRes.lastInsertRowid]);
  });
  await logAudit(req, 'ONBOARD_CANDIDATE', 'Recruitment', created.id, `${app.full_name} onboarded as ${created.employee_id}`);
  res.status(201).json({ staff: created });
});

router.delete('/requisitions/:id', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const row = await queryOne('SELECT * FROM job_requisitions WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Requisition not found' });
  if (row.status !== 'Pending Approval') return res.status(409).json({ error: 'Only pending requisitions can be deleted' });
  if (Number(row.requested_by) !== Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only requester or Admin can remove pending requisition' });
  }
  await runQuery('DELETE FROM job_requisitions WHERE id = ?', [row.id]);
  await logAudit(req, 'DELETE_REQUISITION', 'Recruitment', row.id, row.req_number);
  res.json({ message: 'Requisition withdrawn' });
});

router.delete('/applicants/:id', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const row = await queryOne('SELECT * FROM job_applicants WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Applicant not found' });
  if (row.stage === 'Appointed') return res.status(409).json({ error: 'Cannot delete an appointed candidate record' });
  await runQuery('DELETE FROM job_applicants WHERE id = ?', [row.id]);
  await logAudit(req, 'DELETE_APPLICANT', 'Recruitment', row.id, row.full_name);
  res.json({ message: 'Candidate removed' });
});

export default router;
