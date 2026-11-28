import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, authorizeRoles, authorizeStaffOrRoles, createNotification, logAudit, resolveDepartmentScope } from '../middleware/auth.js';
import { safeClientError } from '../middleware/validate.js';

const router = createAsyncRouter();

router.get('/overview', authenticate, async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const companies = await queryAll('SELECT * FROM companies ORDER BY id DESC');
  const jobs = await queryAll(
    `SELECT j.*, c.name AS company_name, c.industry,
            (SELECT COUNT(*) FROM placement_applications pa WHERE pa.job_id = j.id) AS applicant_count
     FROM jobs j JOIN companies c ON c.id = j.company_id
     ORDER BY j.drive_date ASC`
  );

  let appWhere = '1=1';
  let appParams = [];
  if (req.user.role === 'Student') {
    appWhere = 'pa.student_id = ?';
    appParams = [req.user.student_id || 0];
  } else if (scope.departmentId) {
    appWhere = 's.department_id = ?';
    appParams = [scope.departmentId];
  }
  const applications = await queryAll(
    `SELECT pa.*, j.title AS job_title, j.package_lpa, c.name AS company_name,
            s.register_number, s.full_name, d.code AS department_code, s.department_id
     FROM placement_applications pa
     JOIN jobs j ON j.id = pa.job_id
     JOIN companies c ON c.id = j.company_id
     JOIN students s ON s.id = pa.student_id
     JOIN departments d ON d.id = s.department_id
     WHERE ${appWhere}
     ORDER BY pa.applied_at DESC`,
    appParams
  );

  const stats = await queryOne(
    `SELECT COUNT(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN 1 END) AS total_placed,
            COALESCE(MAX(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN pa.offer_package_lpa END), 0) AS highest_package,
            COALESCE(ROUND(AVG(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN pa.offer_package_lpa END), 2), 0) AS avg_package
     FROM placement_applications pa
     JOIN students s ON s.id = pa.student_id
     ${scope.departmentId ? 'WHERE s.department_id = ?' : ''}`,
    scope.departmentId ? [scope.departmentId] : []
  );

  const deptBreakdown = await queryAll(
    `SELECT d.code AS department, COUNT(pa.id) AS placed
     FROM placement_applications pa
     JOIN students s ON s.id = pa.student_id
     JOIN departments d ON d.id = s.department_id
     WHERE pa.status IN ('Selected','Offer Accepted')
     GROUP BY d.id, d.code`
  );

  const deptReport = req.user.role === 'Student'
    ? null
    : {
        summary: await queryOne(
          `SELECT COUNT(*) AS total_applications,
                  COUNT(CASE WHEN pa.status IN ('Shortlisted','Interview') THEN 1 END) AS in_process,
                  COUNT(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN 1 END) AS selected_count,
                  COALESCE(MAX(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN pa.offer_package_lpa END), 0) AS highest_lpa,
                  COALESCE(ROUND(AVG(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN pa.offer_package_lpa END), 2), 0) AS avg_lpa
           FROM placement_applications pa
           JOIN students s ON s.id = pa.student_id
           ${scope.departmentId ? 'WHERE s.department_id = ?' : ''}`,
          scope.departmentId ? [scope.departmentId] : []
        ),
        companyWise: await queryAll(
          `SELECT c.name AS company_name, j.title AS job_title, j.package_lpa,
                  COUNT(pa.id) AS applicants,
                  SUM(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN 1 ELSE 0 END) AS selected
           FROM placement_applications pa
           JOIN jobs j ON j.id = pa.job_id
           JOIN companies c ON c.id = j.company_id
           JOIN students s ON s.id = pa.student_id
           ${scope.departmentId ? 'WHERE s.department_id = ?' : ''}
           GROUP BY j.id, c.name`,
          scope.departmentId ? [scope.departmentId] : []
        ),
        departmentWise: await queryAll(
          `SELECT d.id AS department_id, d.code AS department_code, d.name AS department_name,
                  (SELECT COUNT(*) FROM students st WHERE st.department_id = d.id AND st.status = 'Active') AS total_students,
                  COUNT(pa.id) AS applicants,
                  COUNT(CASE WHEN pa.status IN ('Shortlisted','Interview') THEN 1 END) AS in_process,
                  COUNT(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN 1 END) AS placed_students,
                  ROUND(
                    100.0 * COUNT(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN 1 END) /
                    MAX(1, (SELECT COUNT(*) FROM students st WHERE st.department_id = d.id AND st.status = 'Active')),
                    1
                  ) AS placement_percentage,
                  COALESCE(MAX(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN pa.offer_package_lpa END), 0) AS highest_lpa,
                  COALESCE(ROUND(AVG(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN pa.offer_package_lpa END), 2), 0) AS avg_lpa
           FROM departments d
           LEFT JOIN students s ON s.department_id = d.id
           LEFT JOIN placement_applications pa ON pa.student_id = s.id
           ${scope.departmentId ? 'WHERE d.id = ?' : ''}
           GROUP BY d.id
           ORDER BY placed_students DESC, d.code ASC`,
          scope.departmentId ? [scope.departmentId] : []
        ),
      };

  res.json({ companies, jobs, applications, stats, deptBreakdown, deptReport });
});

