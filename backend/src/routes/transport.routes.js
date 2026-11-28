import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, authorizeStaffOrRoles, logAudit, resolveDepartmentScope } from '../middleware/auth.js';
import { safeClientError } from '../middleware/validate.js';

const router = createAsyncRouter();

router.get('/overview', authenticate, async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const buses = await queryAll('SELECT * FROM buses ORDER BY bus_number');
  const routes = await queryAll(
    `SELECT r.*, b.bus_number, b.vehicle_number, b.capacity, b.driver_name, b.driver_phone,
            (SELECT COUNT(*) FROM transport_assignments ta WHERE ta.route_id = r.id AND ta.status = 'Active') AS assigned_count
     FROM routes r LEFT JOIN buses b ON b.id = r.bus_id`
  );
  const stops = await queryAll('SELECT * FROM bus_stops ORDER BY route_id, stop_order');

  const where = req.user.role === 'Student' ? 'ta.user_id = ?' : '1=1';
  const params = req.user.role === 'Student' ? [req.user.id] : [];
  const assignments = await queryAll(
    `SELECT ta.*, u.full_name, u.username, r.route_number, r.route_name, bs.stop_name, bs.pickup_time,
            s.register_number, s.semester_number, d.code AS department_code, s.department_id
     FROM transport_assignments ta
     JOIN users u ON u.id = ta.user_id
     JOIN routes r ON r.id = ta.route_id
     LEFT JOIN bus_stops bs ON bs.id = ta.stop_id
     LEFT JOIN students s ON s.user_id = ta.user_id
     LEFT JOIN departments d ON d.id = s.department_id
     WHERE ${where} ORDER BY ta.id DESC`,
    params
  );

  const deptStudents = req.user.role === 'Student'
    ? []
    : await queryAll(
        `SELECT ta.id, s.register_number, s.full_name, s.phone, s.semester_number, d.code AS department_code, d.name AS department_name,
                r.route_number, r.route_name, b.bus_number, bs.stop_name, bs.pickup_time, ta.fee_status, ta.status
         FROM transport_assignments ta
         JOIN students s ON s.user_id = ta.user_id
         JOIN departments d ON d.id = s.department_id
         JOIN routes r ON r.id = ta.route_id
         LEFT JOIN buses b ON b.id = r.bus_id
         LEFT JOIN bus_stops bs ON bs.id = ta.stop_id
         WHERE ta.status = 'Active' ${scope.departmentId ? 'AND s.department_id = ?' : ''}
         ORDER BY s.register_number ASC`,
        scope.departmentId ? [scope.departmentId] : []
      );

  const college = await queryOne('SELECT short_name, college_name FROM college_settings WHERE id = 1') || {};
  const campus_label = college.short_name ? `${college.short_name} Campus` : (college.college_name || '');

  res.json({ buses, routes, stops, assignments, deptStudents, campus_label });
});

router.get('/passengers', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const q = String(req.query.q || '').trim();
  const like = `%${q}%`;
  const where = q ? 'AND (u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ? OR s.register_number LIKE ? OR st.employee_id LIKE ?)' : '';
  const params = q ? [like, like, like, like, like] : [];
  const rows = await queryAll(
    `SELECT u.id AS user_id, u.full_name, u.username, r.name AS role_name,
            s.register_number, st.employee_id
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN students s ON s.user_id = u.id
     LEFT JOIN staff st ON st.user_id = u.id
     WHERE u.is_active = 1 AND r.name IN ('Student', 'Faculty', 'Staff') ${where}
     ORDER BY u.full_name ASC LIMIT 300`,
    params
  );
  res.json({ data: rows });
});

