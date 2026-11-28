import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, authorizeRoles, createNotification, logAudit } from '../middleware/auth.js';

const router = createAsyncRouter();

function canModifyPublishedItem(user, creatorUserId) {
  if (!user) return false;
  return user.role === 'Admin' || user.is_institution_leader || creatorUserId === user.id;
}

router.get('/', authenticate, async (req, res) => {
  const events = await queryAll(
    `SELECT e.*, d.code AS department_code,
            (SELECT COUNT(*) FROM event_registrations er WHERE er.event_id = e.id) AS registered_count,
            EXISTS(SELECT 1 FROM event_registrations er WHERE er.event_id = e.id AND er.user_id = ?) AS is_registered
     FROM events e
     LEFT JOIN departments d ON d.id = e.department_id
     ORDER BY e.event_date ASC`,
    [req.user.id]
  );

  const annWhere = (req.user.role === 'Admin' || req.user.is_institution_leader)
    ? '1=1'
    : "(a.audience = 'All' OR a.audience = ?)";
  const annParams = (req.user.role === 'Admin' || req.user.is_institution_leader) ? [] : [req.user.role];

  const announcements = await queryAll(
    `SELECT a.*, d.code AS department_code, u.full_name AS published_by_name
     FROM announcements a
     LEFT JOIN departments d ON d.id = a.department_id
     LEFT JOIN users u ON u.id = a.published_by
     WHERE ${annWhere}
     ORDER BY a.publish_date DESC, a.id DESC`,
    annParams
  );

  res.json({ events, announcements });
});

router.post('/events', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.category || !b.description || !b.event_date || !b.venue) {
    return res.status(400).json({ error: 'All event fields are required' });
  }
  const r = await runQuery(
    'INSERT INTO events (title, category, description, event_date, start_time, venue, audience, department_id, max_participants, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [b.title, b.category, b.description, b.event_date, b.start_time || '10:00', b.venue, b.audience || 'All', b.department_id ? Number(b.department_id) : null, b.max_participants ? Number(b.max_participants) : null, req.user.id]
  );
  await createNotification({
    roleTarget: b.audience || 'All',
    title: `Upcoming Event: ${b.title}`,
    message: `${b.category} on ${b.event_date} at ${b.venue}.`,
    category: 'Events',
    link: '/events',
  });
  await logAudit(req, 'CREATE_EVENT', 'Events', r.lastInsertRowid, b.title);
  res.status(201).json({ event: await queryOne('SELECT * FROM events WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/events/:id', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM events WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Event not found' });
  if (!canModifyPublishedItem(req.user, existing.created_by)) {
    return res.status(403).json({ error: 'Only Admin, Principal, or the event creator can edit this event' });
  }
  const b = req.body || {};
  await runQuery(
    `UPDATE events SET title = ?, category = ?, description = ?, event_date = ?, start_time = ?,
     venue = ?, audience = ?, department_id = ?, max_participants = ? WHERE id = ?`,
    [
      b.title ?? existing.title,
      b.category ?? existing.category,
      b.description ?? existing.description,
      b.event_date ?? existing.event_date,
      b.start_time ?? existing.start_time,
      b.venue ?? existing.venue,
      b.audience ?? existing.audience,
      b.department_id !== undefined ? (b.department_id ? Number(b.department_id) : null) : existing.department_id,
      b.max_participants !== undefined ? (b.max_participants ? Number(b.max_participants) : null) : existing.max_participants,
      id,
    ]
  );
  await logAudit(req, 'UPDATE_EVENT', 'Events', id, b.title ?? existing.title);
  res.json({ event: await queryOne('SELECT * FROM events WHERE id = ?', [id]) });
});

router.delete('/events/:id', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM events WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Event not found' });
  if (!canModifyPublishedItem(req.user, existing.created_by)) {
    return res.status(403).json({ error: 'Only Admin, Principal, or the event creator can delete this event' });
  }
  await runQuery('DELETE FROM events WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_EVENT', 'Events', id, existing.title);
  res.json({ message: 'Event deleted' });
});

router.post('/events/:id/register', authenticate, async (req, res) => {
  const eventId = Number(req.params.id);
  const ev = await queryOne('SELECT * FROM events WHERE id = ?', [eventId]);
  if (!ev) return res.status(404).json({ error: 'Event not found' });
  try {
    await runQuery('INSERT INTO event_registrations (event_id, user_id) VALUES (?, ?)', [eventId, req.user.id]);
    res.status(201).json({ message: 'Registered for event' });
  } catch {
    res.status(400).json({ error: 'Already registered for this event' });
  }
});

router.delete('/events/:id/register', authenticate, async (req, res) => {
  const eventId = Number(req.params.id);
  const result = await runQuery('DELETE FROM event_registrations WHERE event_id = ? AND user_id = ?', [eventId, req.user.id]);
  if (result.changes === 0) return res.status(404).json({ error: 'Registration not found' });
  res.json({ message: 'Registration cancelled' });
});

router.post('/announcements', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.description || !b.category) {
    return res.status(400).json({ error: 'Title, category and description required' });
  }
  const r = await runQuery(
    "INSERT INTO announcements (title, description, category, publish_date, audience, department_id, attachment_url, published_by) VALUES (?, ?, ?, COALESCE(?, date('now')), ?, ?, ?, ?)",
    [b.title, b.description, b.category, b.publish_date || null, b.audience || 'All', b.department_id ? Number(b.department_id) : null, b.attachment_url || null, req.user.id]
  );
  await createNotification({
    roleTarget: b.audience || 'All',
    title: b.title,
    message: b.description.slice(0, 120),
    category: b.category,
    link: '/events',
  });
  await logAudit(req, 'CREATE_ANNOUNCEMENT', 'Events', r.lastInsertRowid, b.title);
  res.status(201).json({ announcement: await queryOne('SELECT * FROM announcements WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/announcements/:id', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM announcements WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Announcement not found' });
  if (!canModifyPublishedItem(req.user, existing.published_by)) {
    return res.status(403).json({ error: 'Only Admin, Principal, or the notice publisher can edit this announcement' });
  }
  const b = req.body || {};
  await runQuery(
    `UPDATE announcements SET title = ?, description = ?, category = ?, publish_date = COALESCE(?, publish_date),
     audience = ?, department_id = ?, attachment_url = ? WHERE id = ?`,
    [
      b.title ?? existing.title,
      b.description ?? existing.description,
      b.category ?? existing.category,
      b.publish_date ?? null,
      b.audience ?? existing.audience,
      b.department_id !== undefined ? (b.department_id ? Number(b.department_id) : null) : existing.department_id,
      b.attachment_url !== undefined ? (b.attachment_url || null) : existing.attachment_url,
      id,
    ]
  );
  await logAudit(req, 'UPDATE_ANNOUNCEMENT', 'Events', id, b.title ?? existing.title);
  res.json({ announcement: await queryOne('SELECT * FROM announcements WHERE id = ?', [id]) });
});

router.delete('/announcements/:id', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryOne('SELECT * FROM announcements WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Announcement not found' });
  if (!canModifyPublishedItem(req.user, existing.published_by)) {
    return res.status(403).json({ error: 'Only Admin, Principal, or the notice publisher can remove this announcement' });
  }
  await runQuery('DELETE FROM announcements WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_ANNOUNCEMENT', 'Events', id, existing.title);
  res.json({ message: 'Announcement removed' });
});

export default router;
