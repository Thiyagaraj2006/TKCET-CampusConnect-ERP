-- 002_scholarship_concession_sync.sql
-- Links scholarships with Fee Concessions approvals, tracks revocation audit, and allows 'Revoked' status on concessions.

ALTER TABLE scholarships ADD COLUMN IF NOT EXISTS student_fee_id BIGINT REFERENCES student_fees(id) ON DELETE SET NULL;
ALTER TABLE scholarships ADD COLUMN IF NOT EXISTS concession_id BIGINT;
ALTER TABLE scholarships ADD COLUMN IF NOT EXISTS revoke_reason TEXT;
ALTER TABLE scholarships ADD COLUMN IF NOT EXISTS revoked_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE scholarships ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

ALTER TABLE fee_concessions ADD COLUMN IF NOT EXISTS scholarship_id BIGINT REFERENCES scholarships(id) ON DELETE SET NULL;

ALTER TABLE fee_concessions DROP CONSTRAINT IF EXISTS fee_concessions_status_check;
ALTER TABLE fee_concessions ADD CONSTRAINT fee_concessions_status_check
  CHECK (status IN ('Pending Approval', 'Approved', 'Rejected', 'Revoked'));

CREATE INDEX IF NOT EXISTS idx_concessions_scholarship ON fee_concessions(scholarship_id);
