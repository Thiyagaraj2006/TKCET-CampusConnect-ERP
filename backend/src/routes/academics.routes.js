import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, authorizeAdminOrCao, authorizeRoles, isPrincipal, logAudit, resolveDepartmentScope } from '../middleware/auth.js';
import { safeClientError } from '../middleware/validate.js';

const router = createAsyncRouter();

router.get('/governance', authenticate, async (_req, res) => {
  const settings = await queryOne('SELECT college_name, short_name, tagline, logo_url FROM college_settings WHERE id = 1') || {};
  const trustees = await queryAll(
    `SELECT full_name AS name, staff_designation AS designation
     FROM users
     WHERE role_id = 6 AND is_active = 1
     ORDER BY id ASC`
  );
  const execLeaders = await queryAll(
    `SELECT st.full_name AS name, st.designation
     FROM staff st
     WHERE st.status = 'Active'
       AND (st.designation LIKE '%Principal%' OR st.designation LIKE '%Dean%' OR st.designation LIKE '%Chief Administrative%' OR st.designation LIKE '%HR Manager%')
     ORDER BY st.id ASC`
  );
  const management = [...trustees, ...execLeaders].map((item, idx) => ({ sno: idx + 1, ...item }));

  const departmentHeads = (await queryAll(
    `SELECT d.code AS deptCode, st.full_name AS name, st.designation
     FROM departments d
     JOIN staff st ON st.id = d.hod_staff_id
     WHERE st.status = 'Active'
     ORDER BY d.id ASC`
  )).map((item, idx) => ({ sno: idx + 1, ...item }));

  const administrativeOfficers = (await queryAll(
    `SELECT st.full_name AS name, st.designation
     FROM staff st
     WHERE st.status = 'Active'
       AND st.department_id IS NULL
       AND st.designation NOT LIKE '%Principal%'
       AND st.designation NOT LIKE '%Dean%'
       AND st.designation NOT LIKE '%Chief Administrative%'
     ORDER BY st.id ASC`
  )).map((item, idx) => ({ sno: idx + 1, ...item }));

  res.json({
    collegeName: settings.college_name || 'CampusConnect Institution',
    shortName: settings.short_name || 'ERP',
    motto: settings.tagline || '',
    logoUrl: settings.logo_url || '',
    management,
    departmentHeads,
    administrativeOfficers,
  });
});

// Departments
router.get('/departments', authenticate, async (_req, res) => {
  const rows = await queryAll(
    `SELECT d.*, st.full_name AS hod_name,
            (SELECT COUNT(*) FROM courses c WHERE c.department_id = d.id) AS course_count,
            (SELECT COUNT(*) FROM students s WHERE s.department_id = d.id AND s.status = 'Active') AS student_count,
            (SELECT COUNT(*) FROM staff f WHERE f.department_id = d.id AND f.status = 'Active') AS staff_count
     FROM departments d
     LEFT JOIN staff st ON st.id = d.hod_staff_id
     ORDER BY d.id ASC`
  );
  res.json({ data: rows });
});

router.post('/departments', authenticate, authorizeAdminOrCao, async (req, res) => {
  const { code, name, description, hod_staff_id, building, email, phone } = req.body || {};
  if (!code || !name) return res.status(400).json({ error: 'Code and name are required' });
  try {
    const r = await runQuery(
      'INSERT INTO departments (code, name, description, hod_staff_id, building, email, phone) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [code.toUpperCase(), name, description || '', hod_staff_id || null, building || '', email || '', phone || '']
    );
    await logAudit(req, 'CREATE_DEPARTMENT', 'Academics', r.lastInsertRowid, code);
    res.status(201).json({ department: await queryOne('SELECT * FROM departments WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to save record') });
  }
});

