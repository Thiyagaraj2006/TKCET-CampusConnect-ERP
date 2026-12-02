import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery, transaction } from '../db/connection.js';
import {
  authenticate,
  authorizeRoles,
  authorizeStaffOrRoles,
  isFinanceController,
  isPrincipal,
  isTreasurer,
  logAudit,
  resolveDepartmentScope,
} from '../middleware/auth.js';

const router = createAsyncRouter();

const canManageProcurement = (user) =>
  Boolean(user && (user.role === 'Admin' || user.is_cao || isFinanceController(user) || isTreasurer(user) || (user.role === 'Staff' && /account|finance|procurement|purchase/i.test(user.staff_designation || ''))));

const canFinalApproveCapex = (user) =>
  Boolean(user && (user.role === 'Admin' || user.role === 'Management' || isTreasurer(user) || isPrincipal(user)));

router.get('/overview', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const scope = resolveDepartmentScope(req.user, req.query.department_id);
  const deptWhere = scope.departmentId ? 'WHERE pr.department_id = ?' : '';
  const deptArg = scope.departmentId ? [scope.departmentId] : [];

  const vendors = await queryAll('SELECT * FROM vendors ORDER BY id DESC');
  const budgets = await queryAll(
    `SELECT b.*, d.code AS department_code, d.name AS department_name, pu.full_name AS proposed_by_name, au.full_name AS approved_by_name
     FROM department_budgets b
     LEFT JOIN departments d ON d.id = b.department_id
     LEFT JOIN users pu ON pu.id = b.proposed_by
     LEFT JOIN users au ON au.id = b.approved_by
     ${scope.departmentId ? 'WHERE b.department_id = ?' : ''}
     ORDER BY b.id DESC`,
    deptArg
  );
  const purchaseRequests = await queryAll(
    `SELECT pr.*, d.code AS department_code, ru.full_name AS requested_by_name,
            fu.full_name AS finance_approved_by_name, au.full_name AS final_approved_by_name
     FROM purchase_requests pr
     LEFT JOIN departments d ON d.id = pr.department_id
     LEFT JOIN users ru ON ru.id = pr.requested_by
     LEFT JOIN users fu ON fu.id = pr.finance_approved_by
     LEFT JOIN users au ON au.id = pr.final_approved_by
     ${deptWhere}
     ORDER BY pr.id DESC`,
    deptArg
  );
  const purchaseOrders = await queryAll(
    `SELECT po.*, pr.pr_number, pr.title AS pr_title, v.name AS vendor_name, v.vendor_code
     FROM purchase_orders po
     JOIN purchase_requests pr ON pr.id = po.pr_id
     JOIN vendors v ON v.id = po.vendor_id
     ${scope.departmentId ? 'WHERE pr.department_id = ?' : ''}
     ORDER BY po.id DESC`,
    deptArg
  );
  const invoices = await queryAll(
    `SELECT vi.*, po.po_number, po.quoted_amount, po.status AS po_status, v.name AS vendor_name
     FROM vendor_invoices vi
     JOIN purchase_orders po ON po.id = vi.po_id
     JOIN vendors v ON v.id = vi.vendor_id
     ORDER BY vi.id DESC`
  );
  const assets = await queryAll(
    `SELECT a.*, d.code AS department_code
     FROM campus_assets a
     LEFT JOIN departments d ON d.id = a.department_id
     ${scope.departmentId ? 'WHERE a.department_id = ?' : ''}
     ORDER BY a.id DESC`,
    deptArg
  );

  res.json({
    vendors,
    budgets,
    purchaseRequests,
    purchaseOrders,
    invoices,
    assets,
    capabilities: {
      canManageProcurement: canManageProcurement(req.user),
      canFinanceReview: req.user.role === 'Admin' || isFinanceController(req.user),
      canFinalApprove: canFinalApproveCapex(req.user),
      canCreatePR: req.user.role === 'Admin' || req.user.is_hod || canManageProcurement(req.user) || req.user.is_institution_leader,
    },
  });
});

