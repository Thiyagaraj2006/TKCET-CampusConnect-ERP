-- 003_dept_fee_config.sql (PostgreSQL/Supabase)
-- Department-category fee configuration table: drives automatic fee assignment on student creation
-- and hostel fee assignment on bed allocation.

CREATE TABLE IF NOT EXISTS dept_fee_configs (
  id BIGSERIAL PRIMARY KEY,
  config_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  fee_type TEXT NOT NULL DEFAULT 'Tuition',
  description TEXT DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO dept_fee_configs (config_key, label, amount, fee_type, description) VALUES
  ('computer', 'Computer / IT Department Tuition', 120000, 'Tuition', 'Auto-applied to CSE, IT,  AIDS and related computer departments'),
  ('core',     'Core / Non-Computer Department Tuition', 70000, 'Tuition', 'Auto-applied to Mechanical, Civil, EEE, ECE, Chemical and other core departments'),
  ('hostel_boys',  'Boys Hostel Annual Fee', 100000, 'Hostel', 'Auto-applied when a male student is allocated a hostel bed'),
  ('hostel_girls', 'Girls / Womens Hostel Annual Fee', 120000, 'Hostel', 'Auto-applied when a female student is allocated a hostel bed'),
  ('misc',     'Miscellaneous Fee', 5000, 'Miscellaneous', 'Applied to every new student on admission (lab, activity, infrastructure)')
ON CONFLICT (config_key) DO NOTHING;
