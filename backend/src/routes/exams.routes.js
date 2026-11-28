import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeStaffOrRoles, createNotification, isCOE, logAudit, resolveDepartmentScope } from '../middleware/auth.js';
import { parseNonNegativeNumber, parsePositiveInt } from '../middleware/validate.js';
import { generateMarksheetPdf } from '../utils/pdfGenerator.js';

const router = createAsyncRouter();

function computeGrade(percentage, rules) {
  const sorted = [...rules].sort((a, b) => b.min - a.min);
  for (const r of sorted) {
    if (percentage >= r.min) return { grade: r.grade, points: r.points };
  }
  return { grade: 'F', points: 0 };
}

function canViewAllDeptReports(user) {
  if (!user) return false;
  if (user.role === 'Admin' || user.is_institution_leader) return true;
  if (user.role === 'Staff' && /exam|controller/i.test(user.staff_designation || '')) return true;
  if (user.role === 'Faculty' && user.is_hod) return true;
  return false;
}

router.get('/', authenticate, async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const where = scope.departmentId ? 'WHERE c.department_id = ?' : '';
  const params = scope.departmentId ? [scope.departmentId] : [];
  const exams = await queryAll(
    `SELECT e.*, c.name AS course_name, c.department_id, ay.label AS academic_year
     FROM exams e
     JOIN courses c ON c.id = e.course_id
     JOIN academic_years ay ON ay.id = e.academic_year_id
     ${where}
     ORDER BY e.start_date DESC`,
    params
  );
  const schedules = await queryAll(
    `SELECT es.*, COALESCE(es.session, CASE WHEN es.start_time < '12:30' THEN 'FN' ELSE 'AN' END) AS session,
            e.semester_number, sub.code AS subject_code, sub.name AS subject_name, sub.department_id
     FROM exam_schedules es
     JOIN exams e ON e.id = es.exam_id
     JOIN subjects sub ON sub.id = es.subject_id
     ${scope.departmentId ? 'WHERE sub.department_id = ?' : ''}
     ORDER BY es.exam_date ASC, es.start_time ASC`,
    params
  );
  const assignedSubjects = req.user.staff_id
    ? await queryAll(
        `SELECT DISTINCT sub.id, sub.code, sub.name, sub.department_id
         FROM subject_allocations sa
         JOIN subjects sub ON sub.id = sa.subject_id
         WHERE sa.staff_id = ?`,
        [req.user.staff_id]
      )
    : [];
  res.json({
    exams,
    schedules,
    assignedSubjects,
    canViewAllDeptSubjects: canViewAllDeptReports(req.user),
  });
});

function sessionTiming(session) {
  const s = String(session || 'FN').trim().toUpperCase();
  if (s.startsWith('AN') || s.includes('AFTERNOON')) {
    return { session: 'AN', start_time: '13:30', end_time: '16:30' };
  }
  return { session: 'FN', start_time: '09:30', end_time: '12:30' };
}