// Vendors CRUD
router.post('/vendors', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const { name, category = 'General Supplies', gstin = '', contact_person = '', email = '', phone = '', address = '' } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'Vendor name is required' });
  const ins = await transaction(async () => {
    const tmp = `VND-${Date.now().toString().slice(-6)}`;
    const r = await runQuery(
      'INSERT INTO vendors (vendor_code, name, category, gstin, contact_person, email, phone, address) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [tmp, String(name).trim(), category, gstin, contact_person, email, phone, address]
    );
    const code = `VND-${String(r.lastInsertRowid).padStart(3, '0')}`;
    await runQuery('UPDATE vendors SET vendor_code = ? WHERE id = ?', [code, r.lastInsertRowid]);
    return await queryOne('SELECT * FROM vendors WHERE id = ?', [r.lastInsertRowid]);
  });
  await logAudit(req, 'CREATE_VENDOR', 'Procurement', ins.id, `${ins.vendor_code}: ${ins.name}`);
  res.status(201).json({ vendor: ins });
});

router.put('/vendors/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM vendors WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Vendor not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE vendors SET name=?, category=?, gstin=?, contact_person=?, email=?, phone=?, address=?, status=? WHERE id=?',
    [b.name ?? ex.name, b.category ?? ex.category, b.gstin ?? ex.gstin, b.contact_person ?? ex.contact_person, b.email ?? ex.email, b.phone ?? ex.phone, b.address ?? ex.address, b.status ?? ex.status, ex.id]
  );
  await logAudit(req, 'UPDATE_VENDOR', 'Procurement', ex.id, b.name ?? ex.name);
  res.json({ vendor: await queryOne('SELECT * FROM vendors WHERE id = ?', [ex.id]) });
});

router.delete('/vendors/:id', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM vendors WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Vendor not found' });
  const pos = (await queryOne('SELECT COUNT(*) AS cnt FROM purchase_orders WHERE vendor_id = ?', [ex.id]))?.cnt || 0;
  if (pos > 0) return res.status(409).json({ error: 'Cannot delete vendor with existing purchase orders' });
  await runQuery('DELETE FROM vendors WHERE id = ?', [ex.id]);
  await logAudit(req, 'DELETE_VENDOR', 'Procurement', ex.id, ex.vendor_code);
  res.json({ message: 'Vendor removed' });
});

// Department Budgets
router.post('/budgets', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const nowYr = new Date().getFullYear();
  const { department_id, fiscal_year = `${nowYr}-${nowYr + 1}`, category = 'Capex & Lab', allocated_amount } = req.body || {};
  const amt = Number(allocated_amount);
  if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'Positive allocated_amount is required' });
  const scope = resolveDepartmentScope(req.user, department_id);
  if (!scope.isGlobal && (!scope.departmentId || (department_id !== undefined && department_id !== null && Number(department_id) !== scope.departmentId))) {
    return res.status(403).json({ error: 'Cannot submit purchase requests for another department' });
  }
  const effDept = scope.isGlobal ? (department_id ? Number(department_id) : null) : scope.departmentId;
  const r = await runQuery(
    'INSERT INTO department_budgets (department_id, fiscal_year, category, allocated_amount, proposed_by) VALUES (?, ?, ?, ?, ?)',
    [effDept, fiscal_year, category, amt, req.user.id]
  );
  await logAudit(req, 'PROPOSE_BUDGET', 'Procurement', r.lastInsertRowid, `Budget ₹${amt} (${category})`);
  res.status(201).json({ budget: await queryOne('SELECT * FROM department_budgets WHERE id = ?', [r.lastInsertRowid]) });
});

router.patch('/budgets/:id', authenticate, async (req, res) => {
  if (!canFinalApproveCapex(req.user) && !isFinanceController(req.user)) {
    return res.status(403).json({ error: 'Only Treasurer, Principal, Finance Controller, Management, or Admin can approve budgets' });
  }
  const row = await queryOne('SELECT * FROM department_budgets WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Budget proposal not found' });
  if (Number(row.proposed_by) === Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Self-approval violation: proposer cannot approve own budget' });
  }
  const { status, rejection_reason = '' } = req.body || {};
  if (!['Approved', 'Rejected'].includes(status)) return res.status(400).json({ error: 'Status must be Approved or Rejected' });
  if (status === 'Rejected' && !String(rejection_reason).trim()) return res.status(400).json({ error: 'rejection_reason is required' });
  await runQuery(
    "UPDATE department_budgets SET status = ?, approved_by = ?, approved_at = datetime('now'), rejection_reason = ? WHERE id = ?",
    [status, req.user.id, status === 'Rejected' ? String(rejection_reason).trim() : null, row.id]
  );
  await logAudit(req, `BUDGET_${status.toUpperCase()}`, 'Procurement', row.id, `₹${row.allocated_amount}`);
  res.json({ budget: await queryOne('SELECT * FROM department_budgets WHERE id = ?', [row.id]) });
});

