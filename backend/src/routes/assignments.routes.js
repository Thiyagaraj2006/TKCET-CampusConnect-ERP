import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, authorizeRoles, createNotification, isPrincipal, logAudit, resolveDepartmentScope } from '../middleware/auth.js';

const router = createAsyncRouter();

router.use(authenticate, async (req, res, next) => {
  if (isPrincipal(req.user)) {
    return res.status(403).json({ error: 'Assignments & Academic Activities option is not enabled for Principal' });
  }
  next();
});

router.get('/', authenticate, async (req, res) => {
  const { subject_id = '', section_id = '', department_id = '' } = req.query;
  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ['1=1'];
  const params = [];

  if (req.user.role === 'Student' && req.user.student_profile?.section_id) {
    where.push('a.section_id = ?');
    params.push(req.user.student_profile.section_id);
  } else if (req.user.role === 'Faculty' && req.user.staff_id && !req.user.is_hod) {
    where.push('a.faculty_staff_id = ?');
    params.push(req.user.staff_id);
  } else if (scope.departmentId) {
    where.push('sub.department_id = ?');
    params.push(scope.departmentId);
  }
  if (subject_id) { where.push('a.subject_id = ?'); params.push(Number(subject_id)); }
  if (section_id) { where.push('a.section_id = ?'); params.push(Number(section_id)); }

  const assignments = await queryAll(
    `SELECT a.*, sub.code AS subject_code, sub.name AS subject_name,
            sec.name AS section_name, c.name AS course_name, st.full_name AS faculty_name,
            (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id) AS submission_count
     FROM assignments a
     JOIN subjects sub ON sub.id = a.subject_id
     JOIN sections sec ON sec.id = a.section_id
     JOIN courses c ON c.id = sec.course_id
     JOIN staff st ON st.id = a.faculty_staff_id
     WHERE ${where.join(' AND ')}
     ORDER BY a.deadline ASC`,
    params
  );

  if (req.user.role === 'Student' && req.user.student_id) {
    const mySubs = await queryAll('SELECT * FROM submissions WHERE student_id = ?', [req.user.student_id]);
    const subMap = new Map(mySubs.map((s) => [s.assignment_id, s]));
    return res.json({
      data: assignments.map((a) => ({ ...a, my_submission: subMap.get(a.id) || null })),
    });
  }

  const assignedAllocations = req.user.staff_id
    ? await queryAll(
        `SELECT sa.subject_id, sa.section_id, sub.code AS subject_code, sub.name AS subject_name,
                sec.name AS section_name, sec.semester_number, c.name AS course_name
         FROM subject_allocations sa
         JOIN subjects sub ON sub.id = sa.subject_id
         JOIN sections sec ON sec.id = sa.section_id
         JOIN courses c ON c.id = sec.course_id
         WHERE sa.staff_id = ?`,
        [req.user.staff_id]
      )
    : [];

  res.json({ data: assignments, assigned_allocations: assignedAllocations });
});

