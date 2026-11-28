import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, authorizeRoles, logAudit, resolveDepartmentScope } from '../middleware/auth.js';

const router = createAsyncRouter();

async function checkSlotConflicts(b, excludeId = null) {
  const excl = excludeId ? ' AND id != ?' : '';
  const exclT = excludeId ? ' AND t.id != ?' : '';

  const secConflict = await queryOne(
    `SELECT id FROM timetables WHERE section_id = ? AND day_of_week = ? AND period_number = ?${excl}`,
    excludeId
      ? [Number(b.section_id), b.day_of_week, Number(b.period_number), Number(excludeId)]
      : [Number(b.section_id), b.day_of_week, Number(b.period_number)]
  );
  if (secConflict) {
    return 'Conflict: This section already has an entry for this day and period';
  }

  if (!b.is_break) {
    if (b.staff_id) {
      const facConflict = await queryOne(
        `SELECT t.id, sec.name AS section_name FROM timetables t
         JOIN sections sec ON sec.id = t.section_id
         WHERE t.staff_id = ? AND t.day_of_week = ? AND t.period_number = ? AND t.is_break = 0${exclT}`,
        excludeId
          ? [Number(b.staff_id), b.day_of_week, Number(b.period_number), Number(excludeId)]
          : [Number(b.staff_id), b.day_of_week, Number(b.period_number)]
      );
      if (facConflict) {
        return `Conflict: Faculty is already scheduled in Section ${facConflict.section_name} at this period`;
      }
    }

    if (b.classroom_id) {
      const roomConflict = await queryOne(
        `SELECT id FROM timetables WHERE classroom_id = ? AND day_of_week = ? AND period_number = ? AND is_break = 0${excl}`,
        excludeId
          ? [Number(b.classroom_id), b.day_of_week, Number(b.period_number), Number(excludeId)]
          : [Number(b.classroom_id), b.day_of_week, Number(b.period_number)]
      );
      if (roomConflict) {
        return 'Conflict: Classroom is already booked for another class at this period';
      }
    }
  }
  return null;
}

function assertHodDeptAccess(req, departmentId) {
  if (req.user.role === 'Admin' || req.user.is_institution_leader) return null;
  if (req.user.role === 'Faculty' && req.user.is_hod && req.user.department_id) {
    if (Number(departmentId) !== req.user.department_id) {
      return 'HOD can only manage timetables for their own department';
    }
    return null;
  }
  return 'Only Admin or Department HOD can modify timetables';
}

router.get('/', authenticate, async (req, res) => {
  const { section_id = '', staff_id = '', department_id = '' } = req.query;
  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ['1=1'];
  const params = [];

  if (req.user.role === 'Student' && req.user.student_profile?.section_id) {
    where.push('t.section_id = ?');
    params.push(req.user.student_profile.section_id);
  } else if (req.user.role === 'Faculty' && !section_id && !staff_id && req.user.staff_id && !req.user.is_hod) {
    where.push('t.staff_id = ?');
    params.push(req.user.staff_id);
  } else {
    if (scope.departmentId) { where.push('t.department_id = ?'); params.push(scope.departmentId); }
    if (section_id) { where.push('t.section_id = ?'); params.push(Number(section_id)); }
    if (staff_id) { where.push('t.staff_id = ?'); params.push(Number(staff_id)); }
  }

  const rows = await queryAll(
    `SELECT t.*, d.code AS department_code, c.name AS course_name, sec.name AS section_name,
            sub.code AS subject_code, sub.name AS subject_name, st.full_name AS faculty_name,
            cr.room_number, cr.building
     FROM timetables t
     JOIN departments d ON d.id = t.department_id
     JOIN courses c ON c.id = t.course_id
     JOIN sections sec ON sec.id = t.section_id
     LEFT JOIN subjects sub ON sub.id = t.subject_id
     LEFT JOIN staff st ON st.id = t.staff_id
     LEFT JOIN classrooms cr ON cr.id = t.classroom_id
     WHERE ${where.join(' AND ')}
     ORDER BY CASE t.day_of_week
       WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
       WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 ELSE 6 END,
       t.period_number ASC`,
    params
  );

  res.json({ data: rows });
});

router.post('/', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const b = req.body || {};
  if (!b.department_id || !b.course_id || !b.section_id || !b.day_of_week || !b.period_number || !b.start_time || !b.end_time) {
    return res.status(400).json({ error: 'All schedule slot fields are required' });
  }

  const errMsg = assertHodDeptAccess(req, b.department_id);
  if (errMsg) return res.status(403).json({ error: errMsg });

  const conflict = await checkSlotConflicts(b);
  if (conflict) return res.status(409).json({ error: conflict });

  const r = await runQuery(
    `INSERT INTO timetables (department_id, course_id, semester_number, section_id, day_of_week, period_number, start_time, end_time, is_break, subject_id, staff_id, classroom_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      Number(b.department_id), Number(b.course_id), Number(b.semester_number || 1),
      Number(b.section_id), b.day_of_week, Number(b.period_number), b.start_time, b.end_time,
      b.is_break ? 1 : 0, b.is_break ? null : (b.subject_id ? Number(b.subject_id) : null),
      b.is_break ? null : (b.staff_id ? Number(b.staff_id) : null),
      b.is_break ? null : (b.classroom_id ? Number(b.classroom_id) : null),
    ]
  );

  await logAudit(req, 'CREATE_TIMETABLE', 'Timetable', r.lastInsertRowid, `${b.day_of_week} P${b.period_number}`);
  res.status(201).json({ slot: await queryOne('SELECT * FROM timetables WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM timetables WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Timetable slot not found' });

  const b = { ...existing, ...(req.body || {}) };
  const errMsg = assertHodDeptAccess(req, existing.department_id) || assertHodDeptAccess(req, b.department_id);
  if (errMsg) return res.status(403).json({ error: errMsg });

  const conflict = await checkSlotConflicts(b, id);
  if (conflict) return res.status(409).json({ error: conflict });

  await runQuery(
    `UPDATE timetables SET
      department_id=?, course_id=?, semester_number=?, section_id=?, day_of_week=?,
      period_number=?, start_time=?, end_time=?, is_break=?, subject_id=?, staff_id=?, classroom_id=?
     WHERE id=?`,
    [
      Number(b.department_id), Number(b.course_id), Number(b.semester_number),
      Number(b.section_id), b.day_of_week, Number(b.period_number), b.start_time, b.end_time,
      b.is_break ? 1 : 0, b.is_break ? null : (b.subject_id ? Number(b.subject_id) : null),
      b.is_break ? null : (b.staff_id ? Number(b.staff_id) : null),
      b.is_break ? null : (b.classroom_id ? Number(b.classroom_id) : null),
      id,
    ]
  );

  await logAudit(req, 'UPDATE_TIMETABLE', 'Timetable', id, `${b.day_of_week} P${b.period_number}`);
  res.json({ slot: await queryOne('SELECT * FROM timetables WHERE id = ?', [id]) });
});

router.delete('/:id', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const existing = await queryOne('SELECT * FROM timetables WHERE id = ?', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Timetable slot not found' });

  const errMsg = assertHodDeptAccess(req, existing.department_id);
  if (errMsg) return res.status(403).json({ error: errMsg });

  await runQuery('DELETE FROM timetables WHERE id = ?', [req.params.id]);
  await logAudit(req, 'DELETE_TIMETABLE', 'Timetable', req.params.id, 'Removed slot');
  res.json({ message: 'Timetable slot removed' });
});

export default router;