async function saveScheduleEntries({ examId, courseId, defaultSem, entries, allowCreateSubject = false }) {
  if (!Array.isArray(entries) || entries.length === 0) return;
  const course = await queryOne('SELECT department_id FROM courses WHERE id = ?', [Number(courseId)]);
  const fallbackDeptId = course?.department_id || 1;

  for (const item of entries) {
    const semNum = Number(item.semester_number || defaultSem || 1);
    const examDate = item.exam_date;
    if (!examDate) continue;

    let subjectId = item.subject_id ? Number(item.subject_id) : null;
    const code = String(item.subject_code || '').trim().toUpperCase();
    const name = String(item.subject_name || '').trim();

    if (!subjectId && code) {
      const existingSub = await queryOne('SELECT id FROM subjects WHERE UPPER(code) = ?', [code]);
      if (existingSub) {
        subjectId = existingSub.id;
      } else if (name && allowCreateSubject) {
        const subIns = await runQuery(
          `INSERT INTO subjects (department_id, course_id, semester_number, code, name, credits, subject_type, max_internal, max_external)
           VALUES (?, ?, ?, ?, ?, 4, 'Theory', 40, 60)`,
          [fallbackDeptId, Number(courseId), semNum, code, name]
        );
        subjectId = subIns.lastInsertRowid;
      }
    }
    if (!subjectId) continue;

    const timing = sessionTiming(item.session);
    await runQuery(
      `INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, session, hall_name, max_marks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(examId),
        subjectId,
        examDate,
        item.start_time || timing.start_time,
        item.end_time || timing.end_time,
        item.session || timing.session,
        item.hall_name || 'Main Exam Hall',
        Number(item.max_marks || 100),
      ]
    );
  }
}

router.post('/', authenticate, authorizeStaffOrRoles(['Exam']), async (req, res) => {
  const {
    name, exam_type, course_id, semester_number, start_date, end_date, academic_year_id,
    schedules, subject_code, subject_name, exam_date, session, hall_name,
  } = req.body || {};
  if (!name || !exam_type || !course_id || !semester_number || !start_date || !end_date) {
    return res.status(400).json({ error: 'All exam details are required' });
  }
  if (exam_type === 'Semester' && !isCOE(req.user)) {
    return res.status(403).json({
      error: 'Only the Controller of Examinations (COE) can create End Semester (Semester) examinations.',
    });
  }
  const ay = academic_year_id || (await queryOne('SELECT id FROM academic_years WHERE is_current = 1'))?.id || 2;
  let examId = null;
  await transaction(async () => {
    const r = await runQuery(
      'INSERT INTO exams (name, exam_type, academic_year_id, semester_number, course_id, start_date, end_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [name, exam_type, Number(ay), Number(semester_number), Number(course_id), start_date, end_date]
    );
    examId = r.lastInsertRowid;
    const entryList = Array.isArray(schedules) && schedules.length
      ? schedules
      : (subject_code && exam_date ? [{ subject_code, subject_name, exam_date, session, semester_number, hall_name }] : []);
    await saveScheduleEntries({ examId, courseId: course_id, defaultSem: semester_number, entries: entryList, allowCreateSubject: req.user.role === 'Admin' || isCOE(req.user) });
  });
  await createNotification({
    roleTarget: 'Student',
    title: 'Examination Scheduled',
    message: `${name} (${exam_type}) scheduled from ${start_date} to ${end_date}.`,
    category: 'Examinations',
    link: '/exams',
  });
  await logAudit(req, 'CREATE_EXAM', 'Examinations', examId, `${name} (${exam_type})`);
  res.status(201).json({
    exam: await queryOne('SELECT * FROM exams WHERE id = ?', [examId]),
    schedules: await queryAll('SELECT * FROM exam_schedules WHERE exam_id = ?', [examId]),
  });
});

router.put('/:id', authenticate, authorizeStaffOrRoles(['Exam']), async (req, res) => {
  const examId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM exams WHERE id = ?', [examId]);
  if (!existing) return res.status(404).json({ error: 'Exam not found' });

  const b = req.body || {};
  const nextType = b.exam_type || existing.exam_type;
  if ((existing.exam_type === 'Semester' || nextType === 'Semester') && !isCOE(req.user)) {
    return res.status(403).json({
      error: 'Only the Controller of Examinations (COE) can update End Semester (Semester) examinations.',
    });
  }

  await transaction(async () => {
    await runQuery(
      `UPDATE exams SET name = ?, exam_type = ?, course_id = ?, semester_number = ?, start_date = ?, end_date = ?
       WHERE id = ?`,
      [
        b.name ?? existing.name,
        nextType,
        Number(b.course_id ?? existing.course_id),
        Number(b.semester_number ?? existing.semester_number),
        b.start_date ?? existing.start_date,
        b.end_date ?? existing.end_date,
        examId,
      ]
    );
    if (Array.isArray(b.schedules)) {
      await runQuery('DELETE FROM exam_schedules WHERE exam_id = ?', [examId]);
      await saveScheduleEntries({
        examId,
        courseId: b.course_id ?? existing.course_id,
        defaultSem: b.semester_number ?? existing.semester_number,
        entries: b.schedules,
        allowCreateSubject: req.user.role === 'Admin' || isCOE(req.user),
      });
    }
  });
  await logAudit(req, 'UPDATE_EXAM', 'Examinations', examId, `${b.name ?? existing.name} (${nextType})`);
  res.json({ exam: await queryOne('SELECT * FROM exams WHERE id = ?', [examId]) });
});

router.delete('/:id', authenticate, authorizeStaffOrRoles(['Exam']), async (req, res) => {
  const examId = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM exams WHERE id = ?', [examId]);
  if (!existing) return res.status(404).json({ error: 'Exam not found' });
  if (existing.exam_type === 'Semester' && !isCOE(req.user)) {
    return res.status(403).json({ error: 'Only COE can delete an End Semester examination' });
  }
  if (existing.is_published) {
    return res.status(409).json({ error: 'Cannot delete an already published examination' });
  }
  await runQuery('DELETE FROM exams WHERE id = ?', [examId]);
  await logAudit(req, 'DELETE_EXAM', 'Examinations', examId, existing.name);
  res.json({ message: 'Unpublished exam deleted' });
});

router.delete('/:id/schedules/:schedId', authenticate, authorizeStaffOrRoles(['Exam']), async (req, res) => {
  const exam = await queryOne('SELECT * FROM exams WHERE id = ?', [Number(req.params.id)]);
  if (!exam) return res.status(404).json({ error: 'Exam not found' });
  if (exam.exam_type === 'Semester' && !isCOE(req.user)) {
    return res.status(403).json({ error: 'Only COE can remove End Semester schedules' });
  }
  const r = await runQuery('DELETE FROM exam_schedules WHERE id = ? AND exam_id = ?', [Number(req.params.schedId), exam.id]);
  if (r.changes === 0) return res.status(404).json({ error: 'Schedule entry not found' });
  res.json({ message: 'Schedule entry deleted' });
});

router.post('/:id/schedule', authenticate, authorizeStaffOrRoles(['Exam']), async (req, res) => {
  const exam = await queryOne('SELECT * FROM exams WHERE id = ?', [Number(req.params.id)]);
  if (!exam) return res.status(404).json({ error: 'Exam not found' });
  if (exam.exam_type === 'Semester' && !isCOE(req.user)) {
    return res.status(403).json({
      error: 'Only the Controller of Examinations (COE) can update End Semester (Semester) exam schedules.',
    });
  }
  const { subject_id, subject_code, subject_name, exam_date, start_time, end_time, session = 'FN', hall_name = 'Main Exam Hall', max_marks = 100, semester_number } = req.body || {};
  if ((!subject_id && !subject_code) || !exam_date) {
    return res.status(400).json({ error: 'Subject and exam_date are required' });
  }
  await saveScheduleEntries({
    examId: exam.id,
    courseId: exam.course_id,
    defaultSem: semester_number || exam.semester_number,
    entries: [{ subject_id, subject_code, subject_name, exam_date, start_time, end_time, session, hall_name, max_marks }],
    allowCreateSubject: req.user.role === 'Admin' || isCOE(req.user),
  });
  const latest = await queryOne('SELECT * FROM exam_schedules WHERE exam_id = ? ORDER BY id DESC LIMIT 1', [exam.id]);
  res.status(201).json({ schedule: latest });
});

router.get('/:id/subject-students', authenticate, authorizeStaffOrRoles(['Exam'], ['Faculty']), async (req, res) => {
  const examId = Number(req.params.id);
  const subjectId = Number(req.query.subject_id || 0);
  if (!subjectId) return res.status(400).json({ error: 'subject_id is required' });

  const subject = await queryOne('SELECT * FROM subjects WHERE id = ?', [subjectId]);
  if (!subject) return res.status(404).json({ error: 'Subject not found' });

  let sectionIds;
  if (req.user.role === 'Faculty') {
    const myAllocs = await queryAll(
      'SELECT DISTINCT section_id FROM subject_allocations WHERE staff_id = ? AND subject_id = ?',
      [req.user.staff_id || 0, subjectId]
    );
    if (myAllocs.length === 0) {
      return res.status(403).json({ error: 'Access denied: you can only view students for subjects assigned to you' });
    }
    sectionIds = myAllocs.map((r) => r.section_id);
  } else {
    const allocSections = (await queryAll('SELECT DISTINCT section_id FROM subject_allocations WHERE subject_id = ?', [subjectId])).map((r) => r.section_id);
    const ttSections = (await queryAll('SELECT DISTINCT section_id FROM timetables WHERE subject_id = ?', [subjectId])).map((r) => r.section_id);
    sectionIds = [...new Set([...allocSections, ...ttSections])];
  }

  const sectionCond = sectionIds.length > 0
    ? `s.section_id IN (${sectionIds.map(() => '?').join(',')})`
    : '(s.course_id = ? AND s.semester_number = ?)';
  const sectionParams = sectionIds.length > 0 ? sectionIds : [subject.course_id, subject.semester_number];
  const includeMarksFallback = req.user.role === 'Faculty' ? '' : ' OR m.id IS NOT NULL';

  const students = await queryAll(
    `SELECT s.id AS student_id, s.register_number, s.full_name, s.semester_number, s.section_id,
            d.code AS department_code,
            COALESCE(m.internal_marks, 0) AS internal_marks,
            COALESCE(m.external_marks, 0) AS external_marks,
            COALESCE(m.practical_marks, 0) AS practical_marks,
            COALESCE(m.assignment_marks, 0) AS assignment_marks
     FROM students s
     JOIN departments d ON d.id = s.department_id
     LEFT JOIN marks m ON m.exam_id = ? AND m.subject_id = ? AND m.student_id = s.id
     WHERE s.status = 'Active'
       AND (${sectionCond}${includeMarksFallback})
     ORDER BY s.register_number ASC`,
    [examId, subjectId, ...sectionParams]
  );

  res.json({ subject, students });
});

router.get('/:id/marks', authenticate, async (req, res) => {
  const examId = Number(req.params.id);
  const { subject_id = '', department_id = '' } = req.query;
  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ['m.exam_id = ?'];
  const params = [examId];

  if (req.user.role === 'Student') {
    const exam = await queryOne('SELECT is_published FROM exams WHERE id = ?', [examId]);
    if (!exam?.is_published) {
      return res.json({ data: [], published: false });
    }
    where.push('m.student_id = ?');
    params.push(req.user.student_id || 0);
  } else if (req.user.role === 'Faculty' && !canViewAllDeptReports(req.user)) {
    // Non-HOD dept staff only view marks for their assigned subjects & sections
    where.push('EXISTS (SELECT 1 FROM subject_allocations sa WHERE sa.subject_id = m.subject_id AND sa.section_id = s.section_id AND sa.staff_id = ?)');
    params.push(req.user.staff_id || 0);
  }

  if (scope.departmentId) { where.push('s.department_id = ?'); params.push(scope.departmentId); }
  if (subject_id) { where.push('m.subject_id = ?'); params.push(Number(subject_id)); }

  const rows = await queryAll(
    `SELECT m.*, s.register_number, s.full_name, sub.code AS subject_code, sub.name AS subject_name
     FROM marks m
     JOIN students s ON s.id = m.student_id
     JOIN subjects sub ON sub.id = m.subject_id
     WHERE ${where.join(' AND ')}
     ORDER BY s.register_number, sub.code`,
    params
  );
  res.json({ data: rows, published: true });
});

router.post('/:id/marks', authenticate, authorizeStaffOrRoles(['Exam'], ['Faculty']), async (req, res) => {
  const examId = Number(req.params.id);
  const exam = await queryOne('SELECT * FROM exams WHERE id = ?', [examId]);
  if (!exam) return res.status(404).json({ error: 'Exam not found' });
  if (exam.exam_type === 'Semester' && !isCOE(req.user)) {
    return res.status(403).json({
      error: 'Only the Controller of Examinations (COE) can enter or update End Semester (Semester) exam marks.',
    });
  }
  const { subject_id, entries } = req.body || {};
  if (!subject_id || !Array.isArray(entries)) {
    return res.status(400).json({ error: 'subject_id and entries array are required' });
  }
  if (req.user.role === 'Faculty') {
    const allocated = await queryOne(
      'SELECT id FROM subject_allocations WHERE staff_id = ? AND subject_id = ?',
      [req.user.staff_id, Number(subject_id)]
    );
    if (!allocated) {
      return res.status(403).json({ error: 'Access denied: you can only enter marks for subjects assigned to you' });
    }
  }

  for (const e of entries) {
    const internal = parseNonNegativeNumber(e.internal_marks ?? 0);
    const external = parseNonNegativeNumber(e.external_marks ?? 0);
    const practical = parseNonNegativeNumber(e.practical_marks ?? 0);
    const assignment = parseNonNegativeNumber(e.assignment_marks ?? 0);
    const maxMarks = Number(e.max_marks ?? 100);
    if (internal === null || external === null || practical === null || assignment === null || !Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > 1000) {
      return res.status(400).json({ error: 'All marks entries must be valid non-negative numbers' });
    }
    if (internal + external + practical + assignment > maxMarks) {
      return res.status(400).json({ error: `Total obtained marks cannot exceed max marks (${maxMarks})` });
    }
  }

  const settings = await queryOne('SELECT grading_rules_json FROM college_settings WHERE id = 1');
  const rules = JSON.parse(settings?.grading_rules_json || '[]');

  await transaction(async () => {
    for (const e of entries) {
      const internal = Number(e.internal_marks || 0);
      const external = Number(e.external_marks || 0);
      const practical = Number(e.practical_marks || 0);
      const assignment = Number(e.assignment_marks || 0);
      const maxMarks = Number(e.max_marks || 100);
      const total = internal + external + practical + assignment;
      const pct = maxMarks > 0 ? (total / maxMarks) * 100 : 0;
      const { grade, points } = computeGrade(pct, rules);
      const passStatus = pct >= 40 && grade !== 'F' ? 'Pass' : 'Fail';

      await runQuery(
        `INSERT INTO marks (exam_id, student_id, subject_id, internal_marks, external_marks, practical_marks, assignment_marks, total_marks, max_marks, grade, grade_points, pass_status, entered_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(exam_id, student_id, subject_id) DO UPDATE SET
           internal_marks=excluded.internal_marks, external_marks=excluded.external_marks,
           practical_marks=excluded.practical_marks, assignment_marks=excluded.assignment_marks,
           total_marks=excluded.total_marks, max_marks=excluded.max_marks,
           grade=excluded.grade, grade_points=excluded.grade_points,
           pass_status=excluded.pass_status, entered_by=excluded.entered_by, updated_at=datetime('now')`,
        [examId, Number(e.student_id), Number(subject_id), internal, external, practical, assignment, total, maxMarks, grade, points, passStatus, req.user.id]
      );
    }
  });

  await logAudit(req, 'ENTER_MARKS', 'Examinations', examId, `Subject ${subject_id}: ${entries.length} records`);
  res.json({ message: 'Marks recorded and grades calculated' });
});

router.post('/:id/publish', authenticate, authorizeStaffOrRoles(['Exam']), async (req, res) => {
  const examId = Number(req.params.id);
  const exam = await queryOne('SELECT * FROM exams WHERE id = ?', [examId]);
  if (!exam) return res.status(404).json({ error: 'Exam not found' });
  if (exam.exam_type === 'Semester' && !isCOE(req.user)) {
    return res.status(403).json({
      error: 'Only the Controller of Examinations (COE) can publish End Semester (Semester) exam results.',
    });
  }

  await transaction(async () => {
    const studentIds = (await queryAll('SELECT DISTINCT student_id FROM marks WHERE exam_id = ?', [examId])).map((r) => r.student_id);
    for (const sid of studentIds) {
      const stuMarks = await queryAll(
        `SELECT m.*, sub.credits FROM marks m JOIN subjects sub ON sub.id = m.subject_id
         WHERE m.exam_id = ? AND m.student_id = ?`,
        [examId, sid]
      );
      const totalObtained = stuMarks.reduce((acc, m) => acc + m.total_marks, 0);
      const totalMax = stuMarks.reduce((acc, m) => acc + m.max_marks, 0);
      const pct = totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(2)) : 0;
      const totalCredits = stuMarks.reduce((acc, m) => acc + (m.credits || 3), 0);
      const weightedPts = stuMarks.reduce((acc, m) => acc + m.grade_points * (m.credits || 3), 0);
      const gpa = totalCredits > 0 ? Number((weightedPts / totalCredits).toFixed(2)) : 0;
      const failed = stuMarks.some((m) => m.pass_status === 'Fail');

      // Compute cumulative CGPA across all published exams (including the current exam being published)
      const cumMarks = await queryAll(
        `SELECT m.grade_points, sub.credits
         FROM marks m
         JOIN exams e ON e.id = m.exam_id
         JOIN subjects sub ON sub.id = m.subject_id
         WHERE m.student_id = ? AND (e.is_published = 1 OR e.id = ?)`,
        [sid, examId]
      );
      const cumCredits = cumMarks.reduce((acc, m) => acc + (m.credits || 3), 0);
      const cumWeighted = cumMarks.reduce((acc, m) => acc + m.grade_points * (m.credits || 3), 0);
      const cgpa = cumCredits > 0 ? Number((cumWeighted / cumCredits).toFixed(2)) : gpa;

      await runQuery(
        `INSERT INTO results (exam_id, student_id, total_obtained, total_max, percentage, gpa, cgpa, result_status, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(exam_id, student_id) DO UPDATE SET
           total_obtained=excluded.total_obtained, total_max=excluded.total_max,
           percentage=excluded.percentage, gpa=excluded.gpa, cgpa=excluded.cgpa,
           result_status=excluded.result_status, published_at=datetime('now')`,
        [examId, sid, totalObtained, totalMax, pct, gpa, cgpa, failed ? 'Fail' : 'Pass']
      );
    }
    await runQuery('UPDATE exams SET is_published = 1 WHERE id = ?', [examId]);
  });

  await createNotification({
    roleTarget: 'Student',
    title: 'Exam Results Published',
    message: `Results for ${exam.name} are now available in Examinations.`,
    category: 'Examinations',
    link: '/exams',
  });
  await logAudit(req, 'PUBLISH_RESULTS', 'Examinations', examId, exam.name);
  res.json({ message: 'Results published and GPA/CGPA computed' });
});

router.get('/:id/results', authenticate, async (req, res) => {
  const examId = Number(req.params.id);
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const where = ['r.exam_id = ?'];
  const params = [examId];
  if (req.user.role === 'Student') {
    const exam = await queryOne('SELECT is_published FROM exams WHERE id = ?', [examId]);
    if (!exam?.is_published) return res.json({ data: [] });
    where.push('r.student_id = ?');
    params.push(req.user.student_id || 0);
  } else if (scope.departmentId) {
    where.push('s.department_id = ?');
    params.push(scope.departmentId);
  }
  const rows = await queryAll(
    `SELECT r.*, s.register_number, s.full_name, d.code AS department_code
     FROM results r
     JOIN students s ON s.id = r.student_id
     JOIN departments d ON d.id = s.department_id
     WHERE ${where.join(' AND ')}
     ORDER BY r.gpa DESC`,
    params
  );
  res.json({ data: rows });
});

router.get('/:id/subject-reports', authenticate, authorizeStaffOrRoles(['Exam'], ['Faculty']), async (req, res) => {
  const examId = Number(req.params.id);
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const deptId = scope.departmentId;
  const allowAllDept = canViewAllDeptReports(req.user);

  // ALL subjects that the department's students are studying (own dept + interdisciplinary/electives)
  const deptSubjects = allowAllDept
    ? await queryAll(
        `SELECT sub.id AS subject_id, sub.code AS subject_code, sub.name AS subject_name, sub.credits,
                d.code AS subject_department_code,
                COUNT(m.id) AS appeared_count,
                SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS pass_count,
                SUM(CASE WHEN m.pass_status = 'Fail' THEN 1 ELSE 0 END) AS fail_count,
                ROUND(COALESCE(AVG(m.total_marks), 0), 2) AS avg_marks,
                COALESCE(MAX(m.total_marks), 0) AS highest_marks,
                CASE WHEN COUNT(m.id) = 0 THEN 0
                     ELSE ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / COUNT(m.id), 1)
                END AS pass_percentage,
                EXISTS(SELECT 1 FROM subject_allocations sa WHERE sa.subject_id = sub.id AND sa.staff_id = ?) AS is_assigned_to_me
         FROM subjects sub
         JOIN departments d ON d.id = sub.department_id
         LEFT JOIN marks m ON m.subject_id = sub.id AND m.exam_id = ?
           ${deptId ? 'AND m.student_id IN (SELECT id FROM students WHERE department_id = ?)' : ''}
         ${deptId
           ? `WHERE (sub.department_id = ?
                OR EXISTS (SELECT 1 FROM marks m2 JOIN students s2 ON s2.id = m2.student_id WHERE m2.subject_id = sub.id AND m2.exam_id = ? AND s2.department_id = ?)
                OR EXISTS (SELECT 1 FROM timetables t2 WHERE t2.subject_id = sub.id AND t2.department_id = ?))`
           : ''}
         GROUP BY sub.id, d.code
         ORDER BY sub.semester_number, sub.code`,
        deptId
          ? [req.user.staff_id || 0, examId, deptId, deptId, examId, deptId, deptId]
          : [req.user.staff_id || 0, examId]
      )
    : [];

  // Assigned subject report (strictly subjects assigned to the logged-in user)
  const assignedSubjects = await queryAll(
    `SELECT sub.id AS subject_id, sub.code AS subject_code, sub.name AS subject_name, sub.credits,
            d.code AS subject_department_code,
            COUNT(m.id) AS appeared_count,
            SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS pass_count,
            SUM(CASE WHEN m.pass_status = 'Fail' THEN 1 ELSE 0 END) AS fail_count,
            ROUND(COALESCE(AVG(m.total_marks), 0), 2) AS avg_marks,
            COALESCE(MAX(m.total_marks), 0) AS highest_marks,
            CASE WHEN COUNT(m.id) = 0 THEN 0
                 ELSE ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / COUNT(m.id), 1)
            END AS pass_percentage
     FROM subjects sub
     JOIN departments d ON d.id = sub.department_id
     JOIN subject_allocations sa ON sa.subject_id = sub.id AND sa.staff_id = ?
     LEFT JOIN marks m ON m.subject_id = sub.id AND m.exam_id = ?
     GROUP BY sub.id, d.code
     ORDER BY sub.code`,
    [req.user.staff_id || 0, examId]
  );

  // Class-wise report: HOD/Admin sees all classes in dept; non-HOD faculty sees ONLY assigned class+subject
  const classWiseReports = allowAllDept
    ? await queryAll(
        `SELECT sec.id AS section_id, c.name AS course_name, sec.semester_number, sec.name AS section_name,
                sub.id AS subject_id, sub.code AS subject_code, sub.name AS subject_name,
                COUNT(m.id) AS appeared_count,
                SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS pass_count,
                ROUND(COALESCE(AVG(m.total_marks), 0), 2) AS avg_marks,
                CASE WHEN COUNT(m.id) = 0 THEN 0
                     ELSE ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / COUNT(m.id), 1)
                END AS pass_percentage
         FROM marks m
         JOIN students st ON st.id = m.student_id
         JOIN sections sec ON sec.id = st.section_id
         JOIN courses c ON c.id = sec.course_id
         JOIN subjects sub ON sub.id = m.subject_id
         WHERE m.exam_id = ? ${deptId ? 'AND st.department_id = ?' : ''}
         GROUP BY sec.id, c.name, sub.id
         ORDER BY sec.semester_number, sec.name, sub.code`,
        deptId ? [examId, deptId] : [examId]
      )
    : await queryAll(
        `SELECT sec.id AS section_id, c.name AS course_name, sec.semester_number, sec.name AS section_name,
                sub.id AS subject_id, sub.code AS subject_code, sub.name AS subject_name,
                COUNT(m.id) AS appeared_count,
                SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS pass_count,
                ROUND(COALESCE(AVG(m.total_marks), 0), 2) AS avg_marks,
                CASE WHEN COUNT(m.id) = 0 THEN 0
                     ELSE ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / COUNT(m.id), 1)
                END AS pass_percentage
         FROM subject_allocations sa
         JOIN sections sec ON sec.id = sa.section_id
         JOIN courses c ON c.id = sec.course_id
         JOIN subjects sub ON sub.id = sa.subject_id
         LEFT JOIN students st ON st.section_id = sec.id
         LEFT JOIN marks m ON m.student_id = st.id AND m.subject_id = sub.id AND m.exam_id = ?
         WHERE sa.staff_id = ?
         GROUP BY sec.id, c.name, sub.id
         ORDER BY sec.semester_number, sec.name, sub.code`,
        [examId, req.user.staff_id || 0]
      );

  res.json({
    canViewAllDeptSubjects: allowAllDept,
    departmentSubjects: deptSubjects,
    assignedSubjects,
    classWiseReports,
  });
});

router.get('/:examId/marksheet/:studentId', authenticate, authorizeStaffOrRoles(['Exam'], ['Faculty', 'Student']), async (req, res) => {
  const examId = parsePositiveInt(req.params.examId);
  const studentId = parsePositiveInt(req.params.studentId);
  if (!examId || !studentId) return res.status(400).json({ error: 'Invalid exam or student ID' });
  if (req.user.role === 'Student' && req.user.student_id !== studentId) {
    return res.status(403).json({ error: 'Access denied' });
  }
  const exam = await queryOne('SELECT * FROM exams WHERE id = ?', [examId]);
  const student = await queryOne(
    `SELECT s.*, d.name AS department_name, c.name AS course_name
     FROM students s JOIN departments d ON d.id = s.department_id JOIN courses c ON c.id = s.course_id
     WHERE s.id = ?`,
    [studentId]
  );
  if (!exam || !student) return res.status(404).json({ error: 'Exam or student not found' });
  if (req.user.role === 'Student' && !exam.is_published) {
    return res.status(403).json({ error: 'Marksheet is not available until exam results are published' });
  }
  const scope = resolveDepartmentScope(req.user);
  if (!scope.isGlobal && scope.departmentId && student.department_id !== scope.departmentId) {
    return res.status(403).json({ error: 'Access denied: student belongs to another department' });
  }

  const marks = await queryAll(
    `SELECT m.*, sub.code AS subject_code, sub.name AS subject_name
     FROM marks m JOIN subjects sub ON sub.id = m.subject_id
     WHERE m.exam_id = ? AND m.student_id = ?`,
    [examId, studentId]
  );
  const result = await queryOne('SELECT * FROM results WHERE exam_id = ? AND student_id = ?', [examId, studentId]);
  const settings = await queryOne('SELECT * FROM college_settings WHERE id = 1') || {};
  generateMarksheetPdf(res, { exam, student, marks, result, settings });
});

export default router;