router.put('/departments/:id', authenticate, authorizeAdminOrCao, async (req, res) => {
  const id = Number(req.params.id);
  const ex = await queryOne('SELECT * FROM departments WHERE id = ?', [id]);
  if (!ex) return res.status(404).json({ error: 'Department not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE departments SET code=?, name=?, description=?, hod_staff_id=?, building=?, email=?, phone=? WHERE id=?',
    [b.code ?? ex.code, b.name ?? ex.name, b.description ?? ex.description, b.hod_staff_id !== undefined ? b.hod_staff_id : ex.hod_staff_id, b.building ?? ex.building, b.email ?? ex.email, b.phone ?? ex.phone, id]
  );
  res.json({ department: await queryOne('SELECT * FROM departments WHERE id = ?', [id]) });
});

router.delete('/departments/:id', authenticate, authorizeAdminOrCao, async (req, res) => {
  try {
    await runQuery('DELETE FROM departments WHERE id = ?', [req.params.id]);
    res.json({ message: 'Department deleted' });
  } catch {
    res.status(400).json({ error: 'Cannot delete department with linked courses or students' });
  }
});

// Courses
router.get('/courses', authenticate, async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const where = scope.departmentId ? 'WHERE c.department_id = ?' : '';
  const params = scope.departmentId ? [scope.departmentId] : [];
  const rows = await queryAll(
    `SELECT c.*, d.name AS department_name, d.code AS department_code,
            (SELECT COUNT(*) FROM students s WHERE s.course_id = c.id AND s.status = 'Active') AS student_count
     FROM courses c
     JOIN departments d ON d.id = c.department_id
     ${where}
     ORDER BY c.id ASC`,
    params
  );
  res.json({ data: rows });
});

router.post('/courses', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  if (req.user.role !== 'Admin' && !isPrincipal(req.user)) {
    return res.status(403).json({ error: 'Only Admin or Principal can create courses' });
  }
  const { department_id, code, name, degree_type, duration_years, total_semesters, intake_capacity, description } = req.body || {};
  const effectiveDeptId = department_id
    ? Number(department_id)
    : (isPrincipal(req.user) ? (req.user.department_id || (await queryOne('SELECT id FROM departments ORDER BY id LIMIT 1'))?.id || 1) : null);
  if (!effectiveDeptId || !code || !name) return res.status(400).json({ error: 'Code and name are required' });
  try {
    const r = await runQuery(
      'INSERT INTO courses (department_id, code, name, degree_type, duration_years, total_semesters, intake_capacity, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [effectiveDeptId, code.toUpperCase(), name, degree_type || 'UG', Number(duration_years || 4), Number(total_semesters || 8), Number(intake_capacity || 60), description || '']
    );
    await logAudit(req, 'CREATE_COURSE', 'Academics', r.lastInsertRowid, code.toUpperCase());
    res.status(201).json({ course: await queryOne('SELECT * FROM courses WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to save record') });
  }
});

