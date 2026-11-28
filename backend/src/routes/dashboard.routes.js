import { createAsyncRouter } from '../utils/asyncRouter.js';
import { queryAll, queryOne, runQuery } from '../db/connection.js';
import { authenticate, matchesDesignation, resolveDepartmentScope } from '../middleware/auth.js';

const router = createAsyncRouter();

router.get('/summary', authenticate, async (req, res) => {
  const role = req.user.role;
  const scope = resolveDepartmentScope(req.user, req.query.department_id);

  if (role === 'Parent') {
    const wardId = req.user.parent_student_ids?.[0] || 0;
    const student = await queryOne(
      `SELECT s.*, d.name AS department_name, c.name AS course_name, sec.name AS section_name
       FROM students s
       JOIN departments d ON d.id = s.department_id
       JOIN courses c ON c.id = s.course_id
       LEFT JOIN sections sec ON sec.id = s.section_id
       WHERE s.id = ?`,
      [wardId]
    );
    const att = await queryOne(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('Present','Late') THEN 1 ELSE 0 END) AS attended
       FROM attendance WHERE student_id = ?`,
      [wardId]
    );
    const fee = await queryOne(
      `SELECT COALESCE(SUM(total_amount - discount_amount), 0) AS billed, COALESCE(SUM(paid_amount), 0) AS paid
       FROM student_fees WHERE student_id = ?`,
      [wardId]
    );
    const latestResult = await queryOne(
      `SELECT r.*, e.name AS exam_name FROM results r JOIN exams e ON e.id = r.exam_id WHERE r.student_id = ? AND e.is_published = 1 ORDER BY r.id DESC LIMIT 1`,
      [wardId]
    );
    const announcements = await queryAll(
      "SELECT * FROM announcements WHERE audience IN ('All','Student') ORDER BY publish_date DESC LIMIT 5"
    );
    const attPct = att?.total ? Number(((att.attended / att.total) * 100).toFixed(1)) : null;
    return res.json({
      role: 'Parent',
      student,
      kpis: {
        attendancePercentage: attPct,
        classesAttended: att?.attended || 0,
        totalClasses: att?.total || 0,
        pendingFees: Math.max(0, (fee?.billed || 0) - (fee?.paid || 0)),
        paidFees: fee?.paid || 0,
        cgpa: latestResult?.cgpa ?? null,
      },
      latestResult,
      announcements,
    });
  }

  if (role === 'Student' && req.user.student_id) {
    const sid = req.user.student_id;
    const student = await queryOne(
      `SELECT s.*, d.name AS department_name, c.name AS course_name, sec.name AS section_name
       FROM students s
       JOIN departments d ON d.id = s.department_id
       JOIN courses c ON c.id = s.course_id
       LEFT JOIN sections sec ON sec.id = s.section_id
       WHERE s.id = ?`,
      [sid]
    );
    const att = await queryOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status IN ('Present','Late') THEN 1 ELSE 0 END) AS attended
       FROM attendance WHERE student_id = ?`,
      [sid]
    );
    const fee = await queryOne(
      `SELECT COALESCE(SUM(total_amount - discount_amount), 0) AS billed,
              COALESCE(SUM(paid_amount), 0) AS paid
       FROM student_fees WHERE student_id = ?`,
      [sid]
    );
    const booksIssued = await queryOne(
      "SELECT COUNT(*) AS cnt FROM book_transactions WHERE borrower_user_id = ? AND status IN ('Issued','Overdue')",
      [req.user.id]
    );
    const pendingAssignments = await queryOne(
      `SELECT COUNT(*) AS cnt FROM assignments a
       WHERE a.section_id = ? AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id = a.id AND s.student_id = ?)`,
      [student?.section_id || 0, sid]
    );
    const latestResult = await queryOne(
      `SELECT r.*, e.name AS exam_name FROM results r
       JOIN exams e ON e.id = r.exam_id
       WHERE r.student_id = ? AND e.is_published = 1
       ORDER BY r.id DESC LIMIT 1`,
      [sid]
    );
    const hostel = await queryOne(
      `SELECT ha.*, h.name AS hostel_name, rm.room_number
       FROM hostel_allocations ha
       JOIN hostels h ON h.id = ha.hostel_id
       JOIN rooms rm ON rm.id = ha.room_id
       WHERE ha.student_id = ? AND ha.status = 'Active'`,
      [sid]
    );
    const transport = await queryOne(
      `SELECT ta.*, r.route_number, r.route_name, bs.stop_name, bs.pickup_time
       FROM transport_assignments ta
       JOIN routes r ON r.id = ta.route_id
       LEFT JOIN bus_stops bs ON bs.id = ta.stop_id
       WHERE ta.user_id = ? AND ta.status = 'Active'`,
      [req.user.id]
    );
    const announcements = await queryAll(
      "SELECT * FROM announcements WHERE audience IN ('All','Student') ORDER BY publish_date DESC LIMIT 5"
    );
    const upcomingExams = await queryAll(
      `SELECT es.*, e.name AS exam_name, sub.name AS subject_name, sub.code AS subject_code
       FROM exam_schedules es
       JOIN exams e ON e.id = es.exam_id
       JOIN subjects sub ON sub.id = es.subject_id
       WHERE e.course_id = ? AND e.semester_number = ?
       ORDER BY es.exam_date ASC LIMIT 5`,
      [student?.course_id || 0, student?.semester_number || 0]
    );

    const attPct = att?.total ? Number(((att.attended / att.total) * 100).toFixed(1)) : null;
    return res.json({
      role: 'Student',
      student,
      kpis: {
        attendancePercentage: attPct,
        classesAttended: att?.attended || 0,
        totalClasses: att?.total || 0,
        pendingFees: Math.max(0, (fee?.billed || 0) - (fee?.paid || 0)),
        paidFees: fee?.paid || 0,
        booksIssued: booksIssued?.cnt || 0,
        pendingAssignments: pendingAssignments?.cnt || 0,
        cgpa: latestResult?.cgpa ?? null,
      },
      hostel,
      transport,
      latestResult,
      announcements,
      upcomingExams,
    });
  }

  if (req.user.dean_scope || req.user.is_vice_principal) {
    const researchStats = await queryOne(
      "SELECT COUNT(*) AS total, COUNT(CASE WHEN status IN ('Sanctioned','Published') THEN 1 END) AS active_or_published, COALESCE(SUM(grant_amount), 0) AS total_grants FROM research_projects"
    );
    const grievanceStats = await queryOne(
      "SELECT COUNT(*) AS total, COUNT(CASE WHEN status IN ('Open','In Review','Escalated') THEN 1 END) AS open_cases, COUNT(CASE WHEN severity IN ('High','Critical') AND status != 'Resolved' THEN 1 END) AS urgent_cases FROM student_grievances"
    );
    const totalStudents = (await queryOne("SELECT COUNT(*) AS cnt FROM students WHERE status = 'Active'"))?.cnt || 0;
    const totalCourses = (await queryOne('SELECT COUNT(*) AS cnt FROM courses'))?.cnt || 0;
    const announcements = await queryAll("SELECT * FROM announcements WHERE audience IN ('All','Faculty') ORDER BY publish_date DESC LIMIT 5");

    return res.json({
      role: 'Dean',
      deanScope: req.user.dean_scope || 'academics',
      kpis: {
        totalStudents,
        totalCourses,
        researchTotal: researchStats?.total || 0,
        researchActive: researchStats?.active_or_published || 0,
        researchGrants: researchStats?.total_grants || 0,
        openGrievances: grievanceStats?.open_cases || 0,
        urgentGrievances: grievanceStats?.urgent_cases || 0,
      },
      announcements,
    });
  }

  if (role === 'Faculty' && req.user.staff_id) {
    const staffId = req.user.staff_id;
    const deptId = scope.departmentId;
    const deptFilter = deptId ? 'AND s.department_id = ?' : '';
    const deptParams = deptId ? [deptId] : [];

    const allocatedSubjects = await queryAll(
      req.user.is_hod && deptId
        ? `SELECT sa.*, sub.code, sub.name AS subject_name, sec.name AS section_name, c.name AS course_name, sec.semester_number
           FROM subject_allocations sa
           JOIN subjects sub ON sub.id = sa.subject_id
           JOIN sections sec ON sec.id = sa.section_id
           JOIN courses c ON c.id = sec.course_id
           WHERE sub.department_id = ?`
        : `SELECT sa.*, sub.code, sub.name AS subject_name, sec.name AS section_name, c.name AS course_name, sec.semester_number
           FROM subject_allocations sa
           JOIN subjects sub ON sub.id = sa.subject_id
           JOIN sections sec ON sec.id = sa.section_id
           JOIN courses c ON c.id = sec.course_id
           WHERE sa.staff_id = ?`,
      [req.user.is_hod && deptId ? deptId : staffId]
    );
    const deptStudentCount = (await queryOne(
      `SELECT COUNT(*) AS cnt FROM students s WHERE s.status = 'Active' ${deptFilter}`,
      deptParams
    ))?.cnt || 0;
    const assignmentStats = await queryOne(
      `SELECT COUNT(DISTINCT a.id) AS total_assignments,
              COUNT(CASE WHEN sub.status = 'Submitted' THEN 1 END) AS pending_evaluations
       FROM assignments a
       LEFT JOIN submissions sub ON sub.assignment_id = a.id
       WHERE a.faculty_staff_id = ?`,
      [staffId]
    );
    const timetableToday = await queryAll(
      `SELECT t.*, sub.name AS subject_name, sub.code AS subject_code, sec.name AS section_name, cr.room_number
       FROM timetables t
       LEFT JOIN subjects sub ON sub.id = t.subject_id
       LEFT JOIN sections sec ON sec.id = t.section_id
       LEFT JOIN classrooms cr ON cr.id = t.classroom_id
       WHERE t.staff_id = ?
       ORDER BY t.day_of_week, t.period_number LIMIT 10`,
      [staffId]
    );
    const announcements = await queryAll(
      "SELECT * FROM announcements WHERE audience IN ('All','Faculty') ORDER BY publish_date DESC LIMIT 5"
    );
    return res.json({
      role: 'Faculty',
      departmentScope: {
        departmentId: deptId,
        departmentCode: req.user.department_code,
        departmentName: req.user.department_name,
        isHod: req.user.is_hod,
      },
      kpis: {
        assignedSubjects: allocatedSubjects.length,
        departmentStudents: deptStudentCount,
        totalAssignments: assignmentStats?.total_assignments || 0,
        pendingEvaluations: assignmentStats?.pending_evaluations || 0,
        scheduledClasses: timetableToday.length,
      },
      allocatedSubjects,
      timetableToday,
      announcements,
    });
  }

  // Admin & Staff overview metrics (supports optional department_id filter)
  const deptId = scope.departmentId;
  const stuWhere = deptId ? 'AND department_id = ?' : '';
  const deptArg = deptId ? [deptId] : [];

  const totalStudents = (await queryOne(`SELECT COUNT(*) AS cnt FROM students WHERE status = 'Active' ${stuWhere}`, deptArg))?.cnt || 0;
  const totalFaculty = (await queryOne(`SELECT COUNT(*) AS cnt FROM staff WHERE staff_category = 'Faculty' AND status = 'Active' ${stuWhere}`, deptArg))?.cnt || 0;
  const totalStaff = (await queryOne("SELECT COUNT(*) AS cnt FROM staff WHERE staff_category = 'Non-Teaching' AND status = 'Active'"))?.cnt || 0;
  const totalDepartments = deptId ? 1 : ((await queryOne('SELECT COUNT(*) AS cnt FROM departments'))?.cnt || 0);
  const totalCourses = (await queryOne(`SELECT COUNT(*) AS cnt FROM courses WHERE 1=1 ${stuWhere}`, deptArg))?.cnt || 0;
  const totalAdmissions = (await queryOne(`SELECT COUNT(*) AS cnt FROM admissions WHERE 1=1 ${stuWhere}`, deptArg))?.cnt || 0;

  const latestAttDate = (await queryOne('SELECT MAX(attendance_date) AS d FROM attendance'))?.d;
  const attSummary = await queryOne(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) AS present
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     WHERE a.attendance_date = ? ${deptId ? 'AND s.department_id = ?' : ''}`,
    deptId ? [latestAttDate || '', deptId] : [latestAttDate || '']
  );
  const attendancePct = attSummary?.total ? Number(((attSummary.present / attSummary.total) * 100).toFixed(1)) : 0;

  const fees = await queryOne(
    `SELECT COALESCE(SUM(sf.total_amount - sf.discount_amount), 0) AS expected,
            COALESCE(SUM(sf.paid_amount), 0) AS collected
     FROM student_fees sf
     JOIN students s ON s.id = sf.student_id
     WHERE 1=1 ${deptId ? 'AND s.department_id = ?' : ''}`,
    deptArg
  );
  const totalFeesCollected = fees?.collected || 0;
  const pendingFees = Math.max(0, (fees?.expected || 0) - totalFeesCollected);

  const upcomingExams = await queryAll(
    `SELECT e.*, c.name AS course_name FROM exams e
     JOIN courses c ON c.id = e.course_id
     WHERE 1=1 ${deptId ? 'AND c.department_id = ?' : ''}
     ORDER BY e.start_date ASC LIMIT 5`,
    deptArg
  );
  const upcomingEvents = await queryAll('SELECT * FROM events ORDER BY event_date ASC LIMIT 5');
  const recentAdmissions = await queryAll(
    `SELECT a.*, d.code AS dept_code, c.name AS course_name
     FROM admissions a
     JOIN departments d ON d.id = a.department_id
     JOIN courses c ON c.id = a.course_id
     WHERE 1=1 ${deptId ? 'AND a.department_id = ?' : ''}
     ORDER BY a.created_at DESC LIMIT 6`,
    deptArg
  );
  const recentActivities = await queryAll('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 8');

  const placementStats = await queryOne(
    `SELECT COUNT(CASE WHEN pa.status IN ('Selected','Offer Accepted') THEN 1 END) AS placed_count,
            COALESCE(MAX(pa.offer_package_lpa), 0) AS highest_lpa,
            COALESCE(ROUND(AVG(CASE WHEN pa.offer_package_lpa > 0 THEN pa.offer_package_lpa END), 2), 0) AS avg_lpa
     FROM placement_applications pa
     JOIN students s ON s.id = pa.student_id
     WHERE 1=1 ${deptId ? 'AND s.department_id = ?' : ''}`,
    deptArg
  );
  const hostelStats = await queryOne(
    `SELECT COALESCE(SUM(capacity), 0) AS total_beds,
            COALESCE(SUM(occupied_beds), 0) AS occupied_beds,
            COUNT(*) AS total_rooms
     FROM rooms`
  );
  const libraryStats = await queryOne(
    `SELECT COALESCE(SUM(quantity), 0) AS total_books,
            COALESCE(SUM(available_copies), 0) AS available_books,
            (SELECT COUNT(*) FROM book_transactions WHERE status IN ('Issued','Overdue')) AS issued_count,
            (SELECT COUNT(*) FROM book_transactions WHERE status = 'Overdue') AS overdue_count
     FROM books`
  );

  let staffOperations = null;
  if (role === 'Staff') {
    const overdueAccounts = await queryOne(
      "SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount - discount_amount - paid_amount), 0) AS amt FROM student_fees WHERE status = 'Overdue'"
    );
    const todayPay = await queryOne(
      "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS amt FROM payments WHERE date(payment_date) = date('now')"
    );
    const recentPayments = await queryAll(
      `SELECT p.id, p.receipt_number, p.amount, p.payment_method, p.payment_date,
              s.full_name AS student_name, s.register_number
       FROM payments p
       JOIN students s ON s.id = p.student_id
       ORDER BY p.id DESC LIMIT 5`
    );
    const recentLibraryTx = await queryAll(
      `SELECT bt.id, bt.status, bt.issue_date, bt.due_date, b.title AS book_title, b.book_code,
              u.full_name AS borrower_name
       FROM book_transactions bt
       JOIN books b ON b.id = bt.book_id
       JOIN users u ON u.id = bt.borrower_user_id
       ORDER BY bt.id DESC LIMIT 5`
    );
    const hostelSummary = await queryOne(
      `SELECT (SELECT COUNT(*) FROM hostels) AS total_hostels,
              (SELECT COUNT(*) FROM hostel_complaints WHERE status != 'Resolved') AS open_complaints`
    );
    const hostelBreakdown = await queryAll(
      `SELECT h.id, h.name, h.hostel_type, COUNT(r.id) AS room_count,
              COALESCE(SUM(r.occupied_beds), 0) AS occupied_beds,
              COALESCE(SUM(r.capacity), 0) AS total_beds
       FROM hostels h
       LEFT JOIN rooms r ON r.hostel_id = h.id
       GROUP BY h.id
       ORDER BY h.id ASC`
    );
    const transportSummary = await queryOne(
      `SELECT (SELECT COUNT(*) FROM buses) AS total_buses,
              (SELECT COUNT(*) FROM buses WHERE status = 'Active') AS active_buses,
              (SELECT COUNT(*) FROM routes) AS total_routes,
              (SELECT COUNT(*) FROM transport_assignments WHERE status = 'Active') AS active_riders,
              (SELECT COALESCE(SUM(capacity), 0) FROM buses) AS total_capacity`
    );
    const routeBreakdown = await queryAll(
      `SELECT r.id, r.route_number, r.route_name, r.departure_time, b.bus_number, COALESCE(b.capacity, 50) AS capacity,
              COUNT(CASE WHEN ta.status = 'Active' THEN 1 END) AS rider_count
       FROM routes r
       LEFT JOIN buses b ON b.id = r.bus_id
       LEFT JOIN transport_assignments ta ON ta.route_id = r.id
       GROUP BY r.id, b.bus_number, b.capacity
       ORDER BY r.id ASC LIMIT 6`
    );
    staffOperations = {
      finance: {
        totalExpected: fees?.expected || 0,
        totalCollected: totalFeesCollected,
        pendingFees,
        overdueAccounts: overdueAccounts?.cnt || 0,
        overdueAmount: overdueAccounts?.amt || 0,
        todayCollected: todayPay?.amt || 0,
        todayCount: todayPay?.cnt || 0,
        recentPayments,
      },
      library: {
        totalBooks: libraryStats?.total_books || 0,
        availableBooks: libraryStats?.available_books || 0,
        issuedBooks: libraryStats?.issued_count || 0,
        overdueBooks: libraryStats?.overdue_count || 0,
        recentTransactions: recentLibraryTx,
      },
      hostel: {
        totalHostels: hostelSummary?.total_hostels || 0,
        totalRooms: hostelStats?.total_rooms || 0,
        occupiedBeds: hostelStats?.occupied_beds || 0,
        totalBeds: hostelStats?.total_beds || 0,
        openComplaints: hostelSummary?.open_complaints || 0,
        breakdown: hostelBreakdown,
      },
      transport: {
        totalBuses: transportSummary?.total_buses || 0,
        activeBuses: transportSummary?.active_buses || 0,
        totalRoutes: transportSummary?.total_routes || 0,
        activeRiders: transportSummary?.active_riders || 0,
        totalCapacity: transportSummary?.total_capacity || 0,
        routeBreakdown,
      },
    };
  }

  // Charts data
  const deptStudentChart = await queryAll(
    `SELECT d.code AS name, COUNT(s.id) AS students
     FROM departments d
     LEFT JOIN students s ON s.department_id = d.id AND s.status = 'Active'
     ${deptId ? 'WHERE d.id = ?' : ''}
     GROUP BY d.id`,
    deptArg
  );
  const feeStatusChart = await queryAll(
    `SELECT sf.status AS name, COUNT(*) AS count, COALESCE(SUM(sf.total_amount - sf.discount_amount - sf.paid_amount), 0) AS balance
     FROM student_fees sf
     JOIN students s ON s.id = sf.student_id
     WHERE 1=1 ${deptId ? 'AND s.department_id = ?' : ''}
     GROUP BY sf.status`,
    deptArg
  );
  const attendanceTrendChart = await queryAll(
    `SELECT a.attendance_date AS date,
            ROUND(100.0 * SUM(CASE WHEN a.status IN ('Present','Late') THEN 1 ELSE 0 END) / COUNT(*), 1) AS percentage
     FROM attendance a
     JOIN students s ON s.id = a.student_id
     WHERE 1=1 ${deptId ? 'AND s.department_id = ?' : ''}
     GROUP BY a.attendance_date
     ORDER BY a.attendance_date ASC LIMIT 10`,
    deptArg
  );

  const pendingApprovals = {
    leaves: (await queryOne("SELECT COUNT(*) AS cnt FROM staff_leaves WHERE status IN ('Pending HOD','Pending Principal')"))?.cnt || 0,
    payroll: (await queryOne("SELECT COUNT(*) AS cnt FROM payroll WHERE approval_status = 'Pending Finance'"))?.cnt || 0,
    concessions: (await queryOne("SELECT COUNT(*) AS cnt FROM fee_concessions WHERE status = 'Pending Approval'"))?.cnt || 0,
    purchaseRequests: (await queryOne("SELECT COUNT(*) AS cnt FROM purchase_requests WHERE status IN ('Pending Finance','Pending Treasurer')"))?.cnt || 0,
    vendorInvoices: (await queryOne("SELECT COUNT(*) AS cnt FROM vendor_invoices WHERE payment_status IN ('Pending Verification','Verified','Authorized')"))?.cnt || 0,
    requisitions: (await queryOne("SELECT COUNT(*) AS cnt FROM job_requisitions WHERE status = 'Pending Approval'"))?.cnt || 0,
  };

  res.json({
    role,
    departmentScope: { departmentId: deptId, isGlobal: scope.isGlobal },
    pendingApprovals,
    kpis: {
      totalStudents,
      totalFaculty,
      totalStaff,
      totalDepartments,
      totalCourses,
      totalAdmissions,
      todayAttendancePresent: attSummary?.present || 0,
      todayAttendanceTotal: attSummary?.total || 0,
      attendancePercentage: attendancePct,
      totalFeesCollected,
      pendingFees,
      placedStudents: placementStats?.placed_count || 0,
      highestPackageLpa: placementStats?.highest_lpa || 0,
      avgPackageLpa: placementStats?.avg_lpa || 0,
      hostelOccupiedBeds: hostelStats?.occupied_beds || 0,
      hostelTotalBeds: hostelStats?.total_beds || 0,
      libraryTotalBooks: libraryStats?.total_books || 0,
      libraryIssuedBooks: libraryStats?.issued_count || 0,
    },
    upcomingExams,
    upcomingEvents,
    recentAdmissions,
    recentActivities,
    ...(staffOperations ? { staffOperations } : {}),
    charts: {
      deptStudentChart,
      feeStatusChart,
      attendanceTrendChart,
    },
  });
});

router.get('/search', authenticate, async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.json({ students: [], staff: [], books: [], announcements: [] });
  const like = `%${q}%`;
  const scope = resolveDepartmentScope(req.user);

  const canSearchStudents =
    req.user.role === 'Admin' ||
    req.user.is_institution_leader ||
    req.user.role === 'Faculty' ||
    (req.user.role === 'Staff' && matchesDesignation(req.user.staff_designation, ['Admission', 'Exam', 'Placement', 'Welfare', 'Hostel', 'Account']));

  const students = canSearchStudents
    ? await queryAll(
        `SELECT id, student_id, register_number, full_name, email FROM students
         WHERE (full_name LIKE ? OR register_number LIKE ? OR student_id LIKE ?)
         ${!scope.isGlobal && scope.departmentId ? 'AND department_id = ?' : ''}
         LIMIT 5`,
        !scope.isGlobal && scope.departmentId ? [like, like, like, scope.departmentId] : [like, like, like]
      )
    : [];

  const canSearchStaff =
    req.user.role === 'Admin' ||
    req.user.role === 'Management' ||
    req.user.is_institution_leader ||
    (req.user.role === 'Staff' && matchesDesignation(req.user.staff_designation, ['HR', 'Account'])) ||
    (req.user.role === 'Faculty' && req.user.is_hod);

  const staff = canSearchStaff
    ? await queryAll(
        `SELECT id, employee_id, full_name, designation FROM staff
         WHERE (full_name LIKE ? OR employee_id LIKE ?)
         ${!scope.isGlobal && scope.departmentId ? 'AND department_id = ?' : ''}
         LIMIT 5`,
        !scope.isGlobal && scope.departmentId ? [like, like, scope.departmentId] : [like, like]
      )
    : [];

  const canSearchBooks =
    req.user.role !== 'Parent' &&
    (req.user.role === 'Admin' || req.user.role === 'Student' || req.user.role === 'Faculty' || req.user.is_institution_leader || matchesDesignation(req.user.staff_designation, ['Library']));

  const books = canSearchBooks
    ? await queryAll(
        'SELECT id, book_code, title, author, available_copies FROM books WHERE title LIKE ? OR author LIKE ? OR isbn LIKE ? LIMIT 5',
        [like, like, like]
      )
    : [];
  const announcements = await queryAll(
    `SELECT id, title, category, publish_date FROM announcements
     WHERE (title LIKE ? OR description LIKE ?)
     ${req.user.role === 'Admin' ? '' : "AND (audience = 'All' OR audience = ?)"}
     LIMIT 5`,
    req.user.role === 'Admin' ? [like, like] : [like, like, req.user.role]
  );
  res.json({ students, staff, books, announcements });
});

router.get('/notifications', authenticate, async (req, res) => {
  const rows = await queryAll(
    `SELECT * FROM notifications
     WHERE user_id = ? OR role_target = 'All' OR role_target = ?
     ORDER BY created_at DESC LIMIT 25`,
    [req.user.id, req.user.role]
  );
  const unreadCount = rows.filter((n) => !n.is_read).length;
  res.json({ notifications: rows, unreadCount });
});

router.patch('/notifications/:id/read', authenticate, async (req, res) => {
  const result = await runQuery(
    "UPDATE notifications SET is_read = 1 WHERE id = ? AND (user_id = ? OR role_target = 'All' OR role_target = ?)",
    [req.params.id, req.user.id, req.user.role]
  );
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Notification not found or access denied' });
  }
  res.json({ message: 'Marked as read' });
});

router.post('/notifications/read-all', authenticate, async (req, res) => {
  await runQuery(
    "UPDATE notifications SET is_read = 1 WHERE user_id = ? OR role_target = 'All' OR role_target = ?",
    [req.user.id, req.user.role]
  );
  res.json({ message: 'All notifications marked as read' });
});

export default router;
