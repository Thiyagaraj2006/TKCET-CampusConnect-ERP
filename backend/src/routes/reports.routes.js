import { createAsyncRouter } from '../utils/asyncRouter.js';
import * as XLSX from 'xlsx';
import { queryAll } from '../db/connection.js';
import { authenticate, authorizeRoles, isCOE, isFinanceOfficer, isHostelOfficer, isHrPlacementOfficer, isLibraryOfficer, isPhysicalDirector, matchesDesignation, resolveDepartmentScope } from '../middleware/auth.js';

const router = createAsyncRouter();

const COE_ALLOWED_REPORTS = ['attendance', 'exams', 'end_sem_subject_wise', 'end_sem_dept_wise'];
const FINANCE_ALLOWED_REPORTS = ['fees', 'dept_fees', 'fee_payments', 'payroll'];
const LIBRARY_ALLOWED_REPORTS = ['library', 'library_catalog', 'library_overdue', 'library_category_summary'];
const HOSTEL_ALLOWED_REPORTS = ['hostel', 'hostel_allocations', 'hostel_complaints', 'hostel_logs', 'hostel_summary'];
const HR_PLACEMENT_ALLOWED_REPORTS = [
  'placements',
  'placement_company_summary',
  'staff_directory',
  'staff_attendance',
  'staff_leaves',
  'payroll',
  'students',
  'attendance',
];