// Purchase Requests (HOD/Staff -> Finance Controller -> Treasurer/Principal)
router.post('/purchase-requests', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const { department_id, title, item_details, quantity = 1, estimated_amount, justification } = req.body || {};
  const est = Number(estimated_amount);
  const qty = Number(quantity);
  if (!String(title || '').trim() || !String(item_details || '').trim() || !String(justification || '').trim() || !Number.isFinite(est) || est <= 0 || qty <= 0) {
    return res.status(400).json({ error: 'Title, item_details, positive quantity, estimated_amount, and justification are required' });
  }
  const scope = resolveDepartmentScope(req.user, department_id);
  if (!scope.isGlobal && (!scope.departmentId || (department_id !== undefined && department_id !== null && Number(department_id) !== scope.departmentId))) {
    return res.status(403).json({ error: 'Cannot submit purchase requests for another department' });
  }
  const effDept = scope.isGlobal ? (department_id ? Number(department_id) : null) : scope.departmentId;
  const created = await transaction(async () => {
    const tmp = `PR-${Date.now()}`;
    const ins = await runQuery(
      `INSERT INTO purchase_requests (pr_number, department_id, title, item_details, quantity, estimated_amount, justification, status, requested_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Finance', ?)`,
      [tmp, effDept, String(title).trim(), String(item_details).trim(), qty, est, String(justification).trim(), req.user.id]
    );
    const prNo = `PR-${new Date().getFullYear()}-${String(ins.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE purchase_requests SET pr_number = ? WHERE id = ?', [prNo, ins.lastInsertRowid]);
    return await queryOne('SELECT * FROM purchase_requests WHERE id = ?', [ins.lastInsertRowid]);
  });
  await logAudit(req, 'CREATE_PR', 'Procurement', created.id, `${created.pr_number}: ₹${est}`);
  res.status(201).json({ purchaseRequest: created });
});

router.patch('/purchase-requests/:id/decide', authenticate, async (req, res) => {
  const row = await queryOne('SELECT * FROM purchase_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Purchase request not found' });
  if (Number(row.requested_by) === Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Self-approval violation: requester cannot approve own purchase request' });
  }
  const { decision, rejection_reason = '' } = req.body || {};
  if (!['Approved', 'Rejected'].includes(decision)) return res.status(400).json({ error: 'Decision must be Approved or Rejected' });
  if (decision === 'Rejected' && !String(rejection_reason).trim()) {
    return res.status(400).json({ error: 'rejection_reason is required when rejecting a purchase request' });
  }

  if (row.status === 'Pending Finance') {
    if (req.user.role !== 'Admin' && !isFinanceController(req.user)) {
      return res.status(403).json({ error: 'Finance Controller review is required before executive approval' });
    }
    const nextStatus = decision === 'Rejected' ? 'Rejected' : 'Pending Treasurer';
    await runQuery(
      "UPDATE purchase_requests SET status = ?, finance_approved_by = ?, finance_approved_at = datetime('now'), rejection_reason = ? WHERE id = ?",
      [nextStatus, req.user.id, decision === 'Rejected' ? String(rejection_reason).trim() : null, row.id]
    );
    await logAudit(req, `PR_FINANCE_${decision.toUpperCase()}`, 'Procurement', row.id, `${row.pr_number} -> ${nextStatus}`);
    return res.json({ purchaseRequest: await queryOne('SELECT * FROM purchase_requests WHERE id = ?', [row.id]) });
  }

  if (row.status === 'Pending Treasurer') {
    if (!canFinalApproveCapex(req.user)) {
      return res.status(403).json({ error: 'Only Treasurer, Management, Principal, or Admin can give final PR approval' });
    }
    // Capex limit enforcement: > ₹1,00,000 requires Treasurer/Management/Admin (Principal alone capped at ₹1,00,000)
    if (row.estimated_amount > 100000 && isPrincipal(req.user) && req.user.role !== 'Admin' && !isTreasurer(req.user)) {
      return res.status(403).json({ error: 'Purchase requests above ₹1,00,000 require Treasurer or Board approval' });
    }
    if (row.finance_approved_by && Number(row.finance_approved_by) === Number(req.user.id) && req.user.role !== 'Admin') {
      return res.status(403).json({ error: 'Separation of duties violation: Finance reviewer cannot also give final Treasurer approval' });
    }
    await runQuery(
      "UPDATE purchase_requests SET status = ?, final_approved_by = ?, final_approved_at = datetime('now'), rejection_reason = ? WHERE id = ?",
      [decision, req.user.id, decision === 'Rejected' ? String(rejection_reason).trim() : null, row.id]
    );
    await logAudit(req, `PR_FINAL_${decision.toUpperCase()}`, 'Procurement', row.id, `${row.pr_number} -> ${decision}`);
    return res.json({ purchaseRequest: await queryOne('SELECT * FROM purchase_requests WHERE id = ?', [row.id]) });
  }

  return res.status(409).json({ error: `Purchase request is currently ${row.status}` });
});

// Purchase Orders & Goods Receipt
router.post('/purchase-orders', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const { pr_id, vendor_id, quotation_ref = '', quoted_amount, expected_delivery_date = '' } = req.body || {};
  const pr = await queryOne('SELECT * FROM purchase_requests WHERE id = ?', [Number(pr_id)]);
  if (!pr) return res.status(404).json({ error: 'Purchase request not found' });
  if (pr.status !== 'Approved') return res.status(400).json({ error: 'PO can only be issued for an Approved Purchase Request' });
  const amt = Number(quoted_amount);
  if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'Valid quoted_amount is required' });
  if (amt > pr.estimated_amount * 1.1) {
    return res.status(400).json({ error: 'Quoted PO amount exceeds approved PR estimate tolerance (+10%)' });
  }
  const vendor = await queryOne("SELECT * FROM vendors WHERE id = ? AND status = 'Active'", [Number(vendor_id)]);
  if (!vendor) return res.status(404).json({ error: 'Active vendor not found' });

  const po = await transaction(async () => {
    const tmp = `PO-${Date.now()}`;
    const ins = await runQuery(
      'INSERT INTO purchase_orders (po_number, pr_id, vendor_id, quotation_ref, quoted_amount, expected_delivery_date, issued_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [tmp, pr.id, vendor.id, quotation_ref, amt, expected_delivery_date, req.user.id]
    );
    const poNo = `PO-${new Date().getFullYear()}-${String(ins.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE purchase_orders SET po_number = ? WHERE id = ?', [poNo, ins.lastInsertRowid]);
    await runQuery("UPDATE purchase_requests SET status = 'Ordered' WHERE id = ?", [pr.id]);
    return await queryOne('SELECT * FROM purchase_orders WHERE id = ?', [ins.lastInsertRowid]);
  });
  await logAudit(req, 'ISSUE_PO', 'Procurement', po.id, `${po.po_number} to ${vendor.name} (₹${amt})`);
  res.status(201).json({ purchaseOrder: po });
});

router.patch('/purchase-orders/:id/receive', authenticate, authorizeRoles('Admin', 'Staff', 'Faculty'), async (req, res) => {
  const po = await queryOne('SELECT * FROM purchase_orders WHERE id = ?', [req.params.id]);
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  if (po.status !== 'Issued') return res.status(409).json({ error: `PO is already ${po.status}` });
  await runQuery(
    "UPDATE purchase_orders SET status = 'Goods Received', received_by = ?, received_at = datetime('now') WHERE id = ?",
    [req.user.id, po.id]
  );
  await logAudit(req, 'RECEIVE_PO_GOODS', 'Procurement', po.id, `${po.po_number} verified received`);
  res.json({ purchaseOrder: await queryOne('SELECT * FROM purchase_orders WHERE id = ?', [po.id]) });
});

// Vendor Invoices (3-Way Match: PO + Goods Received -> Verified -> Authorized -> Paid)
router.post('/invoices', authenticate, authorizeStaffOrRoles(['Account', 'Finance Controller']), async (req, res) => {
  const { invoice_number, po_id, invoice_amount, invoice_date } = req.body || {};
  const po = await queryOne('SELECT * FROM purchase_orders WHERE id = ?', [Number(po_id)]);
  if (!po) return res.status(404).json({ error: 'Purchase order not found' });
  const amt = Number(invoice_amount);
  if (!String(invoice_number || '').trim() || !Number.isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: 'invoice_number and positive invoice_amount are required' });
  }
  const ins = await runQuery(
    'INSERT INTO vendor_invoices (invoice_number, po_id, vendor_id, invoice_amount, invoice_date, submitted_by) VALUES (?, ?, ?, ?, ?, ?)',
    [String(invoice_number).trim(), po.id, po.vendor_id, amt, invoice_date || new Date().toISOString().slice(0, 10), req.user.id]
  );
  await logAudit(req, 'SUBMIT_VENDOR_INVOICE', 'Procurement', ins.lastInsertRowid, `${invoice_number} for ${po.po_number}`);
  res.status(201).json({ invoice: await queryOne('SELECT * FROM vendor_invoices WHERE id = ?', [ins.lastInsertRowid]) });
});

