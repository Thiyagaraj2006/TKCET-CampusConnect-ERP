import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeStaffOrRoles, logAudit } from '../middleware/auth.js';
import { safeClientError } from '../middleware/validate.js';

const router = createAsyncRouter();

const VALID_COMPLAINT_STATUSES = new Set(['Open', 'In Progress', 'Resolved']);
const VALID_ALLOC_STATUSES = new Set(['Applied', 'Active', 'Vacated']);

async function syncRoomStatus(roomId) {
  const room = await queryOne('SELECT id, capacity, occupied_beds FROM rooms WHERE id = ?', [roomId]);
  if (!room) return;
  const nextStatus = room.occupied_beds >= room.capacity ? 'Full' : 'Available';
  await runQuery('UPDATE rooms SET status = ? WHERE id = ?', [nextStatus, roomId]);
}

router.get('/overview', authenticate, authorizeStaffOrRoles(['Hostel'], ['Student']), async (req, res) => {
  const hostels = await queryAll(
    `SELECT h.*, st.full_name AS warden_name,
            (SELECT COUNT(*) FROM rooms r WHERE r.hostel_id = h.id) AS total_rooms,
            (SELECT COALESCE(SUM(capacity),0) FROM rooms r WHERE r.hostel_id = h.id) AS total_capacity,
            (SELECT COALESCE(SUM(occupied_beds),0) FROM rooms r WHERE r.hostel_id = h.id) AS occupied_beds
     FROM hostels h LEFT JOIN staff st ON st.id = h.warden_staff_id
     ORDER BY h.id ASC`
  );
  const rooms = await queryAll(
    `SELECT r.*, h.name AS hostel_name, h.hostel_type
     FROM rooms r JOIN hostels h ON h.id = r.hostel_id
     ORDER BY h.id, r.room_number`
  );
  const allocWhere = req.user.role === 'Student' ? 'ha.student_id = ?' : '1=1';
  const allocParams = req.user.role === 'Student' ? [req.user.student_id || 0] : [];
  const allocations = await queryAll(
    `SELECT ha.*, s.register_number, s.full_name, h.name AS hostel_name, rm.room_number
     FROM hostel_allocations ha
     JOIN students s ON s.id = ha.student_id
     JOIN hostels h ON h.id = ha.hostel_id
     JOIN rooms rm ON rm.id = ha.room_id
     WHERE ${allocWhere} ORDER BY ha.id DESC`,
    allocParams
  );
  const complaints = await queryAll(
    `SELECT hc.*, s.register_number, s.full_name, h.name AS hostel_name
     FROM hostel_complaints hc
     JOIN students s ON s.id = hc.student_id
     JOIN hostels h ON h.id = hc.hostel_id
     WHERE ${req.user.role === 'Student' ? 'hc.student_id = ?' : '1=1'}
     ORDER BY hc.created_at DESC`,
    req.user.role === 'Student' ? [req.user.student_id || 0] : []
  );
  const logs = await queryAll(
    `SELECT hl.*, s.register_number, s.full_name, h.name AS hostel_name
     FROM hostel_logs hl
     JOIN students s ON s.id = hl.student_id
     JOIN hostels h ON h.id = hl.hostel_id
     WHERE ${req.user.role === 'Student' ? 'hl.student_id = ?' : '1=1'}
     ORDER BY hl.log_time DESC, hl.id DESC LIMIT 50`,
    req.user.role === 'Student' ? [req.user.student_id || 0] : []
  );
  res.json({ hostels, rooms, allocations, complaints, logs });
});

