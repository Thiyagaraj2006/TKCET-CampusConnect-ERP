import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, createNotification, isPhysicalDirector, matchesDesignation, resolveDepartmentScope } from '../middleware/auth.js';

const router = createAsyncRouter();

function requireSportsManager(req, res, next) {
  if (
    req.user.role === 'Admin' ||
    req.user.is_institution_leader ||
    isPhysicalDirector(req.user) ||
    (req.user.role === 'Staff' && matchesDesignation(req.user.staff_designation, ['Hostel', 'Welfare', 'Sports']))
  ) {
    return next();
  }
  return res.status(403).json({ error: 'Only Admin, Sports/Hostel Staff, or Physical Director can perform this action' });
}

router.get('/overview', authenticate, async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const sports = await queryAll('SELECT * FROM sports ORDER BY id');
  const teams = await queryAll(
    `SELECT t.*, sp.name AS sport_name, s.full_name AS captain_name,
            (SELECT COUNT(*) FROM team_players tp WHERE tp.team_id = t.id AND tp.status = 'Approved') AS player_count
     FROM teams t
     JOIN sports sp ON sp.id = t.sport_id
     LEFT JOIN students s ON s.id = t.captain_student_id`
  );
  const players = await queryAll(
    `SELECT tp.*, st.register_number, st.full_name, st.department_id, st.semester_number, d.code AS department_code,
            tm.name AS team_name, sp.name AS sport_name, sp.id AS sport_id
     FROM team_players tp
     JOIN students st ON st.id = tp.student_id
     JOIN departments d ON d.id = st.department_id
     JOIN teams tm ON tm.id = tp.team_id
     JOIN sports sp ON sp.id = tm.sport_id`
  );
  const tournaments = await queryAll(
    `SELECT tr.*, sp.name AS sport_name
     FROM tournaments tr JOIN sports sp ON sp.id = tr.sport_id
     ORDER BY tr.match_date DESC`
  );
  const equipment = await queryAll(
    `SELECT eq.*, sp.name AS sport_name
     FROM sports_equipment eq JOIN sports sp ON sp.id = eq.sport_id`
  );
  const issues = await queryAll(
    `SELECT ei.*, eq.item_name, st.register_number, st.full_name
     FROM equipment_issues ei
     JOIN sports_equipment eq ON eq.id = ei.equipment_id
     JOIN students st ON st.id = ei.student_id
     ORDER BY ei.id DESC`
  );

  const deptWhere = ["tp.status = 'Approved'"];
  const deptParams = [];
  if (scope.departmentId) {
    deptWhere.push('st.department_id = ?');
    deptParams.push(scope.departmentId);
  }
  const deptSportsStudents = await queryAll(
    `SELECT tp.id, st.register_number, st.full_name, st.semester_number, d.code AS department_code,
            sp.name AS sport_name, tm.name AS team_name, tp.position, tp.jersey_number, tp.attendance_count,
            (SELECT GROUP_CONCAT(tr.title || ' (' || COALESCE(NULLIF(tr.achievement,''), tr.result) || ')', '; ')
             FROM tournaments tr WHERE tr.sport_id = sp.id) AS achievements
     FROM team_players tp
     JOIN students st ON st.id = tp.student_id
     JOIN departments d ON d.id = st.department_id
     JOIN teams tm ON tm.id = tp.team_id
     JOIN sports sp ON sp.id = tm.sport_id
     WHERE ${deptWhere.join(' AND ')}
     ORDER BY st.register_number ASC`,
    deptParams
  );

  const joinRequests = await queryAll(
    `SELECT tp.id, tp.team_id, tp.student_id, tp.position, tp.jersey_number, tp.status,
            st.register_number, st.full_name, st.semester_number, d.code AS department_code,
            tm.name AS team_name, sp.name AS sport_name
     FROM team_players tp
     JOIN students st ON st.id = tp.student_id
     JOIN departments d ON d.id = st.department_id
     JOIN teams tm ON tm.id = tp.team_id
     JOIN sports sp ON sp.id = tm.sport_id
     WHERE tp.status = 'Pending'
     ${scope.departmentId ? 'AND st.department_id = ?' : ''}
     ORDER BY tp.id DESC`,
    scope.departmentId ? [scope.departmentId] : []
  );

  const myTeamStatuses = req.user.role === 'Student' && req.user.student_id
    ? await queryAll('SELECT team_id, status FROM team_players WHERE student_id = ?', [req.user.student_id])
    : [];

  res.json({ sports, teams, players, tournaments, equipment, issues, deptSportsStudents, joinRequests, myTeamStatuses });
});

