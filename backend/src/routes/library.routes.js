import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import { authenticate, authorizeStaffOrRoles, createNotification, logAudit, matchesDesignation } from '../middleware/auth.js';
import { parsePagination } from '../middleware/validate.js';

const router = createAsyncRouter();

router.get('/books', authenticate, async (req, res) => {
  const { search = '', category = '', status = '' } = req.query;
  const where = ['1=1'];
  const params = [];
  if (search) {
    const l = `%${search}%`;
    where.push('(title LIKE ? OR author LIKE ? OR isbn LIKE ? OR book_code LIKE ?)');
    params.push(l, l, l, l);
  }
  if (category) { where.push('category = ?'); params.push(category); }
  if (status) { where.push('status = ?'); params.push(status); }

  const rows = await queryAll(`SELECT * FROM books WHERE ${where.join(' AND ')} ORDER BY id DESC`, params);
  res.json({ data: rows });
});

router.post('/books', authenticate, authorizeStaffOrRoles(['Library']), async (req, res) => {
  const b = req.body || {};
  if (!b.isbn || !b.title || !b.author || !b.category) {
    return res.status(400).json({ error: 'ISBN, title, author, and category are required' });
  }
  const seq = ((await queryOne('SELECT COALESCE(MAX(id), 0) + 1 AS nxt FROM books'))?.nxt || 1);
  const code = b.book_code || `BK-${1000 + seq}`;
  const qty = Number(b.quantity || 1);
  const r = await runQuery(
    `INSERT INTO books (book_code, isbn, title, author, publisher, category, edition, quantity, available_copies, shelf_location, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Available')`,
    [code, b.isbn, b.title, b.author, b.publisher || '', b.category, b.edition || '1st', qty, qty, b.shelf_location || 'A-01']
  );
  await logAudit(req, 'ADD_BOOK', 'Library', r.lastInsertRowid, b.title);
  res.status(201).json({ book: await queryOne('SELECT * FROM books WHERE id = ?', [r.lastInsertRowid]) });
});