router.put('/courses/:id', authenticate, authorizeRoles('Admin'), async (req, res) => {
  const id = Number(req.params.id);
  const ex = await queryOne('SELECT * FROM courses WHERE id = ?', [id]);
  if (!ex) return res.status(404).json({ error: 'Course not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE courses SET department_id=?, code=?, name=?, degree_type=?, duration_years=?, total_semesters=?, intake_capacity=?, description=? WHERE id=?',
    [b.department_id ?? ex.department_id, b.code ?? ex.code, b.name ?? ex.name, b.degree_type ?? ex.degree_type, b.duration_years ?? ex.duration_years, b.total_semesters ?? ex.total_semesters, b.intake_capacity ?? ex.intake_capacity, b.description ?? ex.description, id]
  );
  res.json({ course: await queryOne('SELECT * FROM courses WHERE id = ?', [id]) });
});

router.delete('/courses/:id', authenticate, authorizeRoles('Admin'), async (req, res) => {
  try {
    await runQuery('DELETE FROM courses WHERE id = ?', [req.params.id]);
    res.json({ message: 'Course deleted' });
  } catch {
    res.status(400).json({ error: 'Cannot delete course with linked records' });
  }
});

// Subjects
router.get('/subjects', authenticate, async (req, res) => {
  const { course_id = '', semester_number = '', department_id = '' } = req.query;
  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ['1=1'];
  const params = [];
  if (scope.departmentId) { where.push('sub.department_id = ?'); params.push(scope.departmentId); }
  if (course_id) { where.push('sub.course_id = ?'); params.push(Number(course_id)); }
  if (semester_number) { where.push('sub.semester_number = ?'); params.push(Number(semester_number)); }

  const rows = await queryAll(
    `SELECT sub.*, d.code AS department_code, c.name AS course_name
     FROM subjects sub
     JOIN departments d ON d.id = sub.department_id
     JOIN courses c ON c.id = sub.course_id
     WHERE ${where.join(' AND ')}
     ORDER BY sub.course_id, sub.semester_number, sub.code`,
    params
  );
  res.json({ data: rows });
});

router.post('/subjects', authenticate, authorizeRoles('Admin'), async (req, res) => {
  const b = req.body || {};
  if (!b.department_id || !b.course_id || !b.code || !b.name) {
    return res.status(400).json({ error: 'Department, course, code and name are required' });
  }
  try {
    const r = await runQuery(
      'INSERT INTO subjects (department_id, course_id, semester_number, code, name, credits, subject_type, max_internal, max_external, syllabus_summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [Number(b.department_id), Number(b.course_id), Number(b.semester_number || 1), b.code.toUpperCase(), b.name, Number(b.credits || 3), b.subject_type || 'Theory', Number(b.max_internal || 40), Number(b.max_external || 60), b.syllabus_summary || '']
    );
    res.status(201).json({ subject: await queryOne('SELECT * FROM subjects WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to save record') });
  }
});

router.put('/subjects/:id', authenticate, authorizeRoles('Admin'), async (req, res) => {
  const id = Number(req.params.id);
  const ex = await queryOne('SELECT * FROM subjects WHERE id = ?', [id]);
  if (!ex) return res.status(404).json({ error: 'Subject not found' });
  const b = req.body || {};
  try {
    await runQuery(
      `UPDATE subjects SET code=?, name=?, semester_number=?, credits=?, subject_type=?, max_internal=?, max_external=?, syllabus_summary=? WHERE id=?`,
      [b.code ? b.code.toUpperCase() : ex.code, b.name ?? ex.name, Number(b.semester_number ?? ex.semester_number), Number(b.credits ?? ex.credits), b.subject_type ?? ex.subject_type, Number(b.max_internal ?? ex.max_internal), Number(b.max_external ?? ex.max_external), b.syllabus_summary ?? ex.syllabus_summary, id]
    );
    res.json({ subject: await queryOne('SELECT * FROM subjects WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update subject') });
  }
});

router.delete('/subjects/:id', authenticate, authorizeRoles('Admin'), async (req, res) => {
  await runQuery('DELETE FROM subjects WHERE id = ?', [req.params.id]);
  res.json({ message: 'Subject deleted' });
});

// Academic metadata (years, semesters, sections, classrooms, allocations)
router.get('/metadata', authenticate, async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const deptWhere = scope.departmentId ? 'WHERE c.department_id = ?' : '';
  const deptParam = scope.departmentId ? [scope.departmentId] : [];
  res.json({
    academic_years: await queryAll('SELECT * FROM academic_years ORDER BY id DESC'),
    semesters: await queryAll('SELECT * FROM semesters ORDER BY number ASC'),
    sections: await queryAll(
      `SELECT sec.*, c.name AS course_name, c.department_id
       FROM sections sec JOIN courses c ON c.id = sec.course_id
       ${deptWhere}
       ORDER BY sec.id`,
      deptParam
    ),
    classrooms: await queryAll(
      `SELECT cr.*, d.code AS department_code FROM classrooms cr
       LEFT JOIN departments d ON d.id = cr.department_id
       ${scope.departmentId ? 'WHERE (cr.department_id = ? OR cr.department_id IS NULL)' : ''}
       ORDER BY cr.room_number`,
      deptParam
    ),
    allocations: await queryAll(
      `SELECT sa.*, sub.code AS subject_code, sub.name AS subject_name, sub.department_id,
              st.full_name AS faculty_name, sec.name AS section_name, sec.semester_number, c.name AS course_name
       FROM subject_allocations sa
       JOIN subjects sub ON sub.id = sa.subject_id
       JOIN staff st ON st.id = sa.staff_id
       JOIN sections sec ON sec.id = sa.section_id
       JOIN courses c ON c.id = sec.course_id
       ${scope.departmentId ? 'WHERE sub.department_id = ?' : ''}`,
      deptParam
    ),
  });
});