router.patch('/invoices/:id/advance', authenticate, async (req, res) => {
  const inv = await queryOne('SELECT * FROM vendor_invoices WHERE id = ?', [req.params.id]);
  if (!inv) return res.status(404).json({ error: 'Vendor invoice not found' });
  const po = await queryOne('SELECT * FROM purchase_orders WHERE id = ?', [inv.po_id]);
  const { action = 'next', rejection_reason = '', payment_ref = '' } = req.body || {};

  if (action === 'reject') {
    if (!String(rejection_reason).trim()) return res.status(400).json({ error: 'rejection_reason is required' });
    if (!canManageProcurement(req.user) && !canFinalApproveCapex(req.user)) return res.status(403).json({ error: 'Insufficient permission' });
    await runQuery("UPDATE vendor_invoices SET payment_status = 'Rejected', rejection_reason = ? WHERE id = ?", [String(rejection_reason).trim(), inv.id]);
    await logAudit(req, 'REJECT_INVOICE', 'Procurement', inv.id, rejection_reason);
    return res.json({ invoice: await queryOne('SELECT * FROM vendor_invoices WHERE id = ?', [inv.id]) });
  }

  if (inv.payment_status === 'Pending Verification') {
    if (req.user.role !== 'Admin' && !isFinanceController(req.user)) {
      return res.status(403).json({ error: 'Only Finance Controller or Admin can verify vendor invoices' });
    }
    if (po.status !== 'Goods Received') {
      return res.status(400).json({ error: '3-way match failed: Goods Receipt must be confirmed on the PO before invoice verification' });
    }
    if (inv.invoice_amount > po.quoted_amount) {
      return res.status(400).json({ error: `3-way match failed: Invoice ₹${inv.invoice_amount} exceeds PO amount ₹${po.quoted_amount}` });
    }
    await runQuery("UPDATE vendor_invoices SET payment_status = 'Verified', verified_by = ? WHERE id = ?", [req.user.id, inv.id]);
    await logAudit(req, 'VERIFY_INVOICE', 'Procurement', inv.id, `3-way matched ${inv.invoice_number}`);
    return res.json({ invoice: await queryOne('SELECT * FROM vendor_invoices WHERE id = ?', [inv.id]) });
  }

  if (inv.payment_status === 'Verified') {
    if (!canFinalApproveCapex(req.user)) {
      return res.status(403).json({ error: 'Only Treasurer, Management, Principal, or Admin can authorize vendor payments' });
    }
    if (Number(inv.verified_by) === Number(req.user.id) && req.user.role !== 'Admin') {
      return res.status(403).json({ error: 'Separation of duties violation: verifier cannot authorize payment' });
    }
    await runQuery("UPDATE vendor_invoices SET payment_status = 'Authorized', authorized_by = ? WHERE id = ?", [req.user.id, inv.id]);
    await logAudit(req, 'AUTHORIZE_VENDOR_PAYMENT', 'Procurement', inv.id, inv.invoice_number);
    return res.json({ invoice: await queryOne('SELECT * FROM vendor_invoices WHERE id = ?', [inv.id]) });
  }

  if (inv.payment_status === 'Authorized') {
    if (!canManageProcurement(req.user)) {
      return res.status(403).json({ error: 'Finance / Accounts / Admin role required to release vendor payment' });
    }
    if (Number(inv.authorized_by) === Number(req.user.id) && req.user.role !== 'Admin') {
      return res.status(403).json({ error: 'Separation of duties violation: authorizer cannot disburse same payment' });
    }
    await runQuery(
      "UPDATE vendor_invoices SET payment_status = 'Paid', paid_by = ?, paid_at = datetime('now'), payment_ref = COALESCE(NULLIF(?, ''), 'UTR-' || id) WHERE id = ?",
      [req.user.id, payment_ref, inv.id]
    );
    await logAudit(req, 'PAY_VENDOR_INVOICE', 'Procurement', inv.id, `${inv.invoice_number}: ₹${inv.invoice_amount}`);
    return res.json({ invoice: await queryOne('SELECT * FROM vendor_invoices WHERE id = ?', [inv.id]) });
  }

  return res.status(409).json({ error: `Invoice is already ${inv.payment_status}` });
});