router.post('/', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const b = req.body || {};
  const facultyStaffId = req.user.staff_id || Number(b.faculty_staff_id);
  if (!b.title || !b.subject_id || !b.section_id || !b.description || !b.deadline || !facultyStaffId) {
    return res.status(400).json({ error: 'All assignment fields are required' });
  }

  // Enforce Faculty/HOD can only create assignments for subjects assigned to them
  if (req.user.role === 'Faculty') {
    const allocated = await queryOne(
      'SELECT id FROM subject_allocations WHERE staff_id = ? AND subject_id = ? AND section_id = ?',
      [req.user.staff_id, Number(b.subject_id), Number(b.section_id)]
    );
    if (!allocated) {
      return res.status(403).json({
        error: 'Access denied: you can only create assignments for subjects and sections assigned to you',
      });
    }
  }

  const r = await runQuery(
    `INSERT INTO assignments (title, subject_id, section_id, faculty_staff_id, description, attachment_url, deadline, max_marks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [b.title, Number(b.subject_id), Number(b.section_id), facultyStaffId, b.description, b.attachment_url || null, b.deadline, Number(b.max_marks || 20)]
  );

  const students = await queryAll('SELECT user_id FROM students WHERE section_id = ?', [Number(b.section_id)]);
  for (const s of students) {
    await createNotification({
      userId: s.user_id,
      title: 'New Assignment Published',
      message: `${b.title} is due on ${b.deadline}.`,
      category: 'Assignments',
      link: '/assignments',
    });
  }

  await logAudit(req, 'CREATE_ASSIGNMENT', 'Assignments', r.lastInsertRowid, b.title);
  res.status(201).json({ assignment: await queryOne('SELECT * FROM assignments WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const existing = await queryOne(
    'SELECT a.*, sub.department_id FROM assignments a JOIN subjects sub ON sub.id = a.subject_id WHERE a.id = ?',
    [req.params.id]
  );
  if (!existing) return res.status(404).json({ error: 'Assignment not found' });
  if (req.user.role === 'Faculty' && existing.faculty_staff_id !== req.user.staff_id && !(req.user.is_hod && req.user.department_id === existing.department_id)) {
    return res.status(403).json({ error: 'Only the creator, HOD, or Admin can edit this assignment' });
  }
  const b = req.body || {};
  await runQuery(
    'UPDATE assignments SET title=?, description=?, deadline=?, max_marks=? WHERE id=?',
    [b.title ?? existing.title, b.description ?? existing.description, b.deadline ?? existing.deadline, Number(b.max_marks ?? existing.max_marks), existing.id]
  );
  await logAudit(req, 'UPDATE_ASSIGNMENT', 'Assignments', existing.id, b.title ?? existing.title);
  res.json({ assignment: await queryOne('SELECT * FROM assignments WHERE id = ?', [existing.id]) });
});

router.delete('/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const existing = await queryOne(
    'SELECT a.*, sub.department_id FROM assignments a JOIN subjects sub ON sub.id = a.subject_id WHERE a.id = ?',
    [req.params.id]
  );
  if (!existing) return res.status(404).json({ error: 'Assignment not found' });
  if (req.user.role === 'Faculty' && existing.faculty_staff_id !== req.user.staff_id && !(req.user.is_hod && req.user.department_id === existing.department_id)) {
    return res.status(403).json({ error: 'Only the creator, HOD, or Admin can delete this assignment' });
  }
  await runQuery('DELETE FROM assignments WHERE id = ?', [existing.id]);
  await logAudit(req, 'DELETE_ASSIGNMENT', 'Assignments', existing.id, existing.title);
  res.json({ message: 'Assignment deleted' });
});

router.get('/:id/submissions', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const assignment = await queryOne(
    `SELECT a.*, sub.department_id
     FROM assignments a JOIN subjects sub ON sub.id = a.subject_id
     WHERE a.id = ?`,
    [req.params.id]
  );
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });

  if (req.user.role === 'Faculty' && !req.user.is_institution_leader) {
    const isOwner = assignment.faculty_staff_id === req.user.staff_id;
    const isHodOfDept = req.user.is_hod && req.user.department_id === assignment.department_id;
    const isAllocated = Boolean(await queryOne(
      'SELECT id FROM subject_allocations WHERE staff_id = ? AND subject_id = ? AND section_id = ?',
      [req.user.staff_id || 0, assignment.subject_id, assignment.section_id]
    ));
    if (!isOwner && !isHodOfDept && !isAllocated) {
      return res.status(403).json({ error: 'Access denied to submissions outside your assigned subjects' });
    }
  }

  const rows = await queryAll(
    `SELECT sub.*, st.register_number, st.full_name
     FROM submissions sub
     JOIN students st ON st.id = sub.student_id
     WHERE sub.assignment_id = ?
     ORDER BY sub.submitted_at DESC`,
    [req.params.id]
  );
  res.json({ data: rows });
});

router.post('/:id/submit', authenticate, authorizeRoles('Student'), async (req, res) => {
  const assignmentId = Number(req.params.id);
  const assignment = await queryOne('SELECT * FROM assignments WHERE id = ?', [assignmentId]);
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
  if (req.user.student_profile?.section_id && assignment.section_id !== req.user.student_profile.section_id) {
    return res.status(403).json({ error: 'You can only submit assignments for your own class section' });
  }

  const { submission_text = '', file_url = '' } = req.body || {};
  if (!submission_text && !file_url) {
    return res.status(400).json({ error: 'Please provide submission text or attach a file' });
  }

  const isLate = new Date() > new Date(assignment.deadline) ? 1 : 0;

  await runQuery(
    `INSERT INTO submissions (assignment_id, student_id, submission_text, file_url, is_late, status, submitted_at)
     VALUES (?, ?, ?, ?, ?, 'Submitted', datetime('now'))
     ON CONFLICT(assignment_id, student_id) DO UPDATE SET
       submission_text = excluded.submission_text,
       file_url = excluded.file_url,
       is_late = excluded.is_late,
       status = 'Submitted',
       submitted_at = datetime('now')`,
    [assignmentId, req.user.student_id, submission_text, file_url || null, isLate]
  );

  res.json({ message: isLate ? 'Submitted (marked as late)' : 'Assignment submitted successfully' });
});

router.patch('/submissions/:submissionId/evaluate', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const { marks_obtained, feedback, status = 'Evaluated' } = req.body || {};
  const sub = await queryOne(
    `SELECT s.*, st.user_id, a.title, a.max_marks, a.faculty_staff_id, a.subject_id, a.section_id, subj.department_id
     FROM submissions s
     JOIN students st ON st.id = s.student_id
     JOIN assignments a ON a.id = s.assignment_id
     JOIN subjects subj ON subj.id = a.subject_id
     WHERE s.id = ?`,
    [req.params.submissionId]
  );
  if (!sub) return res.status(404).json({ error: 'Submission not found' });

  if (req.user.role === 'Faculty' && !req.user.is_institution_leader) {
    const isOwner = sub.faculty_staff_id === req.user.staff_id;
    const isHodOfDept = req.user.is_hod && req.user.department_id === sub.department_id;
    const isAllocated = Boolean(await queryOne(
      'SELECT id FROM subject_allocations WHERE staff_id = ? AND subject_id = ? AND section_id = ?',
      [req.user.staff_id || 0, sub.subject_id, sub.section_id]
    ));
    if (!isOwner && !isHodOfDept && !isAllocated) {
      return res.status(403).json({ error: 'Access denied: you can only evaluate submissions for your assigned subjects' });
    }
  }

  if (marks_obtained !== undefined && marks_obtained !== null && marks_obtained !== '') {
    const numMarks = Number(marks_obtained);
    if (!Number.isFinite(numMarks) || numMarks < 0 || numMarks > sub.max_marks) {
      return res.status(400).json({ error: `Marks must be between 0 and ${sub.max_marks}` });
    }
  }

  await runQuery(
    'UPDATE submissions SET marks_obtained = ?, feedback = ?, status = ? WHERE id = ?',
    [marks_obtained !== undefined && marks_obtained !== '' ? Number(marks_obtained) : null, feedback || '', status, req.params.submissionId]
  );

  await createNotification({
    userId: sub.user_id,
    title: 'Assignment Evaluated',
    message: `${sub.title}: ${status}${marks_obtained !== undefined ? ` (${marks_obtained} marks)` : ''}.`,
    category: 'Assignments',
    link: '/assignments',
  });

  res.json({ message: 'Submission evaluated' });
});

export default router;
