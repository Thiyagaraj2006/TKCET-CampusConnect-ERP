-- Enterprise Hardening, Governance Roles, Maker-Checker Workflows & Missing ERP Modules
PRAGMA foreign_keys = ON;

-- 1. Session token revocation + password reset tokens
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti TEXT PRIMARY KEY,
  revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 2. Payroll multi-stage approval & rejection audit columns
ALTER TABLE payroll ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'Pending Finance';
ALTER TABLE payroll ADD COLUMN approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payroll ADD COLUMN approved_at TEXT;
ALTER TABLE payroll ADD COLUMN paid_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE payroll ADD COLUMN rejection_reason TEXT;

-- Backfill seeded paid rows cleanly
UPDATE payroll SET approval_status = 'Paid' WHERE payment_status = 'Paid';

-- 3. Leave rejection reason
ALTER TABLE staff_leaves ADD COLUMN rejection_reason TEXT;

-- 4. Tamper-evident hash chain columns on audit_logs
ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT;
ALTER TABLE audit_logs ADD COLUMN row_hash TEXT;

-- 5. Parent-Guardian link table
CREATE TABLE IF NOT EXISTS student_guardians (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_user_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'Parent',
  is_primary INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (parent_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  UNIQUE(parent_user_id, student_id)
);

-- 6. Fee Concessions & Fee Refunds workflow
CREATE TABLE IF NOT EXISTS fee_concessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_fee_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  concession_type TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Rejected')),
  requested_by INTEGER NOT NULL,
  approved_by INTEGER,
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (student_fee_id) REFERENCES student_fees(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS fee_refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  refund_ref TEXT,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Processed', 'Rejected')),
  requested_by INTEGER NOT NULL,
  approved_by INTEGER,
  processed_by INTEGER,
  approved_at TEXT,
  processed_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  FOREIGN KEY (processed_by) REFERENCES users(id)
);

-- 7. Procurement, Vendors, Budgets, Purchase Orders, Invoices & Assets
CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vendor_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Equipment & Lab',
  gstin TEXT,
  contact_person TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Blacklisted', 'Inactive')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS department_budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  department_id INTEGER,
  fiscal_year TEXT NOT NULL DEFAULT '2026-2027',
  category TEXT NOT NULL DEFAULT 'Capex & Lab',
  allocated_amount REAL NOT NULL CHECK (allocated_amount >= 0),
  spent_amount REAL NOT NULL DEFAULT 0 CHECK (spent_amount >= 0),
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Rejected')),
  proposed_by INTEGER NOT NULL,
  approved_by INTEGER,
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (proposed_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS purchase_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pr_number TEXT NOT NULL UNIQUE,
  department_id INTEGER,
  title TEXT NOT NULL,
  item_details TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  estimated_amount REAL NOT NULL CHECK (estimated_amount > 0),
  justification TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Finance' CHECK (status IN ('Pending Finance', 'Pending Treasurer', 'Approved', 'Rejected', 'Ordered')),
  requested_by INTEGER NOT NULL,
  finance_approved_by INTEGER,
  finance_approved_at TEXT,
  final_approved_by INTEGER,
  final_approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (finance_approved_by) REFERENCES users(id),
  FOREIGN KEY (final_approved_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  po_number TEXT NOT NULL UNIQUE,
  pr_id INTEGER NOT NULL,
  vendor_id INTEGER NOT NULL,
  quotation_ref TEXT,
  quoted_amount REAL NOT NULL CHECK (quoted_amount > 0),
  expected_delivery_date TEXT,
  status TEXT NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued', 'Goods Received', 'Cancelled')),
  issued_by INTEGER NOT NULL,
  received_by INTEGER,
  received_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (pr_id) REFERENCES purchase_requests(id) ON DELETE RESTRICT,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE RESTRICT,
  FOREIGN KEY (issued_by) REFERENCES users(id),
  FOREIGN KEY (received_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS vendor_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  po_id INTEGER NOT NULL,
  vendor_id INTEGER NOT NULL,
  invoice_amount REAL NOT NULL CHECK (invoice_amount > 0),
  invoice_date TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'Pending Verification' CHECK (payment_status IN ('Pending Verification', 'Verified', 'Authorized', 'Paid', 'Rejected')),
  submitted_by INTEGER NOT NULL,
  verified_by INTEGER,
  authorized_by INTEGER,
  paid_by INTEGER,
  paid_at TEXT,
  payment_ref TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (po_id) REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE RESTRICT,
  FOREIGN KEY (submitted_by) REFERENCES users(id),
  FOREIGN KEY (verified_by) REFERENCES users(id),
  FOREIGN KEY (authorized_by) REFERENCES users(id),
  FOREIGN KEY (paid_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS campus_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_tag TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  department_id INTEGER,
  location TEXT,
  purchase_date TEXT,
  purchase_cost REAL NOT NULL DEFAULT 0,
  condition_status TEXT NOT NULL DEFAULT 'Good' CHECK (condition_status IN ('Good', 'Maintenance', 'Damaged', 'Disposed')),
  po_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (po_id) REFERENCES purchase_orders(id) ON DELETE SET NULL
);

-- 8. HR Employee Recruitment & Appointment Workflow
CREATE TABLE IF NOT EXISTS job_requisitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  req_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  department_id INTEGER,
  staff_category TEXT NOT NULL DEFAULT 'Faculty' CHECK (staff_category IN ('Faculty', 'Non-Teaching')),
  vacancies INTEGER NOT NULL DEFAULT 1 CHECK (vacancies > 0),
  salary_band TEXT,
  justification TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Open', 'Closed', 'Rejected')),
  requested_by INTEGER NOT NULL,
  approved_by INTEGER,
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS job_applicants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requisition_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  qualification TEXT NOT NULL,
  experience_years INTEGER NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'Applied' CHECK (stage IN ('Applied', 'Shortlisted', 'Interview', 'Recommended', 'Appointed', 'Rejected')),
  interview_notes TEXT,
  offered_salary REAL,
  approved_by INTEGER,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (requisition_id) REFERENCES job_requisitions(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_pr_dept_status ON purchase_requests(department_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON vendor_invoices(payment_status);
CREATE INDEX IF NOT EXISTS idx_concessions_status ON fee_concessions(status);
CREATE INDEX IF NOT EXISTS idx_refunds_status ON fee_refunds(status);
CREATE INDEX IF NOT EXISTS idx_audit_module_created ON audit_logs(module, created_at);