// Hostels CRUD
router.post('/hostels', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.hostel_type || !b.building_code) {
    return res.status(400).json({ error: 'Hostel name, type (Boys/Girls), and building code are required' });
  }
  if (!['Boys', 'Girls'].includes(b.hostel_type)) {
    return res.status(400).json({ error: 'Hostel type must be Boys or Girls' });
  }
  try {
    const r = await runQuery(
      'INSERT INTO hostels (name, hostel_type, building_code, warden_staff_id, total_floors, monthly_fee) VALUES (?, ?, ?, ?, ?, ?)',
      [b.name.trim(), b.hostel_type, b.building_code.trim(), b.warden_staff_id ? Number(b.warden_staff_id) : null, Number(b.total_floors || 3), Number(b.monthly_fee || 4500)]
    );
    await logAudit(req, 'CREATE_HOSTEL', 'Hostel', r.lastInsertRowid, b.name.trim());
    res.status(201).json({ hostel: await queryOne('SELECT * FROM hostels WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to create hostel block') });
  }
});

router.put('/hostels/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM hostels WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Hostel block not found' });
  const b = req.body || {};
  if (b.hostel_type && !['Boys', 'Girls'].includes(b.hostel_type)) {
    return res.status(400).json({ error: 'Hostel type must be Boys or Girls' });
  }
  try {
    await runQuery(
      'UPDATE hostels SET name = ?, hostel_type = ?, building_code = ?, warden_staff_id = ?, total_floors = ?, monthly_fee = ? WHERE id = ?',
      [
        b.name ?? existing.name,
        b.hostel_type ?? existing.hostel_type,
        b.building_code ?? existing.building_code,
        b.warden_staff_id !== undefined ? (b.warden_staff_id ? Number(b.warden_staff_id) : null) : existing.warden_staff_id,
        b.total_floors !== undefined ? Number(b.total_floors) : existing.total_floors,
        b.monthly_fee !== undefined ? Number(b.monthly_fee) : existing.monthly_fee,
        id,
      ]
    );
    await logAudit(req, 'UPDATE_HOSTEL', 'Hostel', id, b.name ?? existing.name);
    res.json({ hostel: await queryOne('SELECT * FROM hostels WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update hostel block') });
  }
});

router.delete('/hostels/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM hostels WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Hostel block not found' });
  const activeAlloc = await queryOne("SELECT COUNT(*) AS cnt FROM hostel_allocations WHERE hostel_id = ? AND status = 'Active'", [id]);
  if ((activeAlloc?.cnt || 0) > 0) {
    return res.status(400).json({ error: 'Cannot delete hostel with active student bed allotments' });
  }
  await runQuery('DELETE FROM hostels WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_HOSTEL', 'Hostel', id, existing.name);
  res.json({ message: 'Hostel block deleted' });
});

// Rooms CRUD
router.post('/rooms', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const { hostel_id, room_number, floor = 1, capacity = 2, room_type = 'Double' } = req.body || {};
  if (!hostel_id || !room_number) return res.status(400).json({ error: 'Hostel and room number required' });
  try {
    const r = await runQuery(
      'INSERT INTO rooms (hostel_id, room_number, floor, capacity, room_type) VALUES (?, ?, ?, ?, ?)',
      [Number(hostel_id), String(room_number).trim(), Number(floor), Number(capacity), room_type]
    );
    await logAudit(req, 'CREATE_HOSTEL_ROOM', 'Hostel', r.lastInsertRowid, `Room ${room_number}`);
    res.status(201).json({ room: await queryOne('SELECT * FROM rooms WHERE id = ?', [r.lastInsertRowid]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to add hostel room') });
  }
});

router.put('/rooms/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM rooms WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Room not found' });
  const b = req.body || {};
  const nextCap = b.capacity !== undefined ? Number(b.capacity) : existing.capacity;
  if (!Number.isFinite(nextCap) || nextCap < existing.occupied_beds || nextCap < 1) {
    return res.status(400).json({ error: `Room capacity must be at least current occupied beds (${existing.occupied_beds})` });
  }
  const nextStatus = b.status && b.status === 'Maintenance'
    ? 'Maintenance'
    : (existing.occupied_beds >= nextCap ? 'Full' : 'Available');
  try {
    await runQuery(
      'UPDATE rooms SET hostel_id = ?, room_number = ?, floor = ?, capacity = ?, room_type = ?, status = ? WHERE id = ?',
      [
        b.hostel_id !== undefined ? Number(b.hostel_id) : existing.hostel_id,
        b.room_number !== undefined ? String(b.room_number).trim() : existing.room_number,
        b.floor !== undefined ? Number(b.floor) : existing.floor,
        nextCap,
        b.room_type ?? existing.room_type,
        nextStatus,
        id,
      ]
    );
    await logAudit(req, 'UPDATE_HOSTEL_ROOM', 'Hostel', id, `Room ${b.room_number ?? existing.room_number}`);
    res.json({ room: await queryOne('SELECT * FROM rooms WHERE id = ?', [id]) });
  } catch (err) {
    res.status(400).json({ error: safeClientError(err, 'Failed to update room') });
  }
});