// Campus Fixed Assets & Inventory
router.post('/assets', authenticate, authorizeStaffOrRoles(['Account', 'IT Administrator']), async (req, res) => {
  const { name, category = 'IT & Lab Hardware', department_id = null, location = '', purchase_cost = 0, condition_status = 'Good', po_id = null } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'Asset name is required' });
  const created = await transaction(async () => {
    const tmp = `AST-${Date.now()}`;
    const r = await runQuery(
      'INSERT INTO campus_assets (asset_tag, name, category, department_id, location, purchase_date, purchase_cost, condition_status, po_id) VALUES (?, ?, ?, ?, ?, date(\'now\'), ?, ?, ?)',
      [tmp, String(name).trim(), category, department_id ? Number(department_id) : null, location, Number(purchase_cost || 0), condition_status, po_id ? Number(po_id) : null]
    );
    const tag = `TKCET-AST-${String(r.lastInsertRowid).padStart(4, '0')}`;
    await runQuery('UPDATE campus_assets SET asset_tag = ? WHERE id = ?', [tag, r.lastInsertRowid]);
    return await queryOne('SELECT * FROM campus_assets WHERE id = ?', [r.lastInsertRowid]);
  });
  await logAudit(req, 'CREATE_ASSET', 'Procurement', created.id, `${created.asset_tag}: ${created.name}`);
  res.status(201).json({ asset: created });
});

