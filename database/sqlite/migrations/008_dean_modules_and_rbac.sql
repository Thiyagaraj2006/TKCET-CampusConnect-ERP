-- Scoped Dean Modules, File Ownership Registry, & DB-Backed Granular RBAC
PRAGMA foreign_keys = ON;

-- 1. Uploaded File Ownership Registry (per-user download authorization)
CREATE TABLE IF NOT EXISTS file_uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folder TEXT NOT NULL,
  filename TEXT NOT NULL,
  stored_path TEXT NOT NULL UNIQUE,
  original_name TEXT,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_driver TEXT NOT NULL DEFAULT 'local',
  uploaded_by INTEGER NOT NULL,
  student_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL
);

-- 2. Dean – Research & Innovation Module
CREATE TABLE IF NOT EXISTS research_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  project_type TEXT NOT NULL CHECK (project_type IN ('Sponsored Grant', 'Journal Publication', 'Patent', 'Consultancy')),
  department_id INTEGER,
  principal_investigator_staff_id INTEGER,
  funding_agency TEXT,
  grant_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'Under Review', 'Sanctioned', 'Published', 'Rejected')),
  dean_remarks TEXT,
  reviewed_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (principal_investigator_staff_id) REFERENCES staff(id) ON DELETE SET NULL,
  FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 3. Dean – Student Affairs Module (Grievances & Disciplinary Welfare)
CREATE TABLE IF NOT EXISTS student_grievances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_number TEXT NOT NULL UNIQUE,
  student_id INTEGER NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Academic', 'Hostel & Mess', 'Anti-Ragging', 'Disciplinary', 'Scholarship & Welfare', 'Campus Facilities')),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'Normal' CHECK (severity IN ('Low', 'Normal', 'High', 'Critical')),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Review', 'Resolved', 'Escalated', 'Dismissed')),
  resolution_notes TEXT,
  handled_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
  FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 4. DB-Backed Designation Permission Profiles (replaces static regex RBAC)
CREATE TABLE IF NOT EXISTS designation_permissions (
  designation_key TEXT NOT NULL,
  permission_id INTEGER NOT NULL,
  PRIMARY KEY (designation_key, permission_id),
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_file_uploads_path ON file_uploads(stored_path);
CREATE INDEX IF NOT EXISTS idx_research_dept_status ON research_projects(department_id, status);
CREATE INDEX IF NOT EXISTS idx_grievances_student_status ON student_grievances(student_id, status);