router.put('/books/:id', authenticate, authorizeStaffOrRoles(['Library']), async (req, res) => {
  const id = Number(req.params.id);
  const ex = await queryOne('SELECT * FROM books WHERE id = ?', [id]);
  if (!ex) return res.status(404).json({ error: 'Book not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE books SET title=?, author=?, publisher=?, category=?, edition=?, quantity=?, available_copies=?, shelf_location=?, status=? WHERE id=?',
    [b.title ?? ex.title, b.author ?? ex.author, b.publisher ?? ex.publisher, b.category ?? ex.category, b.edition ?? ex.edition, b.quantity ?? ex.quantity, b.available_copies ?? ex.available_copies, b.shelf_location ?? ex.shelf_location, b.status ?? ex.status, id]
  );
  res.json({ book: await queryOne('SELECT * FROM books WHERE id = ?', [id]) });
});

router.delete('/books/:id', authenticate, authorizeStaffOrRoles(['Library']), async (req, res) => {
  const id = Number(req.params.id);
  const ex = await queryOne('SELECT * FROM books WHERE id = ?', [id]);
  if (!ex) return res.status(404).json({ error: 'Book not found' });
  const activeLoans = (await queryOne("SELECT COUNT(*) AS cnt FROM book_transactions WHERE book_id = ? AND status IN ('Issued','Overdue')", [id]))?.cnt || 0;
  if (activeLoans > 0) {
    return res.status(409).json({ error: `Cannot delete book with ${activeLoans} active unreturned issue(s)` });
  }
  await runQuery('DELETE FROM books WHERE id = ?', [id]);
  await logAudit(req, 'DELETE_BOOK', 'Library', id, `${ex.book_code}: ${ex.title}`);
  res.json({ message: 'Book removed from catalog' });
});

router.get('/borrowers', authenticate, authorizeStaffOrRoles(['Library']), async (req, res) => {
  const q = String(req.query.q || '').trim();
  const like = `%${q}%`;
  const where = q ? 'AND (u.full_name LIKE ? OR u.username LIKE ?)' : '';
  const params = q ? [like, like] : [];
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

router.get('/transactions', authenticate, authorizeStaffOrRoles(['Library'], ['Faculty', 'Student']), async (req, res) => {
  const isLibAdmin = req.user.role === 'Admin' || req.user.is_institution_leader || (req.user.role === 'Staff' && matchesDesignation(req.user.staff_designation, ['Library']));
  const { status = '', search = '' } = req.query;
  const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 200 });

  const where = ['1=1'];
  const params = [];
  if (!isLibAdmin) {
    where.push('bt.borrower_user_id = ?');
    params.push(req.user.id);
  }
  if (status) {
    where.push('bt.status = ?');
    params.push(status);
  }
  if (search) {
    const l = `%${search}%`;
    where.push('(b.book_code LIKE ? OR b.title LIKE ? OR u.full_name LIKE ? OR u.username LIKE ?)');
    params.push(l, l, l, l);
  }

  const total = (await queryOne(
    `SELECT COUNT(*) AS cnt
     FROM book_transactions bt
     JOIN books b ON b.id = bt.book_id
     JOIN users u ON u.id = bt.borrower_user_id
     WHERE ${where.join(' AND ')}`,
    params
  ))?.cnt || 0;

  const rows = await queryAll(
    `SELECT bt.*, b.book_code, b.title AS book_title, b.author, u.full_name AS borrower_name, u.username AS borrower_username
     FROM book_transactions bt
     JOIN books b ON b.id = bt.book_id
     JOIN users u ON u.id = bt.borrower_user_id
     WHERE ${where.join(' AND ')}
     ORDER BY bt.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  res.json({ data: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
});

router.post('/issue', authenticate, authorizeStaffOrRoles(['Library']), async (req, res) => {
  const { book_id, borrower_user_id, borrower_type = 'Student', due_date } = req.body || {};
  const book = await queryOne('SELECT * FROM books WHERE id = ?', [Number(book_id)]);
  if (!book) return res.status(404).json({ error: 'Book not found' });
  if (book.available_copies < 1) return res.status(400).json({ error: 'No available copies left' });

  const defaultDue = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const finalDue = due_date || defaultDue;

  const tx = await transaction(async () => {
    const r = await runQuery(
      "INSERT INTO book_transactions (book_id, borrower_user_id, borrower_type, issue_date, due_date, status, issued_by) VALUES (?, ?, ?, date('now'), ?, 'Issued', ?)",
      [book.id, Number(borrower_user_id), borrower_type, finalDue, req.user.id]
    );
    const newAvail = book.available_copies - 1;
    await runQuery("UPDATE books SET available_copies = ?, status = ? WHERE id = ?", [newAvail, newAvail === 0 ? 'Issued' : 'Available', book.id]);
    return await queryOne('SELECT * FROM book_transactions WHERE id = ?', [r.lastInsertRowid]);
  });

  await createNotification({
    userId: Number(borrower_user_id),
    title: 'Library Book Issued',
    message: `'${book.title}' issued. Due date: ${finalDue}.`,
    category: 'Library',
    link: '/library',
  });
  res.status(201).json({ transaction: tx });
});

router.post('/transactions/:id/return', authenticate, authorizeStaffOrRoles(['Library']), async (req, res) => {
  const tx = await queryOne('SELECT * FROM book_transactions WHERE id = ?', [req.params.id]);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });
  if (tx.status === 'Returned') return res.status(400).json({ error: 'Book already returned' });

  const finePerDay = (await queryOne('SELECT library_fine_per_day FROM college_settings WHERE id = 1'))?.library_fine_per_day || 5;
  const dueMs = new Date(tx.due_date).getTime();
  const nowMs = Date.now();
  const lateDays = Math.max(0, Math.floor((nowMs - dueMs) / 86400000));
  const fine = lateDays * finePerDay;

  await transaction(async () => {
    await runQuery("UPDATE book_transactions SET return_date = date('now'), fine_amount = ?, status = 'Returned' WHERE id = ?", [fine, tx.id]);
    await runQuery("UPDATE books SET available_copies = MIN(quantity, available_copies + 1), status = 'Available' WHERE id = ?", [tx.book_id]);
  });

  res.json({ message: 'Book returned', fine_amount: fine });
});

router.post('/transactions/:id/renew', authenticate, async (req, res) => {
  const tx = await queryOne('SELECT * FROM book_transactions WHERE id = ?', [req.params.id]);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });

  const isLibAdmin = req.user.role === 'Admin' || req.user.is_institution_leader || (req.user.role === 'Staff' && matchesDesignation(req.user.staff_designation, ['Library']));
  if (!isLibAdmin && tx.borrower_user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied: you can only renew your own issued books' });
  }
  if (tx.status !== 'Issued') {
    return res.status(400).json({ error: `Cannot renew a book with status '${tx.status}'` });
  }
  if ((tx.renewal_count || 0) >= 2) {
    return res.status(400).json({ error: 'Maximum renewal limit (2) reached for this transaction' });
  }

  const nextDue = new Date(new Date(tx.due_date).getTime() + 7 * 86400000).toISOString().slice(0, 10);
  await runQuery("UPDATE book_transactions SET due_date = ?, renewal_count = renewal_count + 1, status = 'Issued' WHERE id = ?", [nextDue, tx.id]);
  res.json({ message: 'Renewed for 7 days', due_date: nextDue });
});

router.post('/transactions/:id/lost', authenticate, authorizeStaffOrRoles(['Library']), async (req, res) => {
  const tx = await queryOne('SELECT * FROM book_transactions WHERE id = ?', [req.params.id]);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });
  await transaction(async () => {
    await runQuery("UPDATE book_transactions SET status = 'Lost', fine_amount = 500 WHERE id = ?", [tx.id]);
    await runQuery("UPDATE books SET quantity = MAX(0, quantity - 1) WHERE id = ?", [tx.book_id]);
  });
  res.json({ message: 'Book marked as lost with replacement fine ₹500' });
});

export default router;