router.post('/disciplines', authenticate, requireSportsManager, async (req, res) => {
  const { name, category = 'Outdoor', coach_name = '', venue = '' } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Sport discipline name is required' });
  try {
    const r = await runQuery(
      'INSERT INTO sports (name, category, coach_name, venue) VALUES (?, ?, ?, ?)',
      [name.trim(), category, coach_name, venue]
    );
    res.status(201).json({ sport: await queryOne('SELECT * FROM sports WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/teams', authenticate, requireSportsManager, async (req, res) => {
  const { sport_id, name, captain_student_id } = req.body || {};
  if (!sport_id || !name) return res.status(400).json({ error: 'Sport and team name required' });
  const r = await runQuery('INSERT INTO teams (sport_id, name, captain_student_id, academic_year_id) VALUES (?, ?, ?, 2)', [
    Number(sport_id), name, captain_student_id ? Number(captain_student_id) : null
  ]);
  res.status(201).json({ team: await queryOne('SELECT * FROM teams WHERE id = ?', [r.lastInsertRowid]) });
});

router.post('/players', authenticate, async (req, res) => {
  const { team_id, position = 'Player', jersey_number = 10 } = req.body || {};
  const isStudentReq = req.user.role === 'Student';
  if (!isStudentReq) {
    // Only Sports Manager / Admin / Institution Leader can directly add & approve players
    const userPerms = new Set(req.user.permissions || []);
    const canManage = req.user.role === 'Admin' || req.user.is_institution_leader || userPerms.has('sports.manage');
    if (!canManage) {
      return res.status(403).json({ error: 'Only Sports Manager or Admin can add athletes directly' });
    }
  }
  const student_id = isStudentReq ? req.user.student_id : Number(req.body.student_id);
  if (!team_id || !student_id) return res.status(400).json({ error: 'Team and student required' });
  const initialStatus = isStudentReq ? 'Pending' : 'Approved';
  try {
    const ins = await runQuery(
      'INSERT INTO team_players (team_id, student_id, position, jersey_number, status) VALUES (?, ?, ?, ?, ?)',
      [Number(team_id), student_id, position, Number(jersey_number), initialStatus]
    );
    res.status(201).json({
      id: ins.lastInsertRowid,
      status: initialStatus,
      message: isStudentReq ? 'Join request sent to Physical Director for approval' : 'Athlete added to team',
    });
  } catch {
    res.status(400).json({ error: 'Student already requested or joined this team' });
  }
});

router.patch('/players/:id/status', authenticate, requireSportsManager, async (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!['Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be Approved or Rejected' });
  }
  const tp = await queryOne(
    `SELECT tp.*, st.user_id, tm.name AS team_name FROM team_players tp
     JOIN students st ON st.id = tp.student_id
     JOIN teams tm ON tm.id = tp.team_id
     WHERE tp.id = ?`,
    [id]
  );
  if (!tp) return res.status(404).json({ error: 'Join request not found' });

  await runQuery('UPDATE team_players SET status = ? WHERE id = ?', [status, id]);
  await createNotification({
    userId: tp.user_id,
    title: `Sports Team Request ${status}`,
    message: `Your request to join ${tp.team_name} was ${status.toLowerCase()} by the Physical Director.`,
    category: 'Sports',
    link: '/sports',
  });
  res.json({ message: `Student request ${status.toLowerCase()}`, status });
});

router.patch('/players/:id/attendance', authenticate, requireSportsManager, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM team_players WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Team player record not found' });
  const delta = req.body?.attendance_count !== undefined ? null : 1;
  if (delta !== null) {
    await runQuery('UPDATE team_players SET attendance_count = attendance_count + 1 WHERE id = ?', [id]);
  } else {
    await runQuery('UPDATE team_players SET attendance_count = ? WHERE id = ?', [Number(req.body.attendance_count), id]);
  }
  res.json({ player: await queryOne('SELECT * FROM team_players WHERE id = ?', [id]) });
});

router.delete('/players/:id', authenticate, requireSportsManager, async (req, res) => {
  await runQuery('DELETE FROM team_players WHERE id = ?', [Number(req.params.id)]);
  res.json({ message: 'Player removed from squad' });
});

router.post('/tournaments', authenticate, requireSportsManager, async (req, res) => {
  const { sport_id, title, match_date, venue, opponent, result, achievement } = req.body || {};
  if (!sport_id || !title || !match_date || !venue) return res.status(400).json({ error: 'Tournament details required' });
  const r = await runQuery(
    'INSERT INTO tournaments (sport_id, title, match_date, venue, opponent, result, achievement) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [Number(sport_id), title, match_date, venue, opponent || '', result || 'Upcoming', achievement || '']
  );
  res.status(201).json({ tournament: await queryOne('SELECT * FROM tournaments WHERE id = ?', [r.lastInsertRowid]) });
});

router.patch('/tournaments/:id', authenticate, requireSportsManager, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM tournaments WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Tournament not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE tournaments SET title = ?, match_date = ?, venue = ?, opponent = ?, result = ?, achievement = ? WHERE id = ?',
    [b.title ?? existing.title, b.match_date ?? existing.match_date, b.venue ?? existing.venue, b.opponent ?? existing.opponent, b.result ?? existing.result, b.achievement ?? existing.achievement, id]
  );
  res.json({ tournament: await queryOne('SELECT * FROM tournaments WHERE id = ?', [id]) });
});