async function buildReportData(type, filters, user) {
  const effectiveFilters = isCOE(user) ? {} : filters;
  const { department_id = '', course_id = '', semester = '', status = '', exam_id = '' } = effectiveFilters;
  const scope = resolveDepartmentScope(user, department_id);
  const effectiveDept = scope.departmentId;
  const isNonHodFaculty = user.role === 'Faculty' && !user.is_hod;

  switch (type) {
    case 'students': {
      const where = ['1=1'];
      const params = [];
      if (effectiveDept) { where.push('s.department_id = ?'); params.push(effectiveDept); }
      if (course_id) { where.push('s.course_id = ?'); params.push(Number(course_id)); }
      if (semester) { where.push('s.semester_number = ?'); params.push(Number(semester)); }
      if (status) { where.push('s.status = ?'); params.push(status); }
      return await queryAll(
        `SELECT s.student_id, s.register_number, s.full_name, d.code AS department, c.name AS course, s.semester_number AS semester, s.status, s.email, s.phone
         FROM students s
         JOIN departments d ON d.id = s.department_id
         JOIN courses c ON c.id = s.course_id
         WHERE ${where.join(' AND ')} ORDER BY s.register_number`,
        params
      );
    }
    case 'attendance': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT s.register_number, s.full_name, d.code AS department,
                COUNT(a.id) AS total_classes,
                SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) AS attended,
                ROUND(100.0 * SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) / MAX(1, COUNT(a.id)), 1) AS percentage
         FROM students s
         JOIN departments d ON d.id = s.department_id
         LEFT JOIN attendance a ON a.student_id = s.id
         ${where}
         GROUP BY s.id, d.code ORDER BY percentage ASC`,
        params
      );
    }
    case 'fees': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT s.register_number, s.full_name, d.code AS department,
                COALESCE(c.name || ' • Sem ' || s.semester_number || ' - Sec ' || sec.name, 'Sem ' || s.semester_number) AS class_section,
                sf.fee_type, sf.total_amount, sf.discount_amount, sf.paid_amount,
                (sf.total_amount - sf.discount_amount - sf.paid_amount) AS pending_balance, sf.due_date, sf.status
         FROM student_fees sf
         JOIN students s ON s.id = sf.student_id
         JOIN departments d ON d.id = s.department_id
         LEFT JOIN courses c ON c.id = s.course_id
         LEFT JOIN sections sec ON sec.id = s.section_id
         ${where}
         ORDER BY sf.status, s.register_number`,
        params
      );
    }
    case 'dept_fees': {
      const where = effectiveDept ? 'WHERE d.id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT d.code AS department_code, d.name AS department_name,
                COUNT(DISTINCT s.id) AS total_students,
                COALESCE(SUM(sf.total_amount), 0) AS total_billed,
                COALESCE(SUM(sf.discount_amount), 0) AS total_discount,
                COALESCE(SUM(sf.paid_amount), 0) AS total_collected,
                COALESCE(SUM(CASE WHEN (sf.total_amount - sf.discount_amount - sf.paid_amount) > 0
                                  THEN (sf.total_amount - sf.discount_amount - sf.paid_amount) ELSE 0 END), 0) AS pending_balance,
                ROUND(100.0 * COALESCE(SUM(sf.paid_amount), 0) / MAX(1, COALESCE(SUM(sf.total_amount - sf.discount_amount), 0)), 1) AS collection_percentage
         FROM departments d
         LEFT JOIN students s ON s.department_id = d.id
         LEFT JOIN student_fees sf ON sf.student_id = s.id
         ${where}
         GROUP BY d.id
         ORDER BY d.code ASC`,
        params
      );
    }
    case 'fee_payments': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT p.receipt_number, date(p.payment_date) AS payment_date,
                s.register_number, s.full_name, d.code AS department,
                sf.fee_type, p.amount, p.payment_method, p.transaction_ref, p.remarks
         FROM payments p
         JOIN student_fees sf ON sf.id = p.student_fee_id
         JOIN students s ON s.id = p.student_id
         JOIN departments d ON d.id = s.department_id
         ${where}
         ORDER BY p.payment_date DESC, p.id DESC`,
        params
      );
    }
    case 'exams': {
      const where = ['1=1'];
      const params = [];
      if (effectiveDept) { where.push('s.department_id = ?'); params.push(effectiveDept); }
      if (exam_id) { where.push('r.exam_id = ?'); params.push(Number(exam_id)); }
      return await queryAll(
        `SELECT e.name AS exam, e.exam_type, s.register_number, s.full_name, d.code AS department, r.total_obtained, r.total_max, r.percentage, r.gpa, r.result_status
         FROM results r
         JOIN exams e ON e.id = r.exam_id
         JOIN students s ON s.id = r.student_id
         JOIN departments d ON d.id = s.department_id
         WHERE ${where.join(' AND ')}
         ORDER BY e.start_date DESC, r.gpa DESC`,
        params
      );
    }
    case 'exam_class_wise': {
      const where = ['1=1'];
      const params = [];
      if (effectiveDept) { where.push('st.department_id = ?'); params.push(effectiveDept); }
      if (exam_id) { where.push('e.id = ?'); params.push(Number(exam_id)); }
      if (isNonHodFaculty) {
        where.push('EXISTS (SELECT 1 FROM subject_allocations sa WHERE sa.section_id = sec.id AND sa.subject_id = m.subject_id AND sa.staff_id = ?)');
        params.push(user.staff_id || 0);
      }
      return await queryAll(
        `SELECT e.name AS exam_name, e.exam_type, d.code AS department,
                c.name || ' • Sem ' || sec.semester_number || ' - Sec ' || sec.name AS class_section,
                COUNT(DISTINCT m.subject_id) AS subjects_evaluated,
                COUNT(DISTINCT m.student_id) AS students_appeared,
                COUNT(m.id) AS total_entries,
                SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS passed_entries,
                SUM(CASE WHEN m.pass_status = 'Fail' THEN 1 ELSE 0 END) AS failed_entries,
                ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / MAX(1, COUNT(m.id)), 1) AS pass_percentage,
                ROUND(AVG(100.0 * m.total_marks / NULLIF(m.max_marks, 0)), 2) AS avg_percentage,
                MAX(m.total_marks) AS highest_marks
         FROM marks m
         JOIN exams e ON e.id = m.exam_id
         JOIN students st ON st.id = m.student_id
         JOIN departments d ON d.id = st.department_id
         JOIN sections sec ON sec.id = st.section_id
         JOIN courses c ON c.id = sec.course_id
         WHERE ${where.join(' AND ')}
         GROUP BY e.id, sec.id, c.name, d.code
         ORDER BY e.start_date DESC, sec.semester_number, sec.name`,
        params
      );
    }
    case 'exam_subject_wise': {
      const where = ['1=1'];
      const params = [];
      if (effectiveDept) { where.push('st.department_id = ?'); params.push(effectiveDept); }
      if (exam_id) { where.push('e.id = ?'); params.push(Number(exam_id)); }
      if (isNonHodFaculty) {
        where.push('EXISTS (SELECT 1 FROM subject_allocations sa WHERE sa.subject_id = sub.id AND sa.section_id = st.section_id AND sa.staff_id = ?)');
        params.push(user.staff_id || 0);
      }
      return await queryAll(
        `SELECT e.name AS exam_name, e.exam_type,
                sub.code AS subject_code, sub.name AS subject_name,
                sd.code AS offering_dept,
                COUNT(m.id) AS students_appeared,
                SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS passed,
                SUM(CASE WHEN m.pass_status = 'Fail' THEN 1 ELSE 0 END) AS failed,
                ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / MAX(1, COUNT(m.id)), 1) AS pass_percentage,
                ROUND(AVG(m.total_marks), 2) AS avg_marks,
                MAX(m.total_marks) AS highest_marks,
                MIN(m.total_marks) AS lowest_marks
         FROM marks m
         JOIN exams e ON e.id = m.exam_id
         JOIN students st ON st.id = m.student_id
         JOIN subjects sub ON sub.id = m.subject_id
         JOIN departments sd ON sd.id = sub.department_id
         WHERE ${where.join(' AND ')}
         GROUP BY e.id, sub.id, sd.code
         ORDER BY e.start_date DESC, sub.semester_number, sub.code`,
        params
      );
    }
    case 'end_sem_subject_wise': {
      const where = ["e.exam_type = 'Semester'"];
      const params = [];
      if (effectiveDept) { where.push('st.department_id = ?'); params.push(effectiveDept); }
      return await queryAll(
        `SELECT e.name AS exam_name, e.semester_number AS sem,
                sub.code AS subject_code, sub.name AS subject_name,
                sd.code AS offering_dept,
                COUNT(m.id) AS students_appeared,
                SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS passed,
                SUM(CASE WHEN m.pass_status = 'Fail' THEN 1 ELSE 0 END) AS failed,
                ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / MAX(1, COUNT(m.id)), 1) AS pass_percentage,
                ROUND(AVG(m.total_marks), 2) AS avg_marks,
                MAX(m.total_marks) AS highest_marks,
                MIN(m.total_marks) AS lowest_marks
         FROM marks m
         JOIN exams e ON e.id = m.exam_id
         JOIN students st ON st.id = m.student_id
         JOIN subjects sub ON sub.id = m.subject_id
         JOIN departments sd ON sd.id = sub.department_id
         WHERE ${where.join(' AND ')}
         GROUP BY e.id, sub.id, sd.code
         ORDER BY e.start_date DESC, sub.semester_number, sub.code`,
        params
      );
    }
    case 'end_sem_dept_wise': {
      const where = ["e.exam_type = 'Semester'"];
      const params = [];
      if (effectiveDept) { where.push('d.id = ?'); params.push(effectiveDept); }
      return await queryAll(
        `SELECT e.name AS exam_name, e.semester_number AS sem,
                d.code AS department_code, d.name AS department_name,
                COUNT(DISTINCT m.student_id) AS students_appeared,
                COUNT(DISTINCT m.subject_id) AS subjects_evaluated,
                COUNT(m.id) AS total_entries,
                SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) AS passed,
                SUM(CASE WHEN m.pass_status = 'Fail' THEN 1 ELSE 0 END) AS failed,
                ROUND(100.0 * SUM(CASE WHEN m.pass_status = 'Pass' THEN 1 ELSE 0 END) / MAX(1, COUNT(m.id)), 1) AS pass_percentage,
                ROUND(AVG(100.0 * m.total_marks / NULLIF(m.max_marks, 0)), 2) AS avg_percentage,
                MAX(m.total_marks) AS highest_marks
         FROM marks m
         JOIN exams e ON e.id = m.exam_id
         JOIN students st ON st.id = m.student_id
         JOIN departments d ON d.id = st.department_id
         WHERE ${where.join(' AND ')}
         GROUP BY e.id, d.id
         ORDER BY e.start_date DESC, d.code ASC`,
        params
      );
    }
    case 'admissions': {
      const where = effectiveDept ? 'WHERE a.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT a.application_number, a.full_name, d.code AS department, c.name AS course, a.marks_percentage, a.certificates_verified, a.fee_paid, a.status, a.created_at
         FROM admissions a
         JOIN departments d ON d.id = a.department_id
         JOIN courses c ON c.id = a.course_id
         ${where}
         ORDER BY a.id DESC`,
        params
      );
    }
    case 'payroll': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT p.payslip_number, p.pay_month, s.employee_id, s.full_name, s.designation, d.code AS department,
                p.gross_salary, p.deductions, p.tax_amount, p.net_salary, p.payment_status
         FROM payroll p
         JOIN staff s ON s.id = p.staff_id
         LEFT JOIN departments d ON d.id = s.department_id
         ${where}
         ORDER BY p.pay_month DESC`,
        params
      );
    }
    case 'placements': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT c.name AS company, j.title AS role, s.register_number, s.full_name, d.code AS department, pa.status, pa.offer_package_lpa, pa.offer_letter_ref
         FROM placement_applications pa
         JOIN jobs j ON j.id = pa.job_id
         JOIN companies c ON c.id = j.company_id
         JOIN students s ON s.id = pa.student_id
         JOIN departments d ON d.id = s.department_id
         ${where}
         ORDER BY pa.id DESC`,
        params
      );
    }
    case 'placement_company_summary': {
      const stuFilter = effectiveDept ? 'AND s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT c.name AS company, c.industry, j.title AS role, j.package_lpa, j.drive_date, j.status,
                COUNT(pa.id) AS total_applicants,
                SUM(CASE WHEN pa.status IN ('Shortlisted', 'Interview') THEN 1 ELSE 0 END) AS shortlisted_or_interview,
                SUM(CASE WHEN pa.status IN ('Selected', 'Offer Accepted') THEN 1 ELSE 0 END) AS selected_offers,
                COALESCE(MAX(pa.offer_package_lpa), 0) AS highest_offer_lpa
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         LEFT JOIN placement_applications pa ON pa.job_id = j.id
         LEFT JOIN students s ON s.id = pa.student_id
         WHERE 1=1 ${stuFilter}
         GROUP BY j.id, c.name, c.industry
         ORDER BY j.drive_date DESC, total_applicants DESC`,
        params
      );
    }
    case 'staff_directory': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT s.employee_id, s.full_name, s.staff_category, s.designation,
                COALESCE(d.code, 'Central Admin') AS department,
                s.qualification, s.experience_years, s.joining_date, s.employment_type, s.status
         FROM staff s
         LEFT JOIN departments d ON d.id = s.department_id
         ${where}
         ORDER BY s.id ASC`,
        params
      );
    }
    case 'staff_attendance': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT s.employee_id, s.full_name, s.designation,
                COALESCE(d.code, 'Central Admin') AS department,
                COUNT(sa.id) AS days_marked,
                SUM(CASE WHEN sa.status IN ('Present', 'Late') THEN 1 ELSE 0 END) AS present_days,
                SUM(CASE WHEN sa.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
                SUM(CASE WHEN sa.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days,
                ROUND(100.0 * SUM(CASE WHEN sa.status IN ('Present', 'Late') THEN 1 ELSE 0 END) / MAX(1, COUNT(sa.id)), 1) AS attendance_percentage
         FROM staff s
         LEFT JOIN departments d ON d.id = s.department_id
         LEFT JOIN staff_attendance sa ON sa.staff_id = s.id
         ${where}
         GROUP BY s.id, d.code
         ORDER BY s.id ASC`,
        params
      );
    }
    case 'staff_leaves': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT s.employee_id, s.full_name, s.designation,
                COALESCE(d.code, 'Central Admin') AS department,
                l.leave_type, l.start_date, l.end_date, l.days_count, l.status, l.reason
         FROM staff_leaves l
         JOIN staff s ON s.id = l.staff_id
         LEFT JOIN departments d ON d.id = s.department_id
         ${where}
         ORDER BY l.created_at DESC, l.id DESC`,
        params
      );
    }
    case 'library': {
      return await queryAll(
        `SELECT b.book_code, b.title, b.author, b.category, u.full_name AS borrower, bt.borrower_type,
                bt.issue_date, bt.due_date, bt.return_date, bt.fine_amount, bt.status
         FROM book_transactions bt
         JOIN books b ON b.id = bt.book_id
         JOIN users u ON u.id = bt.borrower_user_id
         ORDER BY bt.id DESC`
      );
    }
    case 'library_catalog': {
      return await queryAll(
        `SELECT book_code, isbn, title, author, publisher, category, edition,
                quantity AS total_copies, available_copies, (quantity - available_copies) AS issued_copies,
                shelf_location, status
         FROM books
         ORDER BY category ASC, title ASC`
      );
    }
    case 'library_overdue': {
      return await queryAll(
        `SELECT b.book_code, b.title, b.category, u.full_name AS borrower, bt.borrower_type,
                bt.issue_date, bt.due_date,
                MAX(0, CAST(julianday('now') - julianday(bt.due_date) AS INTEGER)) AS days_overdue,
                bt.fine_amount, bt.status
         FROM book_transactions bt
         JOIN books b ON b.id = bt.book_id
         JOIN users u ON u.id = bt.borrower_user_id
         WHERE bt.status = 'Overdue'
            OR (bt.status = 'Issued' AND date(bt.due_date) < date('now'))
            OR bt.fine_amount > 0
         ORDER BY bt.due_date ASC, bt.fine_amount DESC`
      );
    }
    case 'library_category_summary': {
      return await queryAll(
        `SELECT b.category,
                COUNT(DISTINCT b.id) AS distinct_titles,
                COALESCE(SUM(b.quantity), 0) AS total_copies,
                COALESCE(SUM(b.available_copies), 0) AS available_copies,
                COALESCE(SUM(b.quantity - b.available_copies), 0) AS issued_copies,
                (SELECT COUNT(*) FROM book_transactions bt JOIN books b2 ON b2.id = bt.book_id
                 WHERE b2.category = b.category AND bt.status IN ('Issued', 'Overdue')) AS active_checkouts,
                (SELECT COUNT(*) FROM book_transactions bt JOIN books b2 ON b2.id = bt.book_id
                 WHERE b2.category = b.category AND bt.status = 'Overdue') AS overdue_checkouts
         FROM books b
         GROUP BY b.category
         ORDER BY total_copies DESC, b.category ASC`
      );
    }
    case 'hostel': {
      return await queryAll(
        `SELECT h.name AS hostel, h.hostel_type, h.building_code, rm.room_number, rm.floor, rm.room_type,
                rm.capacity, rm.occupied_beds, MAX(0, rm.capacity - rm.occupied_beds) AS vacant_beds, rm.status
         FROM rooms rm
         JOIN hostels h ON h.id = rm.hostel_id
         ORDER BY h.id ASC, rm.room_number ASC`
      );
    }
    case 'hostel_allocations': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT s.register_number, s.full_name, d.code AS department, h.name AS hostel, rm.room_number,
                ha.bed_number, ha.allotted_date, ha.vacated_date, ha.fee_status, ha.status
         FROM hostel_allocations ha
         JOIN students s ON s.id = ha.student_id
         JOIN departments d ON d.id = s.department_id
         JOIN hostels h ON h.id = ha.hostel_id
         JOIN rooms rm ON rm.id = ha.room_id
         ${where}
         ORDER BY ha.status ASC, h.id ASC, rm.room_number ASC`,
        params
      );
    }
    case 'hostel_complaints': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT h.name AS hostel, s.register_number, s.full_name AS student, d.code AS department,
                hc.category, hc.description, hc.status, hc.created_at
         FROM hostel_complaints hc
         JOIN students s ON s.id = hc.student_id
         JOIN departments d ON d.id = s.department_id
         JOIN hostels h ON h.id = hc.hostel_id
         ${where}
         ORDER BY hc.created_at DESC, hc.id DESC`,
        params
      );
    }
    case 'hostel_logs': {
      const where = effectiveDept ? 'WHERE s.department_id = ?' : '';
      const params = effectiveDept ? [effectiveDept] : [];
      return await queryAll(
        `SELECT h.name AS hostel, s.register_number, s.full_name AS student, d.code AS department,
                hl.log_type, hl.remarks, hl.log_time
         FROM hostel_logs hl
         JOIN students s ON s.id = hl.student_id
         JOIN departments d ON d.id = s.department_id
         JOIN hostels h ON h.id = hl.hostel_id
         ${where}
         ORDER BY hl.log_time DESC, hl.id DESC`,
        params
      );
    }
    case 'hostel_summary': {
      return await queryAll(
        `SELECT h.name AS hostel, h.hostel_type, h.building_code,
                COALESCE(st.full_name, 'Unassigned') AS warden,
                h.monthly_fee,
                COUNT(rm.id) AS total_rooms,
                COALESCE(SUM(rm.capacity), 0) AS total_capacity,
                COALESCE(SUM(rm.occupied_beds), 0) AS occupied_beds,
                COALESCE(SUM(MAX(0, rm.capacity - rm.occupied_beds)), 0) AS vacant_beds,
                ROUND(100.0 * COALESCE(SUM(rm.occupied_beds), 0) / MAX(1, COALESCE(SUM(rm.capacity), 0)), 1) AS occupancy_percentage,
                (SELECT COUNT(*) FROM hostel_complaints hc WHERE hc.hostel_id = h.id AND hc.status != 'Resolved') AS open_complaints
         FROM hostels h
         LEFT JOIN staff st ON st.id = h.warden_staff_id
         LEFT JOIN rooms rm ON rm.hostel_id = h.id
         GROUP BY h.id, st.full_name
         ORDER BY h.id ASC`
      );
    }
    case 'transport': {
      return await queryAll(
        `SELECT r.route_number, r.route_name, b.bus_number, b.driver_name, u.full_name AS passenger, ta.assignee_type, ta.fee_status
         FROM transport_assignments ta
         JOIN routes r ON r.id = ta.route_id
         LEFT JOIN buses b ON b.id = r.bus_id
         JOIN users u ON u.id = ta.user_id`
      );
    }
    default:
      return [];
  }
}

function buildSummary(type, rows) {
  if (type === 'fees') {
    const totalBilled = rows.reduce((a, r) => a + Number(r.total_amount || 0), 0);
    const totalDiscount = rows.reduce((a, r) => a + Number(r.discount_amount || 0), 0);
    const totalCollected = rows.reduce((a, r) => a + Number(r.paid_amount || 0), 0);
    const totalPending = rows.reduce((a, r) => a + Math.max(0, Number(r.pending_balance || 0)), 0);
    const paidCount = rows.filter((r) => r.status === 'Paid').length;
    return {
      totalBilled,
      totalDiscount,
      totalCollected,
      totalPending,
      paidCount,
      dueCount: rows.length - paidCount,
    };
  }
  if (type === 'dept_fees') {
    const totalBilled = rows.reduce((a, r) => a + Number(r.total_billed || 0), 0);
    const totalDiscount = rows.reduce((a, r) => a + Number(r.total_discount || 0), 0);
    const totalCollected = rows.reduce((a, r) => a + Number(r.total_collected || 0), 0);
    const totalPending = rows.reduce((a, r) => a + Math.max(0, Number(r.pending_balance || 0)), 0);
    return { totalBilled, totalDiscount, totalCollected, totalPending, paidCount: rows.length, dueCount: 0 };
  }
  if (type === 'fee_payments') {
    const totalCollected = rows.reduce((a, r) => a + Number(r.amount || 0), 0);
    return { totalCollected, transactionCount: rows.length };
  }
  if (type === 'payroll') {
    const totalGross = rows.reduce((a, r) => a + Number(r.gross_salary || 0), 0);
    const totalNet = rows.reduce((a, r) => a + Number(r.net_salary || 0), 0);
    const totalTax = rows.reduce((a, r) => a + Number(r.tax_amount || 0), 0);
    const paidCount = rows.filter((r) => r.payment_status === 'Paid').length;
    return { totalGross, totalNet, totalTax, paidCount, pendingCount: rows.length - paidCount };
  }
  if (['exam_class_wise', 'exam_subject_wise', 'end_sem_subject_wise', 'end_sem_dept_wise'].includes(type)) {
    const distinctExams = new Set(rows.map((r) => r.exam_name)).size;
    const avgPassPct = rows.length
      ? Number((rows.reduce((a, r) => a + Number(r.pass_percentage || 0), 0) / rows.length).toFixed(1))
      : 0;
    const highestMarks = rows.length ? Math.max(...rows.map((r) => Number(r.highest_marks || 0))) : 0;
    return { distinctExams, groupCount: rows.length, avgPassPct, highestMarks };
  }
  if (type === 'library' || type === 'library_overdue') {
    const issuedCount = rows.filter((r) => r.status === 'Issued').length;
    const overdueCount = rows.filter((r) => r.status === 'Overdue').length;
    const returnedCount = rows.filter((r) => r.status === 'Returned').length;
    const totalFines = rows.reduce((a, r) => a + Number(r.fine_amount || 0), 0);
    return { totalTransactions: rows.length, issuedCount, overdueCount, returnedCount, totalFines };
  }
  if (type === 'library_catalog' || type === 'library_category_summary') {
    const totalCopies = rows.reduce((a, r) => a + Number(r.total_copies || 0), 0);
    const availableCopies = rows.reduce((a, r) => a + Number(r.available_copies || 0), 0);
    const issuedCopies = rows.reduce((a, r) => a + Number(r.issued_copies || 0), 0);
    const totalTitles = type === 'library_catalog'
      ? rows.length
      : rows.reduce((a, r) => a + Number(r.distinct_titles || 0), 0);
    return { totalTitles, totalCopies, availableCopies, issuedCopies };
  }
  if (type === 'placements') {
    const placedRows = rows.filter((r) => ['Selected', 'Offer Accepted'].includes(r.status));
    const packages = placedRows.map((r) => Number(r.offer_package_lpa || 0)).filter((v) => v > 0);
    const highestLpa = packages.length ? Math.max(...packages) : 0;
    const avgLpa = packages.length ? Number((packages.reduce((a, b) => a + b, 0) / packages.length).toFixed(2)) : 0;
    return { totalRecords: rows.length, placedCount: placedRows.length, highestLpa, avgLpa };
  }
  if (type === 'placement_company_summary') {
    const totalApplicants = rows.reduce((a, r) => a + Number(r.total_applicants || 0), 0);
    const placedCount = rows.reduce((a, r) => a + Number(r.selected_offers || 0), 0);
    const highestLpa = rows.length ? Math.max(...rows.map((r) => Number(r.highest_offer_lpa || r.package_lpa || 0))) : 0;
    const avgLpa = rows.length ? Number((rows.reduce((a, r) => a + Number(r.package_lpa || 0), 0) / rows.length).toFixed(2)) : 0;
    return { totalRecords: rows.length, totalApplicants, placedCount, highestLpa, avgLpa };
  }
  if (type === 'staff_directory') {
    const facultyCount = rows.filter((r) => r.staff_category === 'Faculty').length;
    const activeCount = rows.filter((r) => r.status === 'Active').length;
    return { totalStaff: rows.length, facultyCount, nonTeachingCount: rows.length - facultyCount, activeCount };
  }
  if (type === 'staff_attendance') {
    const totalDaysMarked = rows.reduce((a, r) => a + Number(r.days_marked || 0), 0);
    const totalPresent = rows.reduce((a, r) => a + Number(r.present_days || 0), 0);
    const avgAttendancePct = totalDaysMarked ? Number(((totalPresent / totalDaysMarked) * 100).toFixed(1)) : 0;
    return { staffCount: rows.length, totalDaysMarked, totalPresent, avgAttendancePct };
  }
  if (type === 'staff_leaves') {
    const approvedCount = rows.filter((r) => r.status === 'Approved').length;
    const pendingCount = rows.filter((r) => String(r.status || '').startsWith('Pending')).length;
    const totalLeaveDays = rows.reduce((a, r) => a + Number(r.days_count || 0), 0);
    return { totalRequests: rows.length, approvedCount, pendingCount, totalLeaveDays };
  }
  if (type === 'hostel' || type === 'hostel_summary') {
    const totalRooms = type === 'hostel'
      ? rows.length
      : rows.reduce((a, r) => a + Number(r.total_rooms || 0), 0);
    const totalCapacity = rows.reduce((a, r) => a + Number(r.total_capacity ?? r.capacity ?? 0), 0);
    const occupiedBeds = rows.reduce((a, r) => a + Number(r.occupied_beds || 0), 0);
    return { totalRooms, totalCapacity, occupiedBeds, vacantBeds: Math.max(0, totalCapacity - occupiedBeds) };
  }
  if (type === 'hostel_allocations') {
    const activeCount = rows.filter((r) => r.status === 'Active').length;
    const vacatedCount = rows.filter((r) => r.status === 'Vacated').length;
    const paidCount = rows.filter((r) => r.fee_status === 'Paid').length;
    return { totalRecords: rows.length, activeCount, vacatedCount, paidCount };
  }
  if (type === 'hostel_complaints') {
    const openCount = rows.filter((r) => r.status === 'Open').length;
    const inProgressCount = rows.filter((r) => r.status === 'In Progress').length;
    const resolvedCount = rows.filter((r) => r.status === 'Resolved').length;
    return { totalComplaints: rows.length, openCount, inProgressCount, resolvedCount };
  }
  if (type === 'hostel_logs') {
    const inCount = rows.filter((r) => r.log_type === 'In').length;
    const outCount = rows.filter((r) => r.log_type === 'Out').length;
    const attCount = rows.filter((r) => r.log_type === 'Attendance').length;
    return { totalLogs: rows.length, inCount, outCount, attCount };
  }
  return null;
}

function canAccessReport(user, type) {
  if (!user || isPhysicalDirector(user)) return false;
  if (isCOE(user)) {
    return COE_ALLOWED_REPORTS.includes(type);
  }
  if (isFinanceOfficer(user)) {
    return FINANCE_ALLOWED_REPORTS.includes(type);
  }
  if (isLibraryOfficer(user)) {
    return LIBRARY_ALLOWED_REPORTS.includes(type);
  }
  if (isHrPlacementOfficer(user)) {
    return HR_PLACEMENT_ALLOWED_REPORTS.includes(type);
  }
  if (isHostelOfficer(user)) {
    return HOSTEL_ALLOWED_REPORTS.includes(type);
  }
  if (user.dean_scope === 'research') {
    return ['students', 'placements'].includes(type);
  }
  if (user.dean_scope === 'student_affairs') {
    return ['students', 'attendance', 'hostel', 'hostel_summary'].includes(type);
  }
  if (user.dean_scope === 'academics' || user.is_vice_principal) {
    return ['students', 'attendance', 'exams', 'exam_class_wise', 'exam_subject_wise', 'end_sem_subject_wise', 'end_sem_dept_wise', 'placements'].includes(type);
  }
  if (user.role === 'Admin' || user.is_institution_leader || user.role === 'Management') {
    if (user.is_treasurer || user.is_finance_controller) {
      return FINANCE_ALLOWED_REPORTS.includes(type);
    }
    return [
      'students', 'attendance', 'fees', 'dept_fees', 'fee_payments',
      'exams', 'exam_class_wise', 'exam_subject_wise', 'end_sem_subject_wise', 'end_sem_dept_wise',
      'admissions', 'payroll', 'placements', 'placement_company_summary',
      'staff_directory', 'staff_attendance', 'staff_leaves',
      'library', 'library_catalog', 'library_overdue',
      'library_category_summary', 'hostel', 'hostel_allocations', 'hostel_complaints', 'hostel_logs', 'hostel_summary',
      'transport',
    ].includes(type);
  }

  if (type === 'payroll') {
    return (
      (user.role === 'Staff' && matchesDesignation(user.staff_designation, ['hr', 'finance', 'account'])) ||
      (user.is_hod && Boolean(user.department_id))
    );
  }
  if (type === 'fees' || type === 'dept_fees' || type === 'fee_payments') {
    return (
      (user.role === 'Staff' && matchesDesignation(user.staff_designation, ['finance', 'account'])) ||
      (user.is_hod && Boolean(user.department_id))
    );
  }
  if (user.role === 'Faculty') {
    return ['students', 'attendance', 'exams', 'exam_class_wise', 'exam_subject_wise', 'end_sem_subject_wise', 'end_sem_dept_wise', 'placements'].includes(type);
  }
  if (user.role === 'Staff') {
    if (type === 'admissions') return matchesDesignation(user.staff_designation, ['admission']);
    if (type === 'placements') return matchesDesignation(user.staff_designation, ['placement', 'tpo']);
    if (type === 'library') return matchesDesignation(user.staff_designation, ['library']);
    if (type === 'hostel') return matchesDesignation(user.staff_designation, ['hostel', 'welfare']);
    if (type === 'transport') return matchesDesignation(user.staff_designation, ['transport']);
    if (['students', 'attendance'].includes(type)) {
      return matchesDesignation(user.staff_designation, ['admission', 'exam', 'placement', 'hr', 'chief administrative']);
    }
    if (['exams', 'exam_class_wise', 'exam_subject_wise', 'end_sem_subject_wise', 'end_sem_dept_wise'].includes(type)) {
      return matchesDesignation(user.staff_designation, ['exam', 'controller', 'chief administrative']);
    }
  }
  return false;
}

router.get('/:type', authenticate, authorizeRoles('Admin', 'Management', 'Faculty', 'Staff'), async (req, res) => {
  if (!canAccessReport(req.user, req.params.type)) {
    return res.status(403).json({ error: 'Access denied to restricted financial report' });
  }
  const data = await buildReportData(req.params.type, req.query, req.user);
  res.json({
    type: req.params.type,
    count: data.length,
    summary: buildSummary(req.params.type, data),
    data,
  });
});

router.get('/:type/export', authenticate, authorizeRoles('Admin', 'Management', 'Faculty', 'Staff'), async (req, res) => {
  if (!canAccessReport(req.user, req.params.type)) {
    return res.status(403).json({ error: 'Access denied to restricted financial report' });
  }
  const { format = 'xlsx' } = req.query;
  const rows = await buildReportData(req.params.type, req.query, req.user);
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, req.params.type.slice(0, 30));

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="campusconnect-${req.params.type}.csv"`);
    return res.send(csv);
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="campusconnect-${req.params.type}.xlsx"`);
  res.send(buf);
});

export default router;