router.post('/companies', authenticate, authorizeStaffOrRoles(['Placement']), async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.industry || !b.hr_name || !b.hr_email) {
    return res.status(400).json({ error: 'Company name, industry, HR name and HR email required' });
  }
  try {
    const r = await runQuery(
      'INSERT INTO companies (name, industry, website, hr_name, hr_email, hr_phone, location) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [b.name, b.industry, b.website || '', b.hr_name, b.hr_email, b.hr_phone || '', b.location || '']
    );
    await logAudit(req, 'CREATE_COMPANY', 'Placements', r.lastInsertRowid, b.name);
    res.status(201).json({ company: await queryOne('SELECT * FROM companies WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to register company') });
  }
});

router.put('/companies/:id', authenticate, authorizeStaffOrRoles(['Placement']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM companies WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Company not found' });
  const b = req.body || {};
  try {
    await runQuery(
      'UPDATE companies SET name = ?, industry = ?, website = ?, hr_name = ?, hr_email = ?, hr_phone = ?, location = ? WHERE id = ?',
      [
        b.name ?? existing.name,
        b.industry ?? existing.industry,
        b.website ?? existing.website,
        b.hr_name ?? existing.hr_name,
        b.hr_email ?? existing.hr_email,
        b.hr_phone ?? existing.hr_phone,
        b.location ?? existing.location,
        id,
      ]
    );
    await logAudit(req, 'UPDATE_COMPANY', 'Placements', id, b.name ?? existing.name);
    res.json({ company: await queryOne('SELECT * FROM companies WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update company') });
  }
});

router.delete('/companies/:id', authenticate, authorizeStaffOrRoles(['Placement']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM companies WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Company not found' });
  await runQuery('DELETE FROM companies WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_COMPANY', 'Placements', id, existing.name);
  res.json({ message: 'Company deleted' });
});