router.post('/buses', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const b = req.body || {};
  if (!b.bus_number || !b.vehicle_number || !b.driver_name || !b.driver_phone) {
    return res.status(400).json({ error: 'Bus number, vehicle number, driver name, and phone required' });
  }
  try {
    const r = await runQuery(
      'INSERT INTO buses (bus_number, vehicle_number, vehicle_type, capacity, driver_name, driver_phone, driver_license, insurance_expiry, last_maintenance_date, maintenance_notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [b.bus_number, b.vehicle_number, b.vehicle_type || 'Standard Bus', Number(b.capacity || 50), b.driver_name, b.driver_phone, b.driver_license || '', b.insurance_expiry || '', b.last_maintenance_date || '', b.maintenance_notes || '', b.status || 'Active']
    );
    await logAudit(req, 'CREATE_BUS', 'Transport', r.lastInsertRowid, b.bus_number);
    res.status(201).json({ bus: await queryOne('SELECT * FROM buses WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to register bus') });
  }
});

router.put('/buses/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM buses WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Bus not found' });
  const b = req.body || {};
  try {
    await runQuery(
      `UPDATE buses SET bus_number = ?, vehicle_number = ?, vehicle_type = ?, capacity = ?,
       driver_name = ?, driver_phone = ?, driver_license = ?, insurance_expiry = ?,
       last_maintenance_date = ?, maintenance_notes = ?, status = ? WHERE id = ?`,
      [
        b.bus_number ?? existing.bus_number,
        b.vehicle_number ?? existing.vehicle_number,
        b.vehicle_type ?? existing.vehicle_type,
        b.capacity !== undefined ? Number(b.capacity) : existing.capacity,
        b.driver_name ?? existing.driver_name,
        b.driver_phone ?? existing.driver_phone,
        b.driver_license ?? existing.driver_license,
        b.insurance_expiry ?? existing.insurance_expiry,
        b.last_maintenance_date ?? existing.last_maintenance_date,
        b.maintenance_notes ?? existing.maintenance_notes,
        b.status ?? existing.status,
        id,
      ]
    );
    await logAudit(req, 'UPDATE_BUS', 'Transport', id, b.bus_number ?? existing.bus_number);
    res.json({ bus: await queryOne('SELECT * FROM buses WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update bus') });
  }
});

router.delete('/buses/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM buses WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Bus not found' });
  await runQuery('DELETE FROM buses WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_BUS', 'Transport', id, existing.bus_number);
  res.json({ message: 'Bus deleted' });
});

router.post('/routes', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const b = req.body || {};
  if (!b.route_number || !b.route_name || !b.start_point || !b.end_point || !b.departure_time) {
    return res.status(400).json({ error: 'All route fields required' });
  }
  try {
    const r = await runQuery(
      'INSERT INTO routes (route_number, route_name, bus_id, start_point, end_point, departure_time, monthly_fee) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [b.route_number, b.route_name, b.bus_id ? Number(b.bus_id) : null, b.start_point, b.end_point, b.departure_time, Number(b.monthly_fee || 1800)]
    );
    await logAudit(req, 'CREATE_ROUTE', 'Transport', r.lastInsertRowid, b.route_number);
    res.status(201).json({ route: await queryOne('SELECT * FROM routes WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to create route') });
  }
});

router.put('/routes/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM routes WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Route not found' });
  const b = req.body || {};
  try {
    await runQuery(
      `UPDATE routes SET route_number = ?, route_name = ?, bus_id = ?, start_point = ?,
       end_point = ?, departure_time = ?, monthly_fee = ? WHERE id = ?`,
      [
        b.route_number ?? existing.route_number,
        b.route_name ?? existing.route_name,
        b.bus_id !== undefined ? (b.bus_id ? Number(b.bus_id) : null) : existing.bus_id,
        b.start_point ?? existing.start_point,
        b.end_point ?? existing.end_point,
        b.departure_time ?? existing.departure_time,
        b.monthly_fee !== undefined ? Number(b.monthly_fee) : existing.monthly_fee,
        id,
      ]
    );
    await logAudit(req, 'UPDATE_ROUTE', 'Transport', id, b.route_number ?? existing.route_number);
    res.json({ route: await queryOne('SELECT * FROM routes WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update route') });
  }
});

