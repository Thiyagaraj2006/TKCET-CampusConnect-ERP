import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizePermission, isPrincipal, logAudit } from '../middleware/auth.js';

const router = createAsyncRouter();

const canAccessDeanScope = (user, scope) =>
  Boolean(user && (user.role === 'Admin' || isPrincipal(user) || user.dean_scope === scope || (scope === 'academics' && user.is_vice_principal)));

router.get('/overview', authenticate, async (req, res) => {
  const scope = req.query.scope || req.user.dean_scope || (req.user.is_vice_principal ? 'academics' : null);
  const canReadAll = req.user.role === 'Admin' || isPrincipal(req.user) || req.user.is_core_management || req.user.role === 'Faculty';

  if (!canReadAll && req.user.role !== 'Student') {
    return res.status(403).json({ error: 'Dean portal access restricted' });
  }

  const research = await queryAll(
    `SELECT rp.*, d.code AS department_code, d.name AS department_name, st.full_name AS pi_name
     FROM research_projects rp
     LEFT JOIN departments d ON d.id = rp.department_id
     LEFT JOIN staff st ON st.id = rp.principal_investigator_staff_id
     ORDER BY rp.id DESC`
  );

  const grievances = req.user.role === 'Student'
    ? await queryAll('SELECT * FROM student_grievances WHERE student_id = ? ORDER BY id DESC', [req.user.student_id || 0])
    : await queryAll(
        `SELECT sg.*, s.register_number, s.full_name AS student_name, d.code AS department_code
         FROM student_grievances sg
         JOIN students s ON s.id = sg.student_id
         JOIN departments d ON d.id = s.department_id
         ORDER BY sg.id DESC`
      );

  const academicSummary = await queryAll(
    `SELECT d.id, d.code, d.name,
            COUNT(DISTINCT s.id) AS student_count,
            COUNT(DISTINCT st.id) AS faculty_count
     FROM departments d
     LEFT JOIN students s ON s.department_id = d.id AND s.status = 'Active'
     LEFT JOIN staff st ON st.department_id = d.id AND st.staff_category = 'Faculty'
     GROUP BY d.id
     ORDER BY d.id ASC`
  );

  res.json({
    activeScope: scope || 'academics',
    research,
    grievances,
    academicSummary,
    capabilities: {
      canManageResearch: canAccessDeanScope(req.user, 'research'),
      canManageGrievances: canAccessDeanScope(req.user, 'student_affairs'),
      canManageAcademics: canAccessDeanScope(req.user, 'academics'),
    },
  });
});

// Research & Innovation (Dean – Research & Innovation / Faculty submitters)
router.post('/research', authenticate, authorizePermission('research.manage', 'deans.research', 'academics.view'), async (req, res) => {
  const { title, project_type = 'Sponsored Grant', department_id = null, funding_agency = '', grant_amount = 0 } = req.body || {};
  if (!String(title || '').trim()) return res.status(400).json({ error: 'Project title is required' });
  const created = await transaction(async () => {
    const tmp = `RND-${Date.now()}`;
    const r = await runQuery(
      `INSERT INTO research_projects (project_code, title, project_type, department_id, principal_investigator_staff_id, funding_agency, grant_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tmp, String(title).trim(), project_type, department_id || req.user.department_id || null, req.user.staff_id || null, funding_agency, Number(grant_amount || 0)]
    );
    const code = `RND-${new Date().getFullYear()}-${String(r.lastInsertRowid).padStart(3, '0')}`;
    await runQuery('UPDATE research_projects SET project_code = ? WHERE id = ?', [code, r.lastInsertRowid]);
    return await queryOne('SELECT * FROM research_projects WHERE id = ?', [r.lastInsertRowid]);
  });
  await logAudit(req, 'CREATE_RESEARCH_PROJECT', 'Deans', created.id, `${created.project_code}: ${created.title}`);
  res.status(201).json({ project: created });
});

router.patch('/research/:id', authenticate, async (req, res) => {
  if (!canAccessDeanScope(req.user, 'research')) {
    return res.status(403).json({ error: 'Only Dean – Research & Innovation, Principal, or Admin can decide research proposals' });
  }
  const row = await queryOne('SELECT * FROM research_projects WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Research record not found' });
  const { status, dean_remarks = '' } = req.body || {};
  if (!['Under Review', 'Sanctioned', 'Published', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid research decision status' });
  }
  if (status === 'Rejected' && !String(dean_remarks).trim()) {
    return res.status(400).json({ error: 'dean_remarks is required when rejecting a research submission' });
  }
  await runQuery(
    'UPDATE research_projects SET status = ?, dean_remarks = ?, reviewed_by = ? WHERE id = ?',
    [status, dean_remarks || null, req.user.id, row.id]
  );
  await logAudit(req, 'DECIDE_RESEARCH_PROJECT', 'Deans', row.id, `${row.project_code} -> ${status}`);
  res.json({ project: await queryOne('SELECT * FROM research_projects WHERE id = ?', [row.id]) });
});

// Student Affairs Grievances & Disciplinary Portal
router.post('/grievances', authenticate, async (req, res) => {
  const studentId = req.user.role === 'Student' ? req.user.student_id : Number(req.body?.student_id);
  const { category = 'Academic', subject, description, severity = 'Normal' } = req.body || {};
  if (!studentId || !String(subject || '').trim() || !String(description || '').trim()) {
    return res.status(400).json({ error: 'Student, subject, and description are required' });
  }
  const created = await transaction(async () => {
    const tmp = `GRV-${Date.now()}`;
    const r = await runQuery(
      `INSERT INTO student_grievances (ticket_number, student_id, category, subject, description, severity)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tmp, studentId, category, String(subject).trim(), String(description).trim(), severity]
    );
    const ticket = `GRV-${new Date().getFullYear()}-${String(r.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE student_grievances SET ticket_number = ? WHERE id = ?', [ticket, r.lastInsertRowid]);
    return await queryOne('SELECT * FROM student_grievances WHERE id = ?', [r.lastInsertRowid]);
  });
  await logAudit(req, 'SUBMIT_GRIEVANCE', 'Deans', created.id, `${created.ticket_number}: ${created.category}`);
  res.status(201).json({ grievance: created });
});

router.patch('/grievances/:id', authenticate, async (req, res) => {
  if (!canAccessDeanScope(req.user, 'student_affairs')) {
    return res.status(403).json({ error: 'Only Dean – Student Affairs, Principal, or Admin can resolve student grievances' });
  }
  const row = await queryOne('SELECT * FROM student_grievances WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Grievance ticket not found' });
  const { status, resolution_notes = '' } = req.body || {};
  if (!['In Review', 'Resolved', 'Escalated', 'Dismissed'].includes(status)) {
    return res.status(400).json({ error: 'Invalid grievance status' });
  }
  if (['Resolved', 'Dismissed'].includes(status) && !String(resolution_notes).trim()) {
    return res.status(400).json({ error: 'resolution_notes is required to close a grievance' });
  }
  await runQuery(
    `UPDATE student_grievances
     SET status = ?, resolution_notes = ?, handled_by = ?,
         resolved_at = CASE WHEN ? IN ('Resolved','Dismissed') THEN datetime('now') ELSE resolved_at END
     WHERE id = ?`,
    [status, resolution_notes || null, req.user.id, status, row.id]
  );
  await logAudit(req, 'UPDATE_GRIEVANCE', 'Deans', row.id, `${row.ticket_number} -> ${status}`);
  res.json({ grievance: await queryOne('SELECT * FROM student_grievances WHERE id = ?', [row.id]) });
});

export default router;
