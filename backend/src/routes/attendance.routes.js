import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeRoles, createNotification, getTwoDayWindow, isPrincipal, logAudit, resolveDepartmentScope } from '../middleware/auth.js';
import { parsePagination } from '../middleware/validate.js';

const router = createAsyncRouter();

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

router.get('/timetable-slots', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const { date = '', section_id = '' } = req.query;
  if (!date || !section_id) return res.status(400).json({ error: 'date and section_id are required' });

  const parsed = new Date(`${date}T00:00:00`);
  const dayOfWeek = WEEKDAYS[parsed.getDay()];
  const scope = resolveDepartmentScope(req.user);

  const sec = await queryOne('SELECT sec.id, c.department_id FROM sections sec JOIN courses c ON c.id = sec.course_id WHERE sec.id = ?', [Number(section_id)]);
  if (!sec) return res.status(404).json({ error: 'Class/section not found' });
  if (!scope.isGlobal && scope.departmentId && sec.department_id !== scope.departmentId) {
    return res.status(403).json({ error: 'Access denied to another department class' });
  }

  const staffClause = req.user.role === 'Faculty' && !req.user.is_hod && !req.user.is_institution_leader && req.user.staff_id
    ? 'AND t.staff_id = ?'
    : '';
  const params = staffClause
    ? [Number(section_id), dayOfWeek, req.user.staff_id]
    : [Number(section_id), dayOfWeek];

  const slots = await queryAll(
    `SELECT t.id, t.period_number, t.start_time, t.end_time, t.subject_id, t.staff_id,
            sub.code AS subject_code, sub.name AS subject_name, st.full_name AS faculty_name, cr.room_number
     FROM timetables t
     JOIN subjects sub ON sub.id = t.subject_id
     LEFT JOIN staff st ON st.id = t.staff_id
     LEFT JOIN classrooms cr ON cr.id = t.classroom_id
     WHERE t.section_id = ? AND t.day_of_week = ? AND t.is_break = 0 AND t.subject_id IS NOT NULL ${staffClause}
     ORDER BY t.period_number ASC`,
    params
  );

  res.json({ date, dayOfWeek, slots });
});