router.post('/equipment', authenticate, requireSportsManager, async (req, res) => {
  const { sport_id, item_name, quantity = 1, condition_status = 'Good' } = req.body || {};
  if (!sport_id || !item_name) return res.status(400).json({ error: 'sport_id and item_name required' });
  const qty = Number(quantity || 1);
  const r = await runQuery(
    'INSERT INTO sports_equipment (sport_id, item_name, quantity, available_quantity, condition_status) VALUES (?, ?, ?, ?, ?)',
    [Number(sport_id), item_name, qty, qty, condition_status]
  );
  res.status(201).json({ equipment: await queryOne('SELECT * FROM sports_equipment WHERE id = ?', [r.lastInsertRowid]) });
});

router.post('/equipment/issue', authenticate, requireSportsManager, async (req, res) => {
  const { equipment_id, student_id, quantity = 1 } = req.body || {};
  const eq = await queryOne('SELECT * FROM sports_equipment WHERE id = ?', [Number(equipment_id)]);
  if (!eq || eq.available_quantity < Number(quantity)) {
    return res.status(400).json({ error: 'Insufficient equipment available' });
  }
  await transaction(async () => {
    await runQuery("INSERT INTO equipment_issues (equipment_id, student_id, quantity, issue_date, status) VALUES (?, ?, ?, date('now'), 'Issued')", [eq.id, Number(student_id), Number(quantity)]);
    await runQuery('UPDATE sports_equipment SET available_quantity = available_quantity - ? WHERE id = ?', [Number(quantity), eq.id]);
  });
  res.status(201).json({ message: 'Equipment issued' });
});

router.post('/equipment/:issueId/return', authenticate, requireSportsManager, async (req, res) => {
  const issue = await queryOne('SELECT * FROM equipment_issues WHERE id = ?', [req.params.issueId]);
  if (!issue || issue.status === 'Returned') return res.status(400).json({ error: 'Already returned or not found' });
  await transaction(async () => {
    await runQuery("UPDATE equipment_issues SET status = 'Returned', return_date = date('now') WHERE id = ?", [issue.id]);
    await runQuery('UPDATE sports_equipment SET available_quantity = available_quantity + ? WHERE id = ?', [issue.quantity, issue.equipment_id]);
  });
  res.json({ message: 'Equipment returned' });
});

export default router;
