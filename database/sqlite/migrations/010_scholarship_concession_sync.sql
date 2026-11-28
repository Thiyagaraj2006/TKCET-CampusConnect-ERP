-- 010_scholarship_concession_sync.sql
-- Links scholarships with Fee Concessions approvals, tracks revocation audit, and allows 'Revoked' concession status.
PRAGMA foreign_keys = OFF;

ALTER TABLE scholarships ADD COLUMN student_fee_id INTEGER REFERENCES student_fees(id) ON DELETE SET NULL;
ALTER TABLE scholarships ADD COLUMN concession_id INTEGER;
ALTER TABLE scholarships ADD COLUMN revoke_reason TEXT;
ALTER TABLE scholarships ADD COLUMN revoked_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE scholarships ADD COLUMN revoked_at TEXT;

CREATE TABLE fee_concessions_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_fee_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  scholarship_id INTEGER,
  concession_type TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Rejected', 'Revoked')),
  requested_by INTEGER NOT NULL,
  approved_by INTEGER,
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (student_fee_id) REFERENCES student_fees(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (scholarship_id) REFERENCES scholarships(id) ON DELETE SET NULL,
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id)
);

INSERT INTO fee_concessions_new (
  id, student_fee_id, student_id, concession_type, amount, reason, status,
  requested_by, approved_by, approved_at, rejection_reason, created_at
)
SELECT
  id, student_fee_id, student_id, concession_type, amount, reason, status,
  requested_by, approved_by, approved_at, rejection_reason, created_at
FROM fee_concessions;

DROP TABLE fee_concessions;
ALTER TABLE fee_concessions_new RENAME TO fee_concessions;

CREATE INDEX IF NOT EXISTS idx_concessions_status ON fee_concessions(status);
CREATE INDEX IF NOT EXISTS idx_concessions_scholarship ON fee_concessions(scholarship_id);

PRAGMA foreign_keys = ON;