router.post('/jobs', authenticate, authorizeStaffOrRoles(['Placement']), async (req, res) => {
  const b = req.body || {};
  if (!b.company_id || !b.title || !b.package_lpa || !b.drive_date || !b.deadline) {
    return res.status(400).json({ error: 'Company, title, package, drive date and deadline required' });
  }
  const r = await runQuery(
    'INSERT INTO jobs (company_id, title, package_lpa, min_cgpa, eligible_departments, required_skills, drive_date, deadline, location, description, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [Number(b.company_id), b.title, Number(b.package_lpa), Number(b.min_cgpa || 6.0), b.eligible_departments || 'All', b.required_skills || '', b.drive_date, b.deadline, b.location || '', b.description || '', b.status || 'Open']
  );
  await createNotification({
    roleTarget: 'Student',
    title: 'New Placement Drive Posted',
    message: `${b.title} (${b.package_lpa} LPA) - Apply before ${b.deadline}.`,
    category: 'Placements',
    link: '/placements',
  });
  await logAudit(req, 'CREATE_JOB_DRIVE', 'Placements', r.lastInsertRowid, b.title);
  res.status(201).json({ job: await queryOne('SELECT * FROM jobs WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/jobs/:id', authenticate, authorizeStaffOrRoles(['Placement']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM jobs WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Placement drive not found' });
  const b = req.body || {};
  if (b.status && !['Open', 'Closed', 'Completed'].includes(b.status)) {
    return res.status(400).json({ error: 'Invalid drive status' });
  }
  await runQuery(
    `UPDATE jobs SET company_id = ?, title = ?, package_lpa = ?, min_cgpa = ?, eligible_departments = ?,
     required_skills = ?, drive_date = ?, deadline = ?, location = ?, description = ?, status = ? WHERE id = ?`,
    [
      b.company_id !== undefined ? Number(b.company_id) : existing.company_id,
      b.title ?? existing.title,
      b.package_lpa !== undefined ? Number(b.package_lpa) : existing.package_lpa,
      b.min_cgpa !== undefined ? Number(b.min_cgpa) : existing.min_cgpa,
      b.eligible_departments ?? existing.eligible_departments,
      b.required_skills ?? existing.required_skills,
      b.drive_date ?? existing.drive_date,
      b.deadline ?? existing.deadline,
      b.location ?? existing.location,
      b.description ?? existing.description,
      b.status ?? existing.status,
      id,
    ]
  );
  await logAudit(req, 'UPDATE_JOB_DRIVE', 'Placements', id, `${b.title ?? existing.title} (${b.status ?? existing.status})`);
  res.json({ job: await queryOne('SELECT * FROM jobs WHERE id = ?', [id]) });
});

router.delete('/jobs/:id', authenticate, authorizeStaffOrRoles(['Placement']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM jobs WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Placement drive not found' });
  await runQuery('DELETE FROM jobs WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_JOB_DRIVE', 'Placements', id, existing.title);
  res.json({ message: 'Placement drive deleted' });
});

router.post('/apply', authenticate, authorizeRoles('Student'), async (req, res) => {
  const { job_id, resume_url = '' } = req.body || {};
  const job = await queryOne('SELECT * FROM jobs WHERE id = ?', [Number(job_id)]);
  if (!job || job.status !== 'Open') return res.status(400).json({ error: 'Job drive is not open for applications' });

  try {
    const r = await runQuery(
      'INSERT INTO placement_applications (job_id, student_id, resume_url) VALUES (?, ?, ?)',
      [job.id, req.user.student_id, resume_url || null]
    );
    res.status(201).json({ application: await queryOne('SELECT * FROM placement_applications WHERE id = ?', [r.lastInsertRowid]) });
  } catch {
    res.status(400).json({ error: 'You have already applied to this drive' });
  }
});

router.patch('/applications/:id', authenticate, authorizeStaffOrRoles(['Placement']), async (req, res) => {
  const id = Number(req.params.id);
  const app = await queryOne('SELECT pa.*, s.user_id, j.title, j.package_lpa FROM placement_applications pa JOIN students s ON s.id = pa.student_id JOIN jobs j ON j.id = pa.job_id WHERE pa.id = ?', [id]);
  if (!app) return res.status(404).json({ error: 'Application not found' });

  const b = req.body || {};
  const nextStatus = b.status ?? app.status;
  const parsedApt = b.aptitude_score !== undefined && b.aptitude_score !== '' && b.aptitude_score !== null
    ? Number(b.aptitude_score)
    : (b.aptitude_score === '' ? null : app.aptitude_score);
  const parsedOffer = b.offer_package_lpa !== undefined && b.offer_package_lpa !== '' && b.offer_package_lpa !== null
    ? Number(b.offer_package_lpa)
    : (['Selected', 'Offer Accepted'].includes(nextStatus) ? (app.offer_package_lpa ?? app.package_lpa) : null);

  await runQuery(
    'UPDATE placement_applications SET aptitude_score=?, interview_round=?, status=?, offer_package_lpa=?, offer_letter_ref=? WHERE id=?',
    [
      parsedApt,
      b.interview_round ?? app.interview_round,
      nextStatus,
      parsedOffer,
      b.offer_letter_ref ?? app.offer_letter_ref,
      id,
    ]
  );

  await createNotification({
    userId: app.user_id,
    title: 'Placement Status Updated',
    message: `${app.title}: ${nextStatus} (${b.interview_round ?? app.interview_round}).`,
    category: 'Placements',
    link: '/placements',
  });
  await logAudit(req, 'UPDATE_PLACEMENT', 'Placements', id, `Status -> ${nextStatus}`);
  res.json({ message: 'Application updated', application: await queryOne('SELECT * FROM placement_applications WHERE id = ?', [id]) });
});

router.delete('/applications/:id', authenticate, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM placement_applications WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Application not found' });

  const isManager = req.user.role === 'Admin' || req.user.is_institution_leader || (req.user.role === 'Staff' && /placement|tpo|\bhr\b/i.test(req.user.staff_designation || ''));
  const isOwnPending = req.user.role === 'Student' && req.user.student_id === existing.student_id && existing.status === 'Applied';
  if (!isManager && !isOwnPending) {
    return res.status(403).json({ error: 'Only Placement Officer or the applicant (while Applied) can remove this application' });
  }
  await runQuery('DELETE FROM placement_applications WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_PLACEMENT_APPLICATION', 'Placements', id, `Removed application ${id}`);
  res.json({ message: 'Application removed' });
});

export default router;