function canManageDeptResource(user, targetDepartmentId) {
  if (user.role === 'Admin' || user.is_institution_leader) return true;
  if (user.role === 'Faculty' && user.is_hod && user.department_id) {
    return Number(targetDepartmentId) === user.department_id;
  }
  return false;
}

router.post('/sections', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const { course_id, semester_number, name, room_number, capacity } = req.body || {};
  if (!course_id || !semester_number || !name) return res.status(400).json({ error: 'Course, semester and name required' });
  const course = await queryOne('SELECT department_id FROM courses WHERE id = ?', [Number(course_id)]);
  if (!course) return res.status(404).json({ error: 'Course not found' });
  if (!canManageDeptResource(req.user, course.department_id)) {
    return res.status(403).json({ error: 'HOD can only manage sections within their own department' });
  }
  try {
    const r = await runQuery(
      'INSERT INTO sections (course_id, semester_number, name, room_number, capacity) VALUES (?, ?, ?, ?, ?)',
      [Number(course_id), Number(semester_number), name.toUpperCase(), room_number || '', Number(capacity || 60)]
    );
    res.status(201).json({ section: await queryOne('SELECT * FROM sections WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to save record') });
  }
});

router.put('/sections/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const sec = await queryOne('SELECT sec.*, c.department_id FROM sections sec JOIN courses c ON c.id = sec.course_id WHERE sec.id = ?', [req.params.id]);
  if (!sec) return res.status(404).json({ error: 'Section not found' });
  if (!canManageDeptResource(req.user, sec.department_id)) {
    return res.status(403).json({ error: 'HOD can only update sections within their own department' });
  }
  const b = req.body || {};
  await runQuery(
    'UPDATE sections SET semester_number=?, name=?, room_number=?, capacity=? WHERE id=?',
    [Number(b.semester_number ?? sec.semester_number), b.name ? b.name.toUpperCase() : sec.name, b.room_number ?? sec.room_number, Number(b.capacity ?? sec.capacity), sec.id]
  );
  res.json({ section: await queryOne('SELECT * FROM sections WHERE id = ?', [sec.id]) });
});

router.delete('/sections/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const sec = await queryOne('SELECT sec.id, c.department_id FROM sections sec JOIN courses c ON c.id = sec.course_id WHERE sec.id = ?', [req.params.id]);
  if (!sec) return res.status(404).json({ error: 'Section not found' });
  if (!canManageDeptResource(req.user, sec.department_id)) {
    return res.status(403).json({ error: 'HOD can only delete sections in their own department' });
  }
  await runQuery('DELETE FROM sections WHERE id = ?', [req.params.id]);
  res.json({ message: 'Section deleted' });
});

router.post('/classrooms', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const { room_number, building, room_type = 'Lecture Hall', capacity = 60, department_id } = req.body || {};
  if (!room_number || !building) return res.status(400).json({ error: 'Room number and building required' });
  if (req.user.role === 'Faculty' && !req.user.is_hod) {
    return res.status(403).json({ error: 'Only Admin or Department HOD can manage classrooms' });
  }
  if (req.user.role === 'Faculty' && req.user.is_hod && department_id && Number(department_id) !== req.user.department_id) {
    return res.status(403).json({ error: 'HOD can only manage classrooms for their own department' });
  }
  const targetDeptId = req.user.is_hod && req.user.role === 'Faculty' ? req.user.department_id : (department_id ? Number(department_id) : null);
  try {
    const r = await runQuery(
      'INSERT INTO classrooms (room_number, building, room_type, capacity, department_id) VALUES (?, ?, ?, ?, ?)',
      [room_number.toUpperCase(), building, room_type, Number(capacity), targetDeptId]
    );
    res.status(201).json({ classroom: await queryOne('SELECT * FROM classrooms WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to save record') });
  }
});

