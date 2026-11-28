-- CampusConnect Digital ERP - Complete PostgreSQL / Supabase Production Schema (Full SQLite 001-009 Parity)
-- Executed automatically by `npm run migrate` (or server boot) when DB_CLIENT=postgres / DATABASE_URL is configured.

CREATE TABLE IF NOT EXISTS migrations (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id BIGINT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS designation_permissions (
  designation_key TEXT NOT NULL,
  permission_id BIGINT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (designation_key, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role_id BIGINT NOT NULL REFERENCES roles(id),
  staff_designation TEXT,
  avatar_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 1,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti TEXT PRIMARY KEY,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS college_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  college_name TEXT NOT NULL DEFAULT 'CampusConnect Institute of Technology',
  short_name TEXT NOT NULL DEFAULT 'CCIT',
  tagline TEXT DEFAULT 'Empowering Digital Campus Administration',
  address TEXT DEFAULT '100 Academic Avenue, Knowledge City - 600001',
  phone TEXT DEFAULT '+91-44-22334455',
  email TEXT DEFAULT 'registrar@campusconnect.edu',
  website TEXT DEFAULT 'https://campusconnect.edu',
  logo_url TEXT DEFAULT '',
  attendance_min_percentage DOUBLE PRECISION NOT NULL DEFAULT 75.0,
  late_fee_per_day DOUBLE PRECISION NOT NULL DEFAULT 50.0,
  library_fine_per_day DOUBLE PRECISION NOT NULL DEFAULT 5.0,
  library_max_days INTEGER NOT NULL DEFAULT 14,
  grading_rules_json TEXT NOT NULL DEFAULT '[{"grade":"O","min":90,"points":10},{"grade":"A+","min":80,"points":9},{"grade":"A","min":70,"points":8},{"grade":"B+","min":60,"points":7},{"grade":"B","min":50,"points":6},{"grade":"C","min":40,"points":5},{"grade":"F","min":0,"points":0}]',
  tax_percentage DOUBLE PRECISION NOT NULL DEFAULT 10.0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  hod_staff_id BIGINT,
  building TEXT,
  email TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS courses (
  id BIGSERIAL PRIMARY KEY,
  department_id BIGINT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  degree_type TEXT NOT NULL DEFAULT 'UG',
  duration_years INTEGER NOT NULL DEFAULT 4,
  total_semesters INTEGER NOT NULL DEFAULT 8,
  intake_capacity INTEGER NOT NULL DEFAULT 60,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS academic_years (
  id BIGSERIAL PRIMARY KEY,
  label TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_current INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS semesters (
  id BIGSERIAL PRIMARY KEY,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  name TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  is_current INTEGER NOT NULL DEFAULT 0,
  UNIQUE(academic_year_id, number)
);

CREATE TABLE IF NOT EXISTS sections (
  id BIGSERIAL PRIMARY KEY,
  course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  semester_number INTEGER NOT NULL,
  name TEXT NOT NULL,
  room_number TEXT,
  capacity INTEGER NOT NULL DEFAULT 60,
  UNIQUE(course_id, semester_number, name)
);

CREATE TABLE IF NOT EXISTS classrooms (
  id BIGSERIAL PRIMARY KEY,
  room_number TEXT NOT NULL UNIQUE,
  building TEXT NOT NULL,
  room_type TEXT NOT NULL DEFAULT 'Lecture Hall',
  capacity INTEGER NOT NULL DEFAULT 60,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS staff (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  employee_id TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  photo_url TEXT,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  address TEXT,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  staff_category TEXT NOT NULL CHECK (staff_category IN ('Faculty', 'Non-Teaching')),
  designation TEXT NOT NULL,
  qualification TEXT,
  experience_years DOUBLE PRECISION NOT NULL DEFAULT 0,
  joining_date TEXT NOT NULL,
  employment_type TEXT NOT NULL DEFAULT 'Full-Time',
  basic_salary DOUBLE PRECISION NOT NULL DEFAULT 0,
  allowances DOUBLE PRECISION NOT NULL DEFAULT 0,
  deductions DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On Leave', 'Resigned', 'Retired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subjects (
  id BIGSERIAL PRIMARY KEY,
  department_id BIGINT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  semester_number INTEGER NOT NULL,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  credits INTEGER NOT NULL DEFAULT 3,
  subject_type TEXT NOT NULL DEFAULT 'Theory' CHECK (subject_type IN ('Theory', 'Lab', 'Elective', 'Project')),
  max_internal INTEGER NOT NULL DEFAULT 40,
  max_external INTEGER NOT NULL DEFAULT 60,
  syllabus_summary TEXT
);

CREATE TABLE IF NOT EXISTS subject_allocations (
  id BIGSERIAL PRIMARY KEY,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  staff_id BIGINT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  section_id BIGINT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  UNIQUE(subject_id, section_id, academic_year_id)
);

CREATE TABLE IF NOT EXISTS students (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  student_id TEXT NOT NULL UNIQUE,
  register_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  photo_url TEXT,
  dob TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
  phone TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  department_id BIGINT NOT NULL REFERENCES departments(id),
  course_id BIGINT NOT NULL REFERENCES courses(id),
  semester_number INTEGER NOT NULL DEFAULT 1,
  section_id BIGINT REFERENCES sections(id) ON DELETE SET NULL,
  admission_date TEXT NOT NULL,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Graduated', 'Discontinued', 'Suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_guardians (
  id BIGSERIAL PRIMARY KEY,
  parent_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL DEFAULT 'Parent',
  is_primary INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(parent_user_id, student_id)
);

CREATE TABLE IF NOT EXISTS student_academic_history (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id),
  semester_number INTEGER NOT NULL,
  gpa DOUBLE PRECISION,
  cgpa DOUBLE PRECISION,
  credits_earned INTEGER DEFAULT 0,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admissions (
  id BIGSERIAL PRIMARY KEY,
  application_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  dob TEXT NOT NULL,
  gender TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  previous_qualification TEXT NOT NULL,
  previous_institution TEXT NOT NULL,
  marks_percentage DOUBLE PRECISION NOT NULL,
  department_id BIGINT NOT NULL REFERENCES departments(id),
  course_id BIGINT NOT NULL REFERENCES courses(id),
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id),
  documents_json TEXT DEFAULT '[]',
  certificates_verified INTEGER NOT NULL DEFAULT 0,
  eligibility_verified INTEGER NOT NULL DEFAULT 0,
  admission_fee_amount DOUBLE PRECISION NOT NULL DEFAULT 5000,
  fee_paid INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Applied' CHECK (status IN ('Applied', 'Under Review', 'Approved', 'Rejected', 'Fee Paid', 'Admitted')),
  review_notes TEXT,
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  converted_student_id BIGINT REFERENCES students(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attendance (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id BIGINT REFERENCES subjects(id) ON DELETE SET NULL,
  section_id BIGINT REFERENCES sections(id) ON DELETE SET NULL,
  attendance_date TEXT NOT NULL,
  period_number INTEGER DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('Present', 'Absent', 'Late', 'Leave')),
  marked_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(student_id, subject_id, attendance_date, period_number)
);

CREATE TABLE IF NOT EXISTS staff_attendance (
  id BIGSERIAL PRIMARY KEY,
  staff_id BIGINT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  attendance_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Present', 'Absent', 'Late', 'Leave')),
  check_in TEXT,
  check_out TEXT,
  remarks TEXT,
  UNIQUE(staff_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS staff_leaves (
  id BIGSERIAL PRIMARY KEY,
  staff_id BIGINT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  leave_type TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days_count INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending HOD' CHECK (status IN ('Pending', 'Pending HOD', 'Pending Principal', 'Approved', 'Rejected')),
  hod_approved_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  hod_approved_at TIMESTAMPTZ,
  approved_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fee_structures (
  id BIGSERIAL PRIMARY KEY,
  course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  semester_number INTEGER NOT NULL,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  fee_type TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  due_date TEXT,
  description TEXT
);

CREATE TABLE IF NOT EXISTS scholarships (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'Fixed' CHECK (discount_type IN ('Fixed', 'Percentage')),
  amount_or_percent DOUBLE PRECISION NOT NULL,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id),
  status TEXT NOT NULL DEFAULT 'Active'
);

CREATE TABLE IF NOT EXISTS student_fees (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fee_structure_id BIGINT REFERENCES fee_structures(id) ON DELETE SET NULL,
  fee_type TEXT NOT NULL,
  title TEXT NOT NULL,
  total_amount DOUBLE PRECISION NOT NULL CHECK (total_amount >= 0),
  discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date TEXT NOT NULL,
  installment_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Partial', 'Paid', 'Overdue')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  student_fee_id BIGINT NOT NULL REFERENCES student_fees(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount DOUBLE PRECISION NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Online',
  transaction_ref TEXT,
  payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  collected_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  remarks TEXT
);

CREATE TABLE IF NOT EXISTS fee_concessions (
  id BIGSERIAL PRIMARY KEY,
  student_fee_id BIGINT NOT NULL REFERENCES student_fees(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  scholarship_id BIGINT REFERENCES scholarships(id) ON DELETE SET NULL,
  concession_type TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Rejected', 'Revoked')),
  requested_by BIGINT NOT NULL REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fee_refunds (
  id BIGSERIAL PRIMARY KEY,
  payment_id BIGINT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  refund_ref TEXT,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Processed', 'Rejected')),
  requested_by BIGINT NOT NULL REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),
  processed_by BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exams (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('Internal', 'Semester', 'Practical')),
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id),
  semester_number INTEGER NOT NULL,
  course_id BIGINT NOT NULL REFERENCES courses(id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exam_schedules (
  id BIGSERIAL PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  exam_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  hall_name TEXT NOT NULL,
  max_marks DOUBLE PRECISION NOT NULL DEFAULT 100,
  session TEXT DEFAULT 'FN'
);

CREATE TABLE IF NOT EXISTS exam_registrations (
  id BIGSERIAL PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  hall_ticket_number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'Registered',
  UNIQUE(exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS marks (
  id BIGSERIAL PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  internal_marks DOUBLE PRECISION NOT NULL DEFAULT 0,
  external_marks DOUBLE PRECISION NOT NULL DEFAULT 0,
  practical_marks DOUBLE PRECISION NOT NULL DEFAULT 0,
  assignment_marks DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_marks DOUBLE PRECISION NOT NULL DEFAULT 0,
  max_marks DOUBLE PRECISION NOT NULL DEFAULT 100 CHECK (max_marks > 0),
  grade TEXT,
  grade_points DOUBLE PRECISION DEFAULT 0,
  pass_status TEXT NOT NULL DEFAULT 'Pass',
  entered_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (total_marks >= 0 AND total_marks <= max_marks),
  UNIQUE(exam_id, student_id, subject_id)
);

CREATE TABLE IF NOT EXISTS results (
  id BIGSERIAL PRIMARY KEY,
  exam_id BIGINT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  total_obtained DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_max DOUBLE PRECISION NOT NULL DEFAULT 0,
  percentage DOUBLE PRECISION NOT NULL DEFAULT 0,
  gpa DOUBLE PRECISION NOT NULL DEFAULT 0,
  cgpa DOUBLE PRECISION NOT NULL DEFAULT 0,
  result_status TEXT NOT NULL DEFAULT 'Pass',
  published_at TIMESTAMPTZ,
  UNIQUE(exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS books (
  id BIGSERIAL PRIMARY KEY,
  book_code TEXT NOT NULL UNIQUE,
  isbn TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  publisher TEXT,
  category TEXT NOT NULL,
  edition TEXT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  available_copies INTEGER NOT NULL DEFAULT 1 CHECK (available_copies >= 0 AND available_copies <= quantity),
  shelf_location TEXT,
  status TEXT NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'Issued', 'Reserved', 'Lost')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS book_transactions (
  id BIGSERIAL PRIMARY KEY,
  book_id BIGINT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  borrower_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  borrower_type TEXT NOT NULL CHECK (borrower_type IN ('Student', 'Faculty', 'Staff')),
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  return_date TEXT,
  renewal_count INTEGER NOT NULL DEFAULT 0,
  fine_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued', 'Returned', 'Reserved', 'Lost', 'Overdue')),
  issued_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS hostels (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  hostel_type TEXT NOT NULL CHECK (hostel_type IN ('Boys', 'Girls')),
  building_code TEXT NOT NULL,
  warden_staff_id BIGINT REFERENCES staff(id) ON DELETE SET NULL,
  total_floors INTEGER NOT NULL DEFAULT 3,
  monthly_fee DOUBLE PRECISION NOT NULL DEFAULT 4500
);

CREATE TABLE IF NOT EXISTS rooms (
  id BIGSERIAL PRIMARY KEY,
  hostel_id BIGINT NOT NULL REFERENCES hostels(id) ON DELETE CASCADE,
  room_number TEXT NOT NULL,
  floor INTEGER NOT NULL DEFAULT 1,
  capacity INTEGER NOT NULL DEFAULT 2 CHECK (capacity > 0),
  occupied_beds INTEGER NOT NULL DEFAULT 0 CHECK (occupied_beds >= 0 AND occupied_beds <= capacity),
  room_type TEXT NOT NULL DEFAULT 'Double',
  status TEXT NOT NULL DEFAULT 'Available',
  UNIQUE(hostel_id, room_number)
);

CREATE TABLE IF NOT EXISTS hostel_allocations (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  hostel_id BIGINT NOT NULL REFERENCES hostels(id) ON DELETE CASCADE,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  bed_number TEXT NOT NULL,
  allotted_date TEXT NOT NULL,
  vacated_date TEXT,
  fee_status TEXT NOT NULL DEFAULT 'Paid',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Applied', 'Active', 'Vacated'))
);

CREATE TABLE IF NOT EXISTS hostel_complaints (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  hostel_id BIGINT NOT NULL REFERENCES hostels(id) ON DELETE CASCADE,
  room_id BIGINT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hostel_logs (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  hostel_id BIGINT NOT NULL REFERENCES hostels(id) ON DELETE CASCADE,
  log_type TEXT NOT NULL CHECK (log_type IN ('In', 'Out', 'Attendance')),
  log_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  remarks TEXT
);

CREATE TABLE IF NOT EXISTS buses (
  id BIGSERIAL PRIMARY KEY,
  bus_number TEXT NOT NULL UNIQUE,
  vehicle_number TEXT NOT NULL UNIQUE,
  vehicle_type TEXT NOT NULL DEFAULT 'AC Coach',
  capacity INTEGER NOT NULL DEFAULT 50,
  driver_name TEXT NOT NULL,
  driver_phone TEXT NOT NULL,
  driver_license TEXT,
  insurance_expiry TEXT,
  last_maintenance_date TEXT,
  maintenance_notes TEXT,
  status TEXT NOT NULL DEFAULT 'Active'
);

CREATE TABLE IF NOT EXISTS routes (
  id BIGSERIAL PRIMARY KEY,
  route_number TEXT NOT NULL UNIQUE,
  route_name TEXT NOT NULL,
  bus_id BIGINT REFERENCES buses(id) ON DELETE SET NULL,
  start_point TEXT NOT NULL,
  end_point TEXT NOT NULL,
  departure_time TEXT NOT NULL,
  monthly_fee DOUBLE PRECISION NOT NULL DEFAULT 1800
);

CREATE TABLE IF NOT EXISTS bus_stops (
  id BIGSERIAL PRIMARY KEY,
  route_id BIGINT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  stop_name TEXT NOT NULL,
  stop_order INTEGER NOT NULL,
  pickup_time TEXT NOT NULL,
  drop_time TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transport_assignments (
  id BIGSERIAL PRIMARY KEY,
  route_id BIGINT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  stop_id BIGINT REFERENCES bus_stops(id) ON DELETE SET NULL,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignee_type TEXT NOT NULL CHECK (assignee_type IN ('Student', 'Staff')),
  fee_status TEXT NOT NULL DEFAULT 'Paid',
  assigned_date TEXT NOT NULL DEFAULT TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'),
  status TEXT NOT NULL DEFAULT 'Active'
);

CREATE TABLE IF NOT EXISTS sports (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  coach_name TEXT,
  venue TEXT
);

CREATE TABLE IF NOT EXISTS teams (
  id BIGSERIAL PRIMARY KEY,
  sport_id BIGINT NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  captain_student_id BIGINT REFERENCES students(id) ON DELETE SET NULL,
  academic_year_id BIGINT
);

CREATE TABLE IF NOT EXISTS team_players (
  id BIGSERIAL PRIMARY KEY,
  team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  position TEXT,
  jersey_number INTEGER,
  attendance_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Approved',
  UNIQUE(team_id, student_id)
);

CREATE TABLE IF NOT EXISTS tournaments (
  id BIGSERIAL PRIMARY KEY,
  sport_id BIGINT NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  match_date TEXT NOT NULL,
  venue TEXT NOT NULL,
  opponent TEXT,
  result TEXT,
  achievement TEXT
);

CREATE TABLE IF NOT EXISTS sports_equipment (
  id BIGSERIAL PRIMARY KEY,
  sport_id BIGINT NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  available_quantity INTEGER NOT NULL DEFAULT 1,
  condition_status TEXT NOT NULL DEFAULT 'Good'
);

CREATE TABLE IF NOT EXISTS equipment_issues (
  id BIGSERIAL PRIMARY KEY,
  equipment_id BIGINT NOT NULL REFERENCES sports_equipment(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  issue_date TEXT NOT NULL DEFAULT TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'),
  return_date TEXT,
  status TEXT NOT NULL DEFAULT 'Issued'
);

CREATE TABLE IF NOT EXISTS companies (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  industry TEXT NOT NULL,
  website TEXT,
  hr_name TEXT NOT NULL,
  hr_email TEXT NOT NULL,
  hr_phone TEXT,
  location TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jobs (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  package_lpa DOUBLE PRECISION NOT NULL,
  min_cgpa DOUBLE PRECISION NOT NULL DEFAULT 6.0,
  eligible_departments TEXT DEFAULT 'All',
  required_skills TEXT,
  drive_date TEXT NOT NULL,
  deadline TEXT NOT NULL,
  location TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Closed', 'Completed'))
);

CREATE TABLE IF NOT EXISTS placement_applications (
  id BIGSERIAL PRIMARY KEY,
  job_id BIGINT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  resume_url TEXT,
  aptitude_score DOUBLE PRECISION,
  interview_round TEXT DEFAULT 'Applied',
  status TEXT NOT NULL DEFAULT 'Applied' CHECK (status IN ('Applied', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Offer Accepted')),
  offer_package_lpa DOUBLE PRECISION,
  offer_letter_ref TEXT,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(job_id, student_id)
);

CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  event_date TEXT NOT NULL,
  start_time TEXT,
  venue TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'All',
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  max_participants INTEGER,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS event_registrations (
  id BIGSERIAL PRIMARY KEY,
  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(event_id, user_id)
);

CREATE TABLE IF NOT EXISTS announcements (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  publish_date TEXT NOT NULL DEFAULT TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'),
  audience TEXT NOT NULL DEFAULT 'All',
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  attachment_url TEXT,
  published_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payroll (
  id BIGSERIAL PRIMARY KEY,
  staff_id BIGINT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  pay_month TEXT NOT NULL,
  basic_salary DOUBLE PRECISION NOT NULL,
  allowances DOUBLE PRECISION NOT NULL DEFAULT 0,
  bonuses DOUBLE PRECISION NOT NULL DEFAULT 0,
  deductions DOUBLE PRECISION NOT NULL DEFAULT 0,
  tax_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  leave_deduction DOUBLE PRECISION NOT NULL DEFAULT 0,
  gross_salary DOUBLE PRECISION NOT NULL,
  net_salary DOUBLE PRECISION NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK (payment_status IN ('Pending', 'Paid')),
  approval_status TEXT NOT NULL DEFAULT 'Pending Finance',
  approved_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  paid_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  rejection_reason TEXT,
  paid_date TEXT,
  payslip_number TEXT NOT NULL UNIQUE,
  processed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(staff_id, pay_month)
);

CREATE TABLE IF NOT EXISTS certificates (
  id BIGSERIAL PRIMARY KEY,
  serial_number TEXT NOT NULL UNIQUE,
  verification_code TEXT NOT NULL UNIQUE,
  certificate_type TEXT NOT NULL,
  holder_type TEXT NOT NULL CHECK (holder_type IN ('Student', 'Staff')),
  student_id BIGINT REFERENCES students(id) ON DELETE CASCADE,
  staff_id BIGINT REFERENCES staff(id) ON DELETE CASCADE,
  purpose TEXT,
  issue_date TEXT NOT NULL DEFAULT TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD'),
  issued_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  exam_id BIGINT REFERENCES exams(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Issued' CHECK (status IN ('Requested', 'Issued', 'Revoked'))
);

CREATE TABLE IF NOT EXISTS timetables (
  id BIGSERIAL PRIMARY KEY,
  department_id BIGINT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  semester_number INTEGER NOT NULL,
  section_id BIGINT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  day_of_week TEXT NOT NULL CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')),
  period_number INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  is_break INTEGER NOT NULL DEFAULT 0,
  subject_id BIGINT REFERENCES subjects(id) ON DELETE SET NULL,
  staff_id BIGINT REFERENCES staff(id) ON DELETE SET NULL,
  classroom_id BIGINT REFERENCES classrooms(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS assignments (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  section_id BIGINT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  faculty_staff_id BIGINT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  attachment_url TEXT,
  deadline TEXT NOT NULL,
  max_marks DOUBLE PRECISION NOT NULL DEFAULT 20,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS submissions (
  id BIGSERIAL PRIMARY KEY,
  assignment_id BIGINT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  submission_text TEXT,
  file_url TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_late INTEGER NOT NULL DEFAULT 0,
  marks_obtained DOUBLE PRECISION,
  feedback TEXT,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'Evaluated', 'Resubmit Requested')),
  UNIQUE(assignment_id, student_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  role_target TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  is_read INTEGER NOT NULL DEFAULT 0,
  link TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendors (
  id BIGSERIAL PRIMARY KEY,
  vendor_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Equipment & Lab',
  gstin TEXT,
  contact_person TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Blacklisted', 'Inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS department_budgets (
  id BIGSERIAL PRIMARY KEY,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  fiscal_year TEXT NOT NULL DEFAULT '2026-2027',
  category TEXT NOT NULL DEFAULT 'Capex & Lab',
  allocated_amount DOUBLE PRECISION NOT NULL CHECK (allocated_amount >= 0),
  spent_amount DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (spent_amount >= 0),
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Approved', 'Rejected')),
  proposed_by BIGINT NOT NULL REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_requests (
  id BIGSERIAL PRIMARY KEY,
  pr_number TEXT NOT NULL UNIQUE,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  item_details TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  estimated_amount DOUBLE PRECISION NOT NULL CHECK (estimated_amount > 0),
  justification TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Finance' CHECK (status IN ('Pending Finance', 'Pending Treasurer', 'Approved', 'Rejected', 'Ordered')),
  requested_by BIGINT NOT NULL REFERENCES users(id),
  finance_approved_by BIGINT REFERENCES users(id),
  finance_approved_at TIMESTAMPTZ,
  final_approved_by BIGINT REFERENCES users(id),
  final_approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id BIGSERIAL PRIMARY KEY,
  po_number TEXT NOT NULL UNIQUE,
  pr_id BIGINT NOT NULL REFERENCES purchase_requests(id) ON DELETE RESTRICT,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  quotation_ref TEXT,
  quoted_amount DOUBLE PRECISION NOT NULL CHECK (quoted_amount > 0),
  expected_delivery_date TEXT,
  status TEXT NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued', 'Goods Received', 'Cancelled')),
  issued_by BIGINT NOT NULL REFERENCES users(id),
  received_by BIGINT REFERENCES users(id),
  received_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_invoices (
  id BIGSERIAL PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  po_id BIGINT NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  invoice_amount DOUBLE PRECISION NOT NULL CHECK (invoice_amount > 0),
  invoice_date TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'Pending Verification' CHECK (payment_status IN ('Pending Verification', 'Verified', 'Authorized', 'Paid', 'Rejected')),
  submitted_by BIGINT NOT NULL REFERENCES users(id),
  verified_by BIGINT REFERENCES users(id),
  authorized_by BIGINT REFERENCES users(id),
  paid_by BIGINT REFERENCES users(id),
  paid_at TIMESTAMPTZ,
  payment_ref TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campus_assets (
  id BIGSERIAL PRIMARY KEY,
  asset_tag TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  location TEXT,
  purchase_date TEXT,
  purchase_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  condition_status TEXT NOT NULL DEFAULT 'Good' CHECK (condition_status IN ('Good', 'Maintenance', 'Damaged', 'Disposed')),
  po_id BIGINT REFERENCES purchase_orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS job_requisitions (
  id BIGSERIAL PRIMARY KEY,
  req_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  staff_category TEXT NOT NULL DEFAULT 'Faculty' CHECK (staff_category IN ('Faculty', 'Non-Teaching')),
  vacancies INTEGER NOT NULL DEFAULT 1 CHECK (vacancies > 0),
  salary_band TEXT,
  justification TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval', 'Open', 'Closed', 'Rejected')),
  requested_by BIGINT NOT NULL REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS job_applicants (
  id BIGSERIAL PRIMARY KEY,
  requisition_id BIGINT NOT NULL REFERENCES job_requisitions(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  qualification TEXT NOT NULL,
  experience_years INTEGER NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'Applied' CHECK (stage IN ('Applied', 'Shortlisted', 'Interview', 'Recommended', 'Appointed', 'Rejected')),
  interview_notes TEXT,
  offered_salary DOUBLE PRECISION,
  approved_by BIGINT REFERENCES users(id),
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS file_uploads (
  id BIGSERIAL PRIMARY KEY,
  folder TEXT NOT NULL,
  filename TEXT NOT NULL,
  stored_path TEXT NOT NULL UNIQUE,
  original_name TEXT,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_driver TEXT NOT NULL DEFAULT 'local',
  uploaded_by BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id BIGINT REFERENCES students(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS research_projects (
  id BIGSERIAL PRIMARY KEY,
  project_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  project_type TEXT NOT NULL CHECK (project_type IN ('Sponsored Grant', 'Journal Publication', 'Patent', 'Consultancy')),
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  principal_investigator_staff_id BIGINT REFERENCES staff(id) ON DELETE SET NULL,
  funding_agency TEXT,
  grant_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'Under Review', 'Sanctioned', 'Published', 'Rejected')),
  dean_remarks TEXT,
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_grievances (
  id BIGSERIAL PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('Academic', 'Hostel & Mess', 'Anti-Ragging', 'Disciplinary', 'Scholarship & Welfare', 'Campus Facilities')),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'Normal' CHECK (severity IN ('Low', 'Normal', 'High', 'Critical')),
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Review', 'Resolved', 'Escalated', 'Dismissed')),
  resolution_notes TEXT,
  handled_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  username TEXT,
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  entity_id TEXT,
  details TEXT,
  ip_address TEXT,
  prev_hash TEXT,
  row_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes & Partial Unique Invariants (parity with SQLite migrations 001-008)
CREATE INDEX IF NOT EXISTS idx_students_dept_course ON students(department_id, course_id, semester_number);
CREATE INDEX IF NOT EXISTS idx_students_status ON students(status);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(attendance_date, student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_section_date_period ON attendance(section_id, attendance_date, period_number);
CREATE INDEX IF NOT EXISTS idx_attendance_subject ON attendance(subject_id);
CREATE INDEX IF NOT EXISTS idx_student_fees_student ON student_fees(student_id, status);
CREATE INDEX IF NOT EXISTS idx_marks_exam_student ON marks(exam_id, student_id);
CREATE INDEX IF NOT EXISTS idx_timetable_section_day ON timetables(section_id, day_of_week);
CREATE INDEX IF NOT EXISTS idx_timetable_staff_day_period ON timetables(staff_id, day_of_week, period_number);
CREATE INDEX IF NOT EXISTS idx_timetable_room_day_period ON timetables(classroom_id, day_of_week, period_number);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_book_tx_borrower_status ON book_transactions(borrower_user_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_student ON submissions(student_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module, created_at);
CREATE INDEX IF NOT EXISTS idx_pr_dept_status ON purchase_requests(department_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON vendor_invoices(payment_status);
CREATE INDEX IF NOT EXISTS idx_concessions_status ON fee_concessions(status);
CREATE INDEX IF NOT EXISTS idx_refunds_status ON fee_refunds(status);
CREATE INDEX IF NOT EXISTS idx_file_uploads_path ON file_uploads(stored_path);
CREATE INDEX IF NOT EXISTS idx_research_dept_status ON research_projects(department_id, status);
CREATE INDEX IF NOT EXISTS idx_grievances_student_status ON student_grievances(student_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_active_student ON hostel_allocations(student_id) WHERE status = 'Active';
CREATE UNIQUE INDEX IF NOT EXISTS idx_transport_active_user ON transport_assignments(user_id) WHERE status = 'Active';
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_null_subject_unique ON attendance(student_id, attendance_date, period_number) WHERE subject_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_timetable_section_slot_unique ON timetables(section_id, day_of_week, period_number);

-- Referential triggers for circular department -> staff HOD reference
CREATE OR REPLACE FUNCTION fn_validate_department_hod() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.hod_staff_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM staff WHERE id = NEW.hod_staff_id) THEN
    RAISE EXCEPTION 'Referenced HOD staff record does not exist';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_departments_hod_check ON departments;
CREATE TRIGGER trg_departments_hod_check
BEFORE INSERT OR UPDATE ON departments
FOR EACH ROW EXECUTE FUNCTION fn_validate_department_hod();

CREATE OR REPLACE FUNCTION fn_clear_department_hod() RETURNS TRIGGER AS $$
BEGIN
  UPDATE departments SET hod_staff_id = NULL WHERE hod_staff_id = OLD.id;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_staff_delete_clear_hod ON staff;
CREATE TRIGGER trg_staff_delete_clear_hod
AFTER DELETE ON staff
FOR EACH ROW EXECUTE FUNCTION fn_clear_department_hod();