router.delete('/routes/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM routes WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Route not found' });
  await runQuery('DELETE FROM routes WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_ROUTE', 'Transport', id, existing.route_number);
  res.json({ message: 'Route deleted' });
});

router.post('/stops', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const { route_id, stop_name, stop_order = 1, pickup_time, drop_time } = req.body || {};
  if (!route_id || !stop_name || !pickup_time || !drop_time) {
    return res.status(400).json({ error: 'Route, stop name, pickup & drop times required' });
  }
  const r = await runQuery(
    'INSERT INTO bus_stops (route_id, stop_name, stop_order, pickup_time, drop_time) VALUES (?, ?, ?, ?, ?)',
    [Number(route_id), stop_name, Number(stop_order), pickup_time, drop_time]
  );
  await logAudit(req, 'CREATE_STOP', 'Transport', r.lastInsertRowid, stop_name);
  res.status(201).json({ stop: await queryOne('SELECT * FROM bus_stops WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/stops/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM bus_stops WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Pickup stop not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE bus_stops SET route_id = ?, stop_name = ?, stop_order = ?, pickup_time = ?, drop_time = ? WHERE id = ?',
    [
      b.route_id !== undefined ? Number(b.route_id) : existing.route_id,
      b.stop_name ?? existing.stop_name,
      b.stop_order !== undefined ? Number(b.stop_order) : existing.stop_order,
      b.pickup_time ?? existing.pickup_time,
      b.drop_time ?? existing.drop_time,
      id,
    ]
  );
  await logAudit(req, 'UPDATE_STOP', 'Transport', id, b.stop_name ?? existing.stop_name);
  res.json({ stop: await queryOne('SELECT * FROM bus_stops WHERE id = ?', [id]) });
});

router.delete('/stops/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM bus_stops WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Pickup stop not found' });
  await runQuery('DELETE FROM bus_stops WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_STOP', 'Transport', id, existing.stop_name);
  res.json({ message: 'Pickup stop deleted' });
});

router.post('/assign', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const { route_id, stop_id, user_id, assignee_type = 'Student', fee_status = 'Paid' } = req.body || {};
  if (!route_id || !user_id) return res.status(400).json({ error: 'Route and user required' });
  try {
    const r = await runQuery(
      'INSERT INTO transport_assignments (route_id, stop_id, user_id, assignee_type, fee_status) VALUES (?, ?, ?, ?, ?)',
      [Number(route_id), stop_id ? Number(stop_id) : null, Number(user_id), assignee_type, fee_status]
    );
    await logAudit(req, 'ASSIGN_TRANSPORT_PASS', 'Transport', r.lastInsertRowid, `User ${user_id} -> Route ${route_id}`);
    res.status(201).json({ assignment: await queryOne('SELECT * FROM transport_assignments WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Passenger already has an active transport pass') });
  }
});

router.put('/assignments/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM transport_assignments WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Transport pass not found' });
  const b = req.body || {};
  try {
    await runQuery(
      'UPDATE transport_assignments SET route_id = ?, stop_id = ?, fee_status = ?, status = ? WHERE id = ?',
      [
        b.route_id !== undefined ? Number(b.route_id) : existing.route_id,
        b.stop_id !== undefined ? (b.stop_id ? Number(b.stop_id) : null) : existing.stop_id,
        b.fee_status ?? existing.fee_status,
        b.status ?? existing.status,
        id,
      ]
    );
    await logAudit(req, 'UPDATE_TRANSPORT_PASS', 'Transport', id, `Status=${b.status ?? existing.status}, Fee=${b.fee_status ?? existing.fee_status}`);
    res.json({ assignment: await queryOne('SELECT * FROM transport_assignments WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update transport pass') });
  }
});

router.delete('/assignments/:id', authenticate, authorizeStaffOrRoles(['Transport']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM transport_assignments WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Transport pass not found' });
  await runQuery('DELETE FROM transport_assignments WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_TRANSPORT_PASS', 'Transport', id, `Removed pass for user ${existing.user_id}`);
  res.json({ message: 'Transport pass removed' });
});

export default router;