router.put('/assets/:id', authenticate, authorizeStaffOrRoles(['Account', 'IT Administrator']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM campus_assets WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Asset not found' });
  const b = req.body || {};
  await runQuery(
    'UPDATE campus_assets SET name=?, category=?, location=?, purchase_cost=?, condition_status=? WHERE id=?',
    [b.name ?? ex.name, b.category ?? ex.category, b.location ?? ex.location, Number(b.purchase_cost ?? ex.purchase_cost), b.condition_status ?? ex.condition_status, ex.id]
  );
  await logAudit(req, 'UPDATE_ASSET', 'Procurement', ex.id, ex.asset_tag);
  res.json({ asset: await queryOne('SELECT * FROM campus_assets WHERE id = ?', [ex.id]) });
});

router.delete('/assets/:id', authenticate, authorizeStaffOrRoles(['Account', 'IT Administrator']), async (req, res) => {
  const ex = await queryOne('SELECT * FROM campus_assets WHERE id = ?', [req.params.id]);
  if (!ex) return res.status(404).json({ error: 'Asset not found' });
  await runQuery('DELETE FROM campus_assets WHERE id = ?', [ex.id]);
  await logAudit(req, 'DELETE_ASSET', 'Procurement', ex.id, ex.asset_tag);
  res.json({ message: 'Asset removed from register' });
});

router.delete('/purchase-requests/:id', authenticate, authorizeRoles('Admin', 'Faculty', 'Staff', 'Management'), async (req, res) => {
  const row = await queryOne('SELECT * FROM purchase_requests WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Purchase request not found' });
  if (row.status !== 'Pending Finance') return res.status(409).json({ error: 'Only unreviewed Pending Finance PRs can be withdrawn' });
  if (Number(row.requested_by) !== Number(req.user.id) && req.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Only the PR creator or Admin can delete this request' });
  }
  await runQuery('DELETE FROM purchase_requests WHERE id = ?', [row.id]);
  await logAudit(req, 'DELETE_PR', 'Procurement', row.id, row.pr_number);
  res.json({ message: 'Purchase request withdrawn' });
});

export default router;
