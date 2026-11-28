-- Migration 002: Multi-level leave approval workflow (Dept Staff -> HOD -> Principal)
-- and department ownership on classrooms.
PRAGMA foreign_keys = OFF;

CREATE TABLE staff_leaves_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id INTEGER NOT NULL,
  leave_type TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days_count INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending HOD' CHECK (status IN ('Pending', 'Pending HOD', 'Pending Principal', 'Approved', 'Rejected')),
  hod_approved_by INTEGER,
  hod_approved_at TEXT,
  approved_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE,
  FOREIGN KEY (hod_approved_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

INSERT INTO staff_leaves_new (id, staff_id, leave_type, start_date, end_date, days_count, reason, status, approved_by, created_at)
SELECT id, staff_id, leave_type, start_date, end_date, days_count, reason,
       CASE WHEN status = 'Pending' THEN 'Pending HOD' ELSE status END,
       approved_by, created_at
FROM staff_leaves;

DROP TABLE staff_leaves;
ALTER TABLE staff_leaves_new RENAME TO staff_leaves;

ALTER TABLE classrooms ADD COLUMN department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;

PRAGMA foreign_keys = ON;