router.get('/', authenticate, async (req, res) => {
  const { date = '', section_id = '', subject_id = '', student_id = '', period_number = '', department_id = '' } = req.query;
  const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 500 });

  if (req.user.role === 'Student') {
    const sid = req.user.student_id || 0;
    const total = (await queryOne('SELECT COUNT(*) AS cnt FROM attendance WHERE student_id = ?', [sid]))?.cnt || 0;
    const records = await queryAll(
      `SELECT a.*, sub.code AS subject_code, sub.name AS subject_name
       FROM attendance a
       LEFT JOIN subjects sub ON sub.id = a.subject_id
       WHERE a.student_id = ?
       ORDER BY a.attendance_date DESC, a.period_number ASC
       LIMIT ? OFFSET ?`,
      [sid, limit, offset]
    );
    const summaryBySubject = await queryAll(
      `SELECT sub.code, sub.name,
              COUNT(*) AS total_classes,
              SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) AS attended,
              ROUND(100.0 * SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) / COUNT(*), 1) AS percentage
       FROM attendance a
       JOIN subjects sub ON sub.id = a.subject_id
       WHERE a.student_id = ?
       GROUP BY a.subject_id, sub.code, sub.name`,
      [sid]
    );
    return res.json({ records, summaryBySubject, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
  }

  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ['1=1'];
  const params = [];
  if (scope.departmentId) { where.push('s.department_id = ?'); params.push(scope.departmentId); }
  if (date) { where.push('a.attendance_date = ?'); params.push(date); }
  if (section_id) { where.push('a.section_id = ?'); params.push(Number(section_id)); }
  if (subject_id) { where.push('a.subject_id = ?'); params.push(Number(subject_id)); }
  if (student_id) { where.push('a.student_id = ?'); params.push(Number(student_id)); }
  if (period_number) { where.push('a.period_number = ?'); params.push(Number(period_number)); }

  const total = (await queryOne(
    `SELECT COUNT(*) AS cnt
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     WHERE ${where.join(' AND ')}`,
    params
  ))?.cnt || 0;

  const records = await queryAll(
    `SELECT a.*, s.register_number, s.full_name, sub.code AS subject_code, sub.name AS subject_name,
            sec.name AS section_name, c.name AS course_name
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     LEFT JOIN subjects sub ON sub.id = a.subject_id
     LEFT JOIN sections sec ON sec.id = a.section_id
     LEFT JOIN courses c ON c.id = sec.course_id
     WHERE ${where.join(' AND ')}
     ORDER BY a.attendance_date DESC, a.period_number ASC, s.register_number ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  res.json({ records, alreadySaved: total > 0, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.post('/mark', authenticate, authorizeRoles('Admin', 'Faculty'), async (req, res) => {
  const { attendance_date, subject_id, section_id, period_number = 1, entries, edit_reason = '' } = req.body || {};
  if (!attendance_date || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'attendance_date and entries array are required' });
  }

  const principalUnrestricted = isPrincipal(req.user);

  // Only allow student attendance changes for today and yesterday (2-day window), unrestricted for Principal
  if (!principalUnrestricted) {
    const { todayStr, yesterdayStr, isAllowed } = getTwoDayWindow();
    if (!isAllowed(attendance_date)) {
      return res.status(403).json({
        error: `Attendance changes are allowed only for today (${todayStr}) and yesterday (${yesterdayStr}).`,
      });
    }
  }

  const scope = resolveDepartmentScope(req.user);
  if (!principalUnrestricted && !scope.isGlobal) {
    if (!subject_id) {
      return res.status(400).json({ error: 'subject_id is required for department-scoped attendance marking' });
    }
    const sub = await queryOne('SELECT department_id FROM subjects WHERE id = ?', [Number(subject_id)]);
    if (!sub || sub.department_id !== scope.departmentId) {
      return res.status(403).json({ error: 'Access denied: cannot mark attendance for another department' });
    }
  }

  // Enforce edit reason if attendance was already saved (unless Principal)
  let updatesCount = 0;
  for (const item of entries) {
    const existing = await queryOne(
      `SELECT id, status FROM attendance
       WHERE student_id = ? AND subject_id IS ? AND attendance_date = ? AND period_number = ?`,
      [Number(item.student_id), subject_id ? Number(subject_id) : null, attendance_date, Number(period_number)]
    );
    if (existing) {
      updatesCount++;
      const reason = String(item.remarks || edit_reason || '').trim();
      if (!reason && !principalUnrestricted) {
        return res.status(400).json({
          error: 'Attendance is already saved for this class & period. A reason is required to update saved records.',
          requiresReason: true,
        });
      }
    }
  }

  const threshold = (await queryOne('SELECT attendance_min_percentage FROM college_settings WHERE id = 1'))?.attendance_min_percentage || 75;

  await transaction(async () => {
    for (const item of entries) {
      const reason = String(item.remarks || edit_reason || '').trim() || null;
      const subId = subject_id ? Number(subject_id) : null;
      if (subId === null) {
        const existing = await queryOne(
          'SELECT id FROM attendance WHERE student_id = ? AND subject_id IS NULL AND attendance_date = ? AND period_number = ?',
          [Number(item.student_id), attendance_date, Number(period_number)]
        );
        if (existing) {
          await runQuery('UPDATE attendance SET status = ?, marked_by = ?, remarks = ? WHERE id = ?', [
            item.status, req.user.id, reason, existing.id,
          ]);
          continue;
        }
      }
      await runQuery(
        `INSERT INTO attendance (student_id, subject_id, section_id, attendance_date, period_number, status, marked_by, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(student_id, subject_id, attendance_date, period_number)
         DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, remarks = excluded.remarks`,
        [
          Number(item.student_id),
          subId,
          section_id ? Number(section_id) : null,
          attendance_date,
          Number(period_number),
          item.status,
          req.user.id,
          reason,
        ]
      );
    }
  });

  // Check for low attendance alerts
  for (const item of entries) {
    if (item.status === 'Absent') {
      const stat = await queryOne(
        `SELECT s.user_id, s.full_name, COUNT(*) AS tot,
                SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) AS att
         FROM attendance a JOIN students s ON s.id = a.student_id
         WHERE a.student_id = ?`,
        [item.student_id]
      );
      if (stat && stat.tot >= 5) {
        const pct = (stat.att / stat.tot) * 100;
        if (pct < threshold) {
          await createNotification({
            userId: stat.user_id,
            title: 'Low Attendance Warning',
            message: `Your attendance has dropped to ${pct.toFixed(1)}% (minimum required: ${threshold}%).`,
            category: 'Attendance',
            link: '/attendance',
          });
        }
      }
    }
  }

  await logAudit(
    req,
    updatesCount > 0 ? 'UPDATE_ATTENDANCE' : 'MARK_ATTENDANCE',
    'Attendance',
    `${attendance_date}-P${period_number}`,
    updatesCount > 0
      ? `Updated ${entries.length} records (Reason: ${edit_reason || 'per-entry'})`
      : `Marked ${entries.length} students (Period ${period_number})`
  );
  res.json({
    message: updatesCount > 0
      ? `Saved attendance updated for Period ${period_number}`
      : `Attendance saved for ${entries.length} students (Period ${period_number})`,
  });
});

router.get('/class-period-summary', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff'), async (req, res) => {
  const { department_id = '', section_id = '' } = req.query;
  const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 200 });
  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ['1=1'];
  const params = [];
  if (scope.departmentId) { where.push('s.department_id = ?'); params.push(scope.departmentId); }
  if (section_id) { where.push('a.section_id = ?'); params.push(Number(section_id)); }

  const total = (await queryOne(
    `SELECT COUNT(*) AS cnt FROM (
       SELECT 1 FROM attendance a
       JOIN students s ON s.id = a.student_id
       WHERE ${where.join(' AND ')}
       GROUP BY a.attendance_date, a.period_number, a.section_id, a.subject_id
     )`,
    params
  ))?.cnt || 0;

  const rows = await queryAll(
    `SELECT a.attendance_date, a.period_number, c.name AS course_name, sec.semester_number, sec.name AS section_name,
            sub.code AS subject_code, sub.name AS subject_name,
            COUNT(*) AS total_students,
            SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) AS present_count,
            SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
            MAX(a.remarks) AS update_reason
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     LEFT JOIN sections sec ON sec.id = a.section_id
     LEFT JOIN courses c ON c.id = sec.course_id
     LEFT JOIN subjects sub ON sub.id = a.subject_id
     WHERE ${where.join(' AND ')}
     GROUP BY a.attendance_date, a.period_number, a.section_id, a.subject_id, c.name, sec.semester_number, sec.name, sub.code, sub.name
     ORDER BY a.attendance_date DESC, a.period_number ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  res.json({ data: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.get('/report', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff'), async (req, res) => {
  const { department_id = '', course_id = '', semester = '' } = req.query;
  const threshold = (await queryOne('SELECT attendance_min_percentage FROM college_settings WHERE id = 1'))?.attendance_min_percentage || 75;

  const scope = resolveDepartmentScope(req.user, department_id);
  const where = ["s.status = 'Active'"];
  const params = [];
  if (scope.departmentId) { where.push('s.department_id = ?'); params.push(scope.departmentId); }
  if (course_id) { where.push('s.course_id = ?'); params.push(Number(course_id)); }
  if (semester) { where.push('s.semester_number = ?'); params.push(Number(semester)); }

  const rows = await queryAll(
    `SELECT s.id, s.register_number, s.full_name, d.code AS department_code, c.name AS course_name, s.semester_number,
            COUNT(a.id) AS total_classes,
            SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) AS attended_classes,
            CASE WHEN COUNT(a.id) = 0 THEN 100.0
                 ELSE ROUND(100.0 * SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) / COUNT(a.id), 1)
            END AS percentage
     FROM students s
     JOIN departments d ON d.id = s.department_id
     JOIN courses c ON c.id = s.course_id
     LEFT JOIN attendance a ON a.student_id = s.id
     WHERE ${where.join(' AND ')}
     GROUP BY s.id, d.code, c.name
     ORDER BY percentage ASC`,
    params
  );

  const enriched = rows.map((r) => ({
    ...r,
    eligible: r.percentage >= threshold,
    threshold,
  }));

  res.json({ threshold, data: enriched });
});

export default router;