router.delete('/rooms/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM rooms WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Room not found' });
  if (existing.occupied_beds > 0) {
    return res.status(400).json({ error: 'Cannot delete a room that currently has occupied beds' });
  }
  await runQuery('DELETE FROM rooms WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_HOSTEL_ROOM', 'Hostel', id, `Room ${existing.room_number}`);
  res.json({ message: 'Hostel room deleted' });
});

// Bed Allocations CRUD
router.post('/allocate', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const { student_id, room_id, bed_number = 'B1', fee_status = 'Paid' } = req.body || {};
  const room = await queryOne('SELECT * FROM rooms WHERE id = ?', [Number(room_id)]);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  if (room.occupied_beds >= room.capacity) return res.status(400).json({ error: 'Room is at full capacity' });

  const alloc = await transaction(async () => {
    const r = await runQuery(
      "INSERT INTO hostel_allocations (student_id, hostel_id, room_id, bed_number, allotted_date, fee_status, status) VALUES (?, ?, ?, ?, date('now'), ?, 'Active')",
      [Number(student_id), room.hostel_id, room.id, bed_number, fee_status]
    );
    const nextOcc = room.occupied_beds + 1;
    await runQuery('UPDATE rooms SET occupied_beds = ?, status = ? WHERE id = ?', [nextOcc, nextOcc >= room.capacity ? 'Full' : 'Available', room.id]);

    // ── Auto-assign hostel fee based on student gender ───────────────────
    const hostelBlock = await queryOne('SELECT hostel_type FROM hostels WHERE id = ?', [room.hostel_id]);
    const studentRow = await queryOne('SELECT gender FROM students WHERE id = ?', [Number(student_id)]);
    const isFemale = /female|girl|women/i.test(studentRow?.gender || '') || hostelBlock?.hostel_type === 'Girls';
    const hostelKey = isFemale ? 'hostel_girls' : 'hostel_boys';
    const hostelFeeCfg = await queryOne('SELECT * FROM dept_fee_configs WHERE config_key = ? AND is_active = 1', [hostelKey]);
    if (hostelFeeCfg) {
      const existingHostelFee = await queryOne(
        "SELECT id FROM student_fees WHERE student_id = ? AND fee_type = 'Hostel' AND status != 'Paid'",
        [Number(student_id)]
      );
      if (!existingHostelFee) {
        const dueDate = `${new Date().getFullYear()}-12-31`;
        await runQuery(
          "INSERT INTO student_fees (student_id, fee_type, title, total_amount, discount_amount, paid_amount, due_date, status) VALUES (?, 'Hostel', ?, ?, 0, 0, ?, 'Pending')",
          [Number(student_id), hostelFeeCfg.label, Number(hostelFeeCfg.amount), dueDate]
        );
      }
    }
    // ────────────────────────────────────────────────────────────────────

    return await queryOne('SELECT * FROM hostel_allocations WHERE id = ?', [r.lastInsertRowid]);
  });
  await logAudit(req, 'ALLOCATE_HOSTEL_BED', 'Hostel', alloc.id, `Student ${student_id} -> Room ${room.room_number}`);
  res.status(201).json({ allocation: alloc });
});