router.put('/classrooms/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const room = await queryOne('SELECT * FROM classrooms WHERE id = ?', [req.params.id]);
  if (!room) return res.status(404).json({ error: 'Classroom not found' });
  if (!canManageDeptResource(req.user, room.department_id)) {
    return res.status(403).json({ error: 'HOD can only update classrooms assigned to their own department' });
  }
  const b = req.body || {};
  await runQuery(
    'UPDATE classrooms SET room_number=?, building=?, room_type=?, capacity=? WHERE id=?',
    [b.room_number ? b.room_number.toUpperCase() : room.room_number, b.building ?? room.building, b.room_type ?? room.room_type, Number(b.capacity ?? room.capacity), room.id]
  );
  res.json({ classroom: await queryOne('SELECT * FROM classrooms WHERE id = ?', [room.id]) });
});

router.delete('/classrooms/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const room = await queryOne('SELECT * FROM classrooms WHERE id = ?', [req.params.id]);
  if (!room) return res.status(404).json({ error: 'Classroom not found' });
  if (!canManageDeptResource(req.user, room.department_id)) {
    return res.status(403).json({ error: 'HOD can only delete classrooms assigned to their own department' });
  }
  await runQuery('DELETE FROM classrooms WHERE id = ?', [req.params.id]);
  res.json({ message: 'Classroom deleted' });
});

router.post('/allocations', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const { subject_id, staff_id, section_id, academic_year_id } = req.body || {};
  if (!subject_id || !staff_id || !section_id) return res.status(400).json({ error: 'Subject, faculty, and section required' });

  const sub = await queryOne('SELECT department_id FROM subjects WHERE id = ?', [Number(subject_id)]);
  const sec = await queryOne('SELECT c.department_id FROM sections sec JOIN courses c ON c.id = sec.course_id WHERE sec.id = ?', [Number(section_id)]);
  if (!sub || !sec) return res.status(404).json({ error: 'Subject or section not found' });

  if (!canManageDeptResource(req.user, sub.department_id) || !canManageDeptResource(req.user, sec.department_id)) {
    return res.status(403).json({ error: 'HOD can only manage faculty allocations for their own department' });
  }

  const ay = academic_year_id || (await queryOne('SELECT id FROM academic_years WHERE is_current = 1'))?.id || 2;
  try {
    await runQuery(
      `INSERT INTO subject_allocations (subject_id, staff_id, section_id, academic_year_id)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(subject_id, section_id, academic_year_id) DO UPDATE SET staff_id = excluded.staff_id`,
      [Number(subject_id), Number(staff_id), Number(section_id), Number(ay)]
    );
    const saved = await queryOne(
      'SELECT id FROM subject_allocations WHERE subject_id = ? AND section_id = ? AND academic_year_id = ?',
      [Number(subject_id), Number(section_id), Number(ay)]
    );
    res.status(201).json({ id: saved?.id, message: 'Subject allocated to faculty' });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to save record') });
  }
});

router.delete('/allocations/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const alloc = await queryOne(
    'SELECT sa.id, sub.department_id FROM subject_allocations sa JOIN subjects sub ON sub.id = sa.subject_id WHERE sa.id = ?',
    [req.params.id]
  );
  if (!alloc) return res.status(404).json({ error: 'Allocation not found' });
  if (!canManageDeptResource(req.user, alloc.department_id)) {
    return res.status(403).json({ error: 'HOD can only remove allocations in their own department' });
  }
  await runQuery('DELETE FROM subject_allocations WHERE id = ?', [req.params.id]);
  res.json({ message: 'Faculty allocation removed' });
});

export default router;
