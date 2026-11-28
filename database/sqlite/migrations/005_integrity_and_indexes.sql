-- Migration 005: Referential Integrity, Domain Check Triggers, Partial Unique Indexes & Query Indexes

-- 1. Clean up any orphaned HOD links
UPDATE departments
SET hod_staff_id = NULL
WHERE hod_staff_id IS NOT NULL
  AND hod_staff_id NOT IN (SELECT id FROM staff);

-- 2. Missing high-frequency query & conflict-check indexes
CREATE INDEX IF NOT EXISTS idx_attendance_section_date_period
  ON attendance(section_id, attendance_date, period_number);

CREATE INDEX IF NOT EXISTS idx_attendance_subject
  ON attendance(subject_id);

CREATE INDEX IF NOT EXISTS idx_timetable_staff_day_period
  ON timetables(staff_id, day_of_week, period_number);

CREATE INDEX IF NOT EXISTS idx_timetable_room_day_period
  ON timetables(classroom_id, day_of_week, period_number);

CREATE INDEX IF NOT EXISTS idx_payments_date
  ON payments(payment_date);

CREATE INDEX IF NOT EXISTS idx_book_tx_borrower_status
  ON book_transactions(borrower_user_id, status);

CREATE INDEX IF NOT EXISTS idx_submissions_student
  ON submissions(student_id);

-- 3. Partial unique & uniqueness invariants
CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_active_student
  ON hostel_allocations(student_id)
  WHERE status = 'Active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_transport_active_user
  ON transport_assignments(user_id)
  WHERE status = 'Active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_null_subject_unique
  ON attendance(student_id, attendance_date, period_number)
  WHERE subject_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_timetable_section_slot_unique
  ON timetables(section_id, day_of_week, period_number);

-- 4. Integrity triggers for domain bounds & HOD foreign-key semantics
CREATE TRIGGER IF NOT EXISTS trg_rooms_capacity_insert
BEFORE INSERT ON rooms
FOR EACH ROW
WHEN NEW.capacity <= 0 OR NEW.occupied_beds < 0 OR NEW.occupied_beds > NEW.capacity
BEGIN
  SELECT RAISE(ABORT, 'Invalid room capacity or occupied_beds count');
END;

CREATE TRIGGER IF NOT EXISTS trg_rooms_capacity_update
BEFORE UPDATE ON rooms
FOR EACH ROW
WHEN NEW.capacity <= 0 OR NEW.occupied_beds < 0 OR NEW.occupied_beds > NEW.capacity
BEGIN
  SELECT RAISE(ABORT, 'Invalid room capacity or occupied_beds count');
END;

CREATE TRIGGER IF NOT EXISTS trg_books_copies_insert
BEFORE INSERT ON books
FOR EACH ROW
WHEN NEW.quantity < 0 OR NEW.available_copies < 0 OR NEW.available_copies > NEW.quantity
BEGIN
  SELECT RAISE(ABORT, 'Invalid book quantity or available_copies count');
END;

CREATE TRIGGER IF NOT EXISTS trg_books_copies_update
BEFORE UPDATE ON books
FOR EACH ROW
WHEN NEW.quantity < 0 OR NEW.available_copies < 0 OR NEW.available_copies > NEW.quantity
BEGIN
  SELECT RAISE(ABORT, 'Invalid book quantity or available_copies count');
END;

CREATE TRIGGER IF NOT EXISTS trg_student_fees_bounds_insert
BEFORE INSERT ON student_fees
FOR EACH ROW
WHEN NEW.total_amount < 0 OR NEW.discount_amount < 0 OR NEW.paid_amount < 0
BEGIN
  SELECT RAISE(ABORT, 'Fee amounts cannot be negative');
END;

CREATE TRIGGER IF NOT EXISTS trg_student_fees_bounds_update
BEFORE UPDATE ON student_fees
FOR EACH ROW
WHEN NEW.total_amount < 0 OR NEW.discount_amount < 0 OR NEW.paid_amount < 0
BEGIN
  SELECT RAISE(ABORT, 'Fee amounts cannot be negative');
END;

CREATE TRIGGER IF NOT EXISTS trg_marks_bounds_insert
BEFORE INSERT ON marks
FOR EACH ROW
WHEN NEW.total_marks < 0 OR NEW.max_marks <= 0 OR NEW.total_marks > NEW.max_marks
BEGIN
  SELECT RAISE(ABORT, 'Marks cannot be negative or exceed max_marks');
END;

CREATE TRIGGER IF NOT EXISTS trg_marks_bounds_update
BEFORE UPDATE ON marks
FOR EACH ROW
WHEN NEW.total_marks < 0 OR NEW.max_marks <= 0 OR NEW.total_marks > NEW.max_marks
BEGIN
  SELECT RAISE(ABORT, 'Marks cannot be negative or exceed max_marks');
END;

CREATE TRIGGER IF NOT EXISTS trg_departments_hod_insert
BEFORE INSERT ON departments
FOR EACH ROW
WHEN NEW.hod_staff_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM staff WHERE id = NEW.hod_staff_id)
BEGIN
  SELECT RAISE(ABORT, 'Referenced HOD staff record does not exist');
END;

CREATE TRIGGER IF NOT EXISTS trg_departments_hod_update
BEFORE UPDATE ON departments
FOR EACH ROW
WHEN NEW.hod_staff_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM staff WHERE id = NEW.hod_staff_id)
BEGIN
  SELECT RAISE(ABORT, 'Referenced HOD staff record does not exist');
END;

CREATE TRIGGER IF NOT EXISTS trg_staff_delete_clear_hod
AFTER DELETE ON staff
FOR EACH ROW
BEGIN
  UPDATE departments SET hod_staff_id = NULL WHERE hod_staff_id = OLD.id;
END;