router.put('/allocations/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  if (b.status && !VALID_ALLOC_STATUSES.has(b.status)) {
    return res.status(400).json({ error: 'Invalid allocation status' });
  }
  try {
    const updated = await transaction(async () => {
      const existing = await queryOne('SELECT * FROM hostel_allocations WHERE id = ?', [id]);
      if (!existing) {
        const err = new Error('Hostel allocation not found');
        err.statusCode = 404;
        throw err;
      }

      const nextRoomId = b.room_id !== undefined && b.room_id !== '' ? Number(b.room_id) : existing.room_id;
      const nextStatus = b.status ?? existing.status;
      const roomChanged = nextRoomId !== existing.room_id;
      const wasActive = existing.status === 'Active';
      const willBeActive = nextStatus === 'Active';

      const targetRoom = await queryOne('SELECT * FROM rooms WHERE id = ?', [nextRoomId]);
      if (!targetRoom) {
        const err = new Error('Target room not found');
        err.statusCode = 404;
        throw err;
      }

      if (wasActive && (!willBeActive || roomChanged)) {
        await runQuery('UPDATE rooms SET occupied_beds = MAX(0, occupied_beds - 1) WHERE id = ?', [existing.room_id]);
        await syncRoomStatus(existing.room_id);
      }

      if (willBeActive && (!wasActive || roomChanged)) {
        const freshTarget = await queryOne('SELECT * FROM rooms WHERE id = ?', [nextRoomId]);
        if (freshTarget.occupied_beds >= freshTarget.capacity) {
          const err = new Error('Target room is at full capacity');
          err.statusCode = 400;
          throw err;
        }
        await runQuery('UPDATE rooms SET occupied_beds = occupied_beds + 1 WHERE id = ?', [nextRoomId]);
        await syncRoomStatus(nextRoomId);
      }

      const vacatedDate = nextStatus === 'Vacated' ? (existing.vacated_date || new Date().toISOString().slice(0, 10)) : null;
      await runQuery(
        'UPDATE hostel_allocations SET hostel_id = ?, room_id = ?, bed_number = ?, fee_status = ?, status = ?, vacated_date = ? WHERE id = ?',
        [
          targetRoom.hostel_id,
          nextRoomId,
          b.bed_number ?? existing.bed_number,
          b.fee_status ?? existing.fee_status,
          nextStatus,
          vacatedDate,
          id,
        ]
      );
      return await queryOne('SELECT * FROM hostel_allocations WHERE id = ?', [id]);
    });
    await logAudit(req, 'UPDATE_HOSTEL_ALLOCATION', 'Hostel', id, `Status=${updated.status}, Room=${updated.room_id}`);
    res.json({ allocation: updated });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: err.statusCode ? err.message : safeClientError(err, 'Failed to update allocation') });
  }
});

router.delete('/allocations/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM hostel_allocations WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Hostel allocation not found' });
  await transaction(async () => {
    if (existing.status === 'Active') {
      await runQuery('UPDATE rooms SET occupied_beds = MAX(0, occupied_beds - 1) WHERE id = ?', [existing.room_id]);
      await syncRoomStatus(existing.room_id);
    }
    await runQuery('DELETE FROM hostel_allocations WHERE id = ?', [id]);
  });
  await logAudit(req, 'DELETE_HOSTEL_ALLOCATION', 'Hostel', id, `Removed allocation ${id}`);
  res.json({ message: 'Hostel allocation removed' });
});

// Complaints CRUD
router.post('/complaints', authenticate, async (req, res) => {
  const { hostel_id, room_id, category, description } = req.body || {};
  let studentId = null;
  if (req.user.role === 'Student') {
    studentId = req.user.student_id;
  } else if (req.user.role === 'Parent') {
    const reqSid = Number(req.body?.student_id);
    const linked = reqSid ? await queryOne('SELECT 1 AS ok FROM student_guardians WHERE student_id = ? AND guardian_user_id = ? LIMIT 1', [reqSid, req.user.id]) : null;
    if (!linked) return res.status(403).json({ error: 'Parent can only submit hostel complaints for linked children' });
    studentId = reqSid;
  } else if (req.user.role === 'Admin' || req.user.is_institution_leader || (req.user.permissions || []).includes('hostel.manage')) {
    studentId = Number(req.body?.student_id);
  } else {
    return res.status(403).json({ error: 'Only students, linked parents, or hostel staff can submit complaints' });
  }
  if (!studentId || !hostel_id || !category || !description) {
    return res.status(400).json({ error: 'Hostel, category, and description required' });
  }
  const r = await runQuery(
    'INSERT INTO hostel_complaints (student_id, hostel_id, room_id, category, description) VALUES (?, ?, ?, ?, ?)',
    [studentId, Number(hostel_id), room_id ? Number(room_id) : null, category, description]
  );
  res.status(201).json({ complaint: await queryOne('SELECT * FROM hostel_complaints WHERE id = ?', [r.lastInsertRowid]) });
});

router.patch('/complaints/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM hostel_complaints WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Complaint not found' });
  const { status } = req.body || {};
  if (!VALID_COMPLAINT_STATUSES.has(status)) {
    return res.status(400).json({ error: 'Status must be Open, In Progress, or Resolved' });
  }
  await runQuery('UPDATE hostel_complaints SET status = ? WHERE id = ?', [status, id]);
  await logAudit(req, 'UPDATE_HOSTEL_COMPLAINT', 'Hostel', id, `Status -> ${status}`);
  res.json({ message: 'Complaint updated', complaint: await queryOne('SELECT * FROM hostel_complaints WHERE id = ?', [id]) });
});

router.delete('/complaints/:id', authenticate, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM hostel_complaints WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Complaint not found' });

  const isHostelManager = req.user.role === 'Admin' || req.user.is_institution_leader || (req.user.role === 'Staff' && /hostel|welfare/i.test(req.user.staff_designation || ''));
  const isOwnOpen = req.user.role === 'Student' && req.user.student_id === existing.student_id && existing.status === 'Open';
  if (!isHostelManager && !isOwnOpen) {
    return res.status(403).json({ error: 'Only Hostel Officer or applicant student (while Open) can remove this complaint' });
  }
  await runQuery('DELETE FROM hostel_complaints WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_HOSTEL_COMPLAINT', 'Hostel', id, `Removed complaint ${id}`);
  res.json({ message: 'Complaint removed' });
});

// Gate Entry/Exit Logs
router.post('/logs', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const { student_id, hostel_id, log_type, remarks } = req.body || {};
  if (!student_id || !hostel_id || !log_type) return res.status(400).json({ error: 'Student, hostel, and log type required' });
  if (!['In', 'Out', 'Attendance'].includes(log_type)) {
    return res.status(400).json({ error: 'Log type must be In, Out, or Attendance' });
  }
  const r = await runQuery(
    'INSERT INTO hostel_logs (student_id, hostel_id, log_type, remarks) VALUES (?, ?, ?, ?)',
    [Number(student_id), Number(hostel_id), log_type, remarks || '']
  );
  await logAudit(req, 'CREATE_HOSTEL_LOG', 'Hostel', r.lastInsertRowid, `Student ${student_id} (${log_type})`);
  res.status(201).json({ log: await queryOne('SELECT * FROM hostel_logs WHERE id = ?', [r.lastInsertRowid]) });
});

router.delete('/logs/:id', authenticate, authorizeStaffOrRoles(['Hostel']), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM hostel_logs WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Log entry not found' });
  await runQuery('DELETE FROM hostel_logs WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_HOSTEL_LOG', 'Hostel', id, `Deleted gate log ${id}`);
  res.json({ message: 'Log entry deleted' });
});

export default router;
