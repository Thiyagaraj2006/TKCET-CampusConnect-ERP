import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';
import { execSql, isPostgres, queryAll, queryOne, runQuery, transaction } from './connection.js';
import { runMigrations } from './migrate.js';

const PASSWORD_DEFAULT = process.env.SEED_ADMIN_PASSWORD || (env.nodeEnv === 'production' ? '' : 'Campus@123');

export async function seedDatabase({ force = false } = {}) {
  if (env.nodeEnv === 'production' && process.env.SEED_ON_BOOT === 'true') {
    throw new Error('FATAL: SEED_ON_BOOT=true is blocked in production.');
  }
  if (!PASSWORD_DEFAULT) {
    throw new Error('FATAL: SEED_ADMIN_PASSWORD is required when seeding in production.');
  }
  await runMigrations();

  const existing = await queryOne('SELECT COUNT(*) AS cnt FROM users');
  if (existing && existing.cnt > 0 && !force) {
    console.log('[seed] Database already seeded. Skipping.');
    return;
  }

  const hash = bcrypt.hashSync(PASSWORD_DEFAULT, 10);

  await transaction(async (db) => {
    if (force || isPostgres()) {
      const tables = [
        'designation_permissions', 'student_grievances', 'research_projects', 'file_uploads',
        'revoked_tokens', 'password_reset_tokens', 'job_applicants', 'job_requisitions', 'campus_assets',
        'vendor_invoices', 'purchase_orders', 'purchase_requests', 'department_budgets',
        'vendors', 'fee_refunds', 'fee_concessions', 'student_guardians',
        'audit_logs', 'notifications', 'submissions', 'assignments', 'timetables',
        'certificates', 'payroll', 'announcements', 'event_registrations', 'events',
        'placement_applications', 'jobs', 'companies', 'equipment_issues',
        'sports_equipment', 'tournaments', 'team_players', 'teams', 'sports',
        'transport_assignments', 'bus_stops', 'routes', 'buses', 'hostel_logs',
        'hostel_complaints', 'hostel_allocations', 'rooms', 'hostels',
        'book_transactions', 'books', 'results', 'marks', 'exam_registrations',
        'exam_schedules', 'exams', 'payments', 'student_fees', 'scholarships',
        'fee_structures', 'staff_leaves', 'staff_attendance', 'attendance',
        'admissions', 'student_academic_history', 'students', 'subject_allocations',
        'subjects', 'staff', 'classrooms', 'sections', 'semesters', 'academic_years',
        'courses', 'departments', 'college_settings', 'users', 'role_permissions',
        'permissions', 'roles'
      ];
      if (isPostgres()) {
        await execSql(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE;`);
      } else {
        db.exec('PRAGMA foreign_keys = OFF;');
        for (const t of tables) {
          db.exec(`DELETE FROM ${t};`);
          db.exec(`DELETE FROM sqlite_sequence WHERE name='${t}';`);
        }
        db.exec('PRAGMA foreign_keys = ON;');
      }
    }

    // 1. Roles & Permissions
    const roles = [
      ['Admin', 'Full system administrator access'],
      ['Faculty', 'Teaching faculty with academic, attendance, marks, and assignment access'],
      ['Staff', 'Departmental / operational administrative officers with module-specific access'],
      ['Student', 'Student portal access for personal academics, fees, campus services, and placements'],
      ['Parent', 'Parent / Guardian portal for ward attendance, fees, timetable, and exam performance'],
      ['Management', 'Core Institutional Board & Trustees (Chairman, Vice Chairman, Secretary, MD, Treasurer)'],
    ];
    for (const [name, description] of roles) {
      await runQuery('INSERT INTO roles (name, description) VALUES (?, ?)', [name, description]);
    }

    const modules = [
      'dashboard', 'students', 'admissions', 'staff', 'academics', 'attendance',
      'fees', 'exams', 'library', 'hostel', 'transport', 'sports', 'placements',
      'events', 'payroll', 'certificates', 'reports', 'timetable', 'assignments', 'settings',
      'procurement', 'recruitment', 'audit', 'deans', 'research', 'grievances'
    ];
    for (const mod of modules) {
      await runQuery('INSERT INTO permissions (code, module, description) VALUES (?, ?, ?)', [`${mod}.view`, mod, `View ${mod}`]);
      await runQuery('INSERT INTO permissions (code, module, description) VALUES (?, ?, ?)', [`${mod}.manage`, mod, `Manage ${mod}`]);
    }
    const extraPerms = [
      ['fees.concession.approve', 'fees', 'Approve or reject fee concessions & refunds'],
      ['payroll.approve', 'payroll', 'Approve or reject monthly payroll runs'],
      ['payroll.pay', 'payroll', 'Disburse approved payroll payments'],
      ['procurement.approve', 'procurement', 'Approve or reject Capex & Vendor Payments'],
      ['recruitment.approve', 'recruitment', 'Approve requisitions and faculty appointments'],
      ['deans.academics', 'deans', 'Dean – Academics / Vice Principal executive oversight'],
      ['deans.research', 'deans', 'Dean – Research & Innovation grants & patents'],
      ['deans.student_affairs', 'deans', 'Dean – Student Affairs grievances & welfare'],
      ['settings.backup_sqlite', 'settings', 'Export raw system SQLite backup'],
    ];
    for (const ep of extraPerms) {
      await runQuery('INSERT INTO permissions (code, module, description) VALUES (?, ?, ?)', ep);
    }

    const allPerms = await queryAll('SELECT id, code FROM permissions');
    const permIdByCode = Object.fromEntries(allPerms.map((p) => [p.code, p.id]));
    for (const p of allPerms) {
      await runQuery('INSERT INTO role_permissions (role_id, permission_id) VALUES (1, ?)', [p.id]);
      if (['dashboard.view', 'academics.view', 'attendance.view', 'attendance.manage', 'exams.view', 'exams.manage', 'assignments.view', 'assignments.manage', 'timetable.view', 'events.view', 'students.view', 'deans.view', 'research.view', 'research.manage', 'grievances.view'].includes(p.code)) {
        await runQuery('INSERT INTO role_permissions (role_id, permission_id) VALUES (2, ?)', [p.id]);
      }
      // Base generic Staff role gets dashboard & events; operational modules come from DB designation_permissions
      if (['dashboard.view', 'events.view'].includes(p.code)) {
        await runQuery('INSERT INTO role_permissions (role_id, permission_id) VALUES (3, ?)', [p.id]);
      }
      if (['dashboard.view', 'attendance.view', 'fees.view', 'exams.view', 'library.view', 'hostel.view', 'transport.view', 'sports.view', 'placements.view', 'events.view', 'timetable.view', 'assignments.view', 'certificates.view', 'grievances.view'].includes(p.code)) {
        await runQuery('INSERT INTO role_permissions (role_id, permission_id) VALUES (4, ?)', [p.id]);
      }
      if (['dashboard.view', 'attendance.view', 'fees.view', 'exams.view', 'events.view', 'timetable.view', 'certificates.view'].includes(p.code)) {
        await runQuery('INSERT INTO role_permissions (role_id, permission_id) VALUES (5, ?)', [p.id]);
      }
      if (['dashboard.view', 'students.view', 'staff.view', 'academics.view', 'fees.view', 'fees.concession.approve', 'payroll.view', 'payroll.approve', 'procurement.view', 'procurement.manage', 'procurement.approve', 'recruitment.view', 'recruitment.approve', 'reports.view', 'audit.view', 'events.view', 'deans.view'].includes(p.code)) {
        await runQuery('INSERT INTO role_permissions (role_id, permission_id) VALUES (6, ?)', [p.id]);
      }
    }

    const desigPermMap = {
      principal: allPerms.map((p) => p.code).filter((c) => c !== 'settings.backup_sqlite'),
      vice_principal: ['academics.manage', 'reports.view', 'deans.view', 'deans.academics', 'staff.view'],
      dean_academics: ['academics.manage', 'reports.view', 'deans.view', 'deans.academics'],
      dean_research: ['reports.view', 'deans.view', 'deans.research', 'research.view', 'research.manage'],
      dean_student_affairs: ['hostel.view', 'sports.view', 'events.manage', 'deans.view', 'deans.student_affairs', 'grievances.view', 'grievances.manage', 'reports.view'],
      finance_officer: ['students.view', 'fees.view', 'fees.manage', 'payroll.view', 'payroll.manage', 'payroll.pay', 'procurement.view', 'procurement.manage', 'reports.view'],
      finance_controller: ['students.view', 'fees.view', 'fees.manage', 'fees.concession.approve', 'payroll.view', 'payroll.approve', 'procurement.view', 'procurement.manage', 'procurement.approve', 'audit.view', 'reports.view'],
      treasurer: ['students.view', 'fees.view', 'fees.concession.approve', 'payroll.view', 'payroll.approve', 'payroll.pay', 'procurement.view', 'procurement.manage', 'procurement.approve', 'audit.view', 'reports.view'],
      hr_placement: ['students.view', 'staff.view', 'staff.manage', 'payroll.view', 'payroll.manage', 'placements.view', 'placements.manage', 'recruitment.view', 'recruitment.manage', 'reports.view'],
      library_officer: ['library.view', 'library.manage', 'reports.view'],
      hostel_officer: ['students.view', 'hostel.view', 'hostel.manage', 'sports.view', 'reports.view'],
      admission_officer: ['students.view', 'admissions.view', 'admissions.manage', 'certificates.view', 'certificates.manage', 'reports.view'],
      coe: ['students.view', 'academics.view', 'timetable.view', 'exams.view', 'exams.manage', 'certificates.view', 'certificates.manage', 'reports.view'],
      transport_officer: ['transport.view', 'transport.manage', 'procurement.view', 'procurement.manage'],
      physical_director: ['sports.view', 'sports.manage'],
      cao: allPerms.map((p) => p.code).filter((c) => !['settings.backup_sqlite', 'deans.research', 'deans.student_affairs'].includes(c)),
    };
    for (const [dKey, codes] of Object.entries(desigPermMap)) {
      for (const code of codes) {
        if (permIdByCode[code]) {
          await runQuery('INSERT OR IGNORE INTO designation_permissions (designation_key, permission_id) VALUES (?, ?)', [dKey, permIdByCode[code]]);
        }
      }
    }

    // 2. College Settings (TK College of Engineering and Technology)
    await runQuery(
      `INSERT INTO college_settings (id, college_name, short_name, tagline, address, phone, email, website, logo_url)
       VALUES (1, 'TK College of Engineering and Technology', 'TKCET', 'Innovate Today, Lead Tomorrow.', 'TKCET Campus, Knowledge Highway, Chennai - 600048', '+91-44-27451000', 'info@tkcet.edu.in', 'https://tkcet.edu.in', '/uploads/tkcet-logo.jpg')`
    );

    // 3. 7 Engineering Departments
    const deptData = [
      ['CSE', 'Computer Science Engineering', 'AI, Software Engineering, Cloud Computing & Distributed Systems', 'Block A - Computing Wing', 'cse@tkcet.edu.in', '+91-44-27451011'],
      ['IT', 'Information Technology', 'Enterprise Web Systems, Cybersecurity & Cloud Architecture', 'Block A - InfoTech Wing', 'it@tkcet.edu.in', '+91-44-27451012'],
      ['AIDS', 'Artificial Intelligence & Data Science', 'Deep Learning, NLP, Big Data Analytics & Intelligent Systems', 'Block B - Innovation Wing', 'aids@tkcet.edu.in', '+91-44-27451013'],
      ['ECE', 'Electronics & Communication', 'VLSI, Embedded Systems, IoT & 5G Signal Processing', 'Block C - Maxwell Wing', 'ece@tkcet.edu.in', '+91-44-27451014'],
      ['EEE', 'Electrical & Electronics', 'Smart Grids, Power Electronics, EV Systems & Control', 'Block C - Tesla Wing', 'eee@tkcet.edu.in', '+91-44-27451015'],
      ['MECH', 'Mechanical Engineering', 'Robotics, CAD/CAM, Thermal & Smart Manufacturing', 'Block D - Watt Wing', 'mech@tkcet.edu.in', '+91-44-27451016'],
      ['CIVIL', 'Civil Engineering', 'Structural Design, Smart Infrastructure & Geotech', 'Block E - Visvesvaraya Wing', 'civil@tkcet.edu.in', '+91-44-27451017'],
    ];
    for (const d of deptData) {
      await runQuery('INSERT INTO departments (code, name, description, building, email, phone) VALUES (?, ?, ?, ?, ?, ?)', d);
    }

    // 4. Courses
    const courseData = [
      [1, 'BE-CSE', 'B.E. Computer Science Engineering', 'UG', 4, 8, 120, 'Four-year undergraduate program in Computer Science'],
      [2, 'BTECH-IT', 'B.Tech Information Technology', 'UG', 4, 8, 90, 'Four-year undergraduate program in Information Technology'],
      [3, 'BTECH-AIDS', 'B.Tech Artificial Intelligence & Data Science', 'UG', 4, 8, 60, 'Four-year undergraduate program in AI & Data Science'],
      [4, 'BE-ECE', 'B.E. Electronics & Communication Engineering', 'UG', 4, 8, 90, 'Four-year undergraduate program in ECE'],
      [5, 'BE-EEE', 'B.E. Electrical & Electronics Engineering', 'UG', 4, 8, 60, 'Four-year undergraduate program in EEE'],
      [6, 'BE-MECH', 'B.E. Mechanical Engineering', 'UG', 4, 8, 60, 'Four-year undergraduate program in Mechanical Engineering'],
      [7, 'BE-CIVIL', 'B.E. Civil Engineering', 'UG', 4, 8, 60, 'Four-year undergraduate program in Civil Engineering'],
    ];
    for (const c of courseData) {
      await runQuery('INSERT INTO courses (department_id, code, name, degree_type, duration_years, total_semesters, intake_capacity, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', c);
    }

    // 5. Academic Years & Semesters
    await runQuery("INSERT INTO academic_years (label, start_date, end_date, is_current) VALUES ('2025-2026', '2025-07-01', '2026-05-31', 0)");
    await runQuery("INSERT INTO academic_years (label, start_date, end_date, is_current) VALUES ('2026-2027', '2026-07-01', '2027-05-31', 1)");
    for (let s = 1; s <= 8; s++) {
      await runQuery('INSERT INTO semesters (academic_year_id, number, name, start_date, end_date, is_current) VALUES (2, ?, ?, ?, ?, ?)', [
        s,
        `Semester ${s}`,
        s % 2 === 1 ? '2026-07-15' : '2027-01-05',
        s % 2 === 1 ? '2026-12-10' : '2027-05-20',
        s === 3 || s === 5 ? 1 : 0,
      ]);
    }

    // 6. Sections & Classrooms
    const sections = [
      [1, 3, 'A', 'LH-101', 60],
      [1, 5, 'A', 'LH-102', 60],
      [2, 3, 'A', 'LH-103', 60],
      [3, 3, 'A', 'LH-201', 60],
      [4, 3, 'A', 'LH-301', 60],
      [5, 3, 'A', 'LH-302', 60],
      [6, 3, 'A', 'LH-401', 60],
      [7, 3, 'A', 'LH-501', 60],
    ];
    for (const sec of sections) {
      await runQuery('INSERT INTO sections (course_id, semester_number, name, room_number, capacity) VALUES (?, ?, ?, ?, ?)', sec);
    }
    const rooms = [
      ['LH-101', 'Block A', 'Lecture Hall', 60, 1],
      ['LH-102', 'Block A', 'Lecture Hall', 60, 1],
      ['LH-103', 'Block A', 'Lecture Hall', 60, 2],
      ['LH-201', 'Block B', 'Lecture Hall', 60, 3],
      ['LH-301', 'Block C', 'Lecture Hall', 60, 4],
      ['LH-302', 'Block C', 'Lecture Hall', 60, 5],
      ['LH-401', 'Block D', 'Lecture Hall', 60, 6],
      ['LH-501', 'Block E', 'Lecture Hall', 60, 7],
      ['LAB-CS1', 'Block A', 'AI & Computing Lab', 40, 1],
      ['LAB-EC1', 'Block C', 'VLSI & Embedded Lab', 40, 4],
    ];
    for (const r of rooms) {
      await runQuery('INSERT INTO classrooms (room_number, building, room_type, capacity, department_id) VALUES (?, ?, ?, ?, ?)', r);
    }

    // 7. Admin User (Principal)
    await runQuery(
      'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation) VALUES (?, ?, ?, ?, 1, ?)',
      ['admin', 'admin@campusconnect.edu', hash, 'Dr. P. Senthil Kumar (Principal)', 'Principal & System Administrator']
    );

    // 8. Faculty (7 HODs + 5 Senior Academic Leadership / Faculty = 12 Faculty)
    const facultyList = [
      ['FAC001', 'Dr. S. Anand', 'faculty@campusconnect.edu', '9840100001', 1, 'HOD – Computer Science Engineering', 'Ph.D. Computer Science', 16, '2012-06-15', 105000, 20000, 4800],
      ['FAC002', 'Dr. M. Kavitha', 'kavitha.it@tkcet.edu.in', '9840100002', 2, 'HOD – Information Technology', 'Ph.D. Information Tech', 14, '2014-07-01', 98000, 18000, 4400],
      ['FAC003', 'Dr. R. Balaji', 'balaji.aids@tkcet.edu.in', '9840100003', 3, 'HOD – Artificial Intelligence & Data Science', 'Ph.D. AI & ML', 13, '2015-08-10', 98000, 18000, 4400],
      ['FAC004', 'Dr. P. Naveen Kumar', 'naveen.ece@tkcet.edu.in', '9840100004', 4, 'HOD – Electronics & Communication', 'Ph.D. VLSI Design', 15, '2013-05-20', 100000, 19000, 4500],
      ['FAC005', 'Dr. V. Saravanan', 'saravanan.eee@tkcet.edu.in', '9840100005', 5, 'HOD – Electrical & Electronics', 'Ph.D. Power Systems', 14, '2014-01-12', 96000, 17500, 4200],
      ['FAC006', 'Dr. G. Rajesh', 'rajesh.mech@tkcet.edu.in', '9840100006', 6, 'HOD – Mechanical Engineering', 'Ph.D. Robotics & Thermal', 16, '2012-07-19', 102000, 19000, 4600],
      ['FAC007', 'Dr. T. Divya', 'divya.civil@tkcet.edu.in', '9840100007', 7, 'HOD – Civil Engineering', 'Ph.D. Structural Engg', 13, '2015-06-03', 95000, 17000, 4100],
      ['FAC008', 'Dr. V. Meenakshi', 'meenakshi.vp@tkcet.edu.in', '9840100008', 1, 'Vice Principal', 'Ph.D. Distributed Systems', 18, '2010-06-01', 120000, 24000, 5500],
      ['FAC009', 'Dr. A. Suresh', 'suresh.academics@tkcet.edu.in', '9840100009', 1, 'Dean – Academics', 'Ph.D. Software Engg', 17, '2011-08-01', 115000, 22000, 5200],
      ['FAC010', 'Dr. N. Priya', 'priya.research@tkcet.edu.in', '9840100010', 3, 'Dean – Research & Innovation', 'Ph.D. Data Science', 15, '2013-09-01', 112000, 21000, 5000],
      ['FAC011', 'Dr. C. Karthikeyan', 'karthikeyan.sa@tkcet.edu.in', '9840100011', 4, 'Dean – Student Affairs', 'Ph.D. Embedded Systems', 15, '2013-07-15', 110000, 20000, 4900],
      ['FAC012', 'Dr. P. Senthil Kumar', 'principal@tkcet.edu.in', '9840100012', 1, 'Principal', 'Ph.D. Engineering', 22, '2008-06-01', 145000, 30000, 6500],
      ['FAC013', 'Prof. R. Harish', 'harish.cse@tkcet.edu.in', '9840100013', 1, 'Assistant Professor', 'M.E. CSE', 6, '2020-07-01', 64000, 12000, 2600],
      ['FAC014', 'Dr. P. Rajan', 'rajan.pd@tkcet.edu.in', '9840100014', null, 'Physical Director', 'Ph.D. Physical Education', 14, '2014-07-10', 88000, 16000, 3600],
    ];

    for (let i = 0; i < facultyList.length; i++) {
      const f = facultyList[i];
      const uname = i === 0 ? 'faculty' : f[0].toLowerCase();
      const uRes = await runQuery(
        'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation) VALUES (?, ?, ?, ?, 2, ?)',
        [uname, f[2], hash, f[1], f[5]]
      );
      const sRes = await runQuery(
        `INSERT INTO staff (user_id, employee_id, full_name, email, phone, address, department_id, staff_category, designation, qualification, experience_years, joining_date, basic_salary, allowances, deductions, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Faculty', ?, ?, ?, ?, ?, ?, ?, 'Active')`,
        [uRes.lastInsertRowid, f[0], f[1], f[2], f[3], 'TKCET Faculty Quarters, Chennai', f[4], f[5], f[6], f[7], f[8], f[9], f[10], f[11]]
      );
      if (f[5].startsWith('HOD')) {
        await runQuery('UPDATE departments SET hod_staff_id = ? WHERE id = ?', [sRes.lastInsertRowid, f[4]]);
      }
    }

    // Non-Teaching Staff: Administrative Officers + Management Administration
    const staffList = [
      ['STF001', 'Mrs. S. Revathi', 'staff@campusconnect.edu', '9840200001', 'Admission Officer', 'MBA Education Mgmt', 10, '2016-04-01', 54000, 10000, 2200],
      ['STF002', 'Mrs. P. Deepa', 'library.staff@campusconnect.edu', '9840200002', 'Library Officer', 'M.L.I.Sc, NET', 12, '2014-09-10', 52000, 9500, 2100],
      ['STF003', 'Mrs. R. Nandhini', 'hostel.staff@campusconnect.edu', '9840200003', 'Student Welfare Officer (Hostel)', 'M.S.W., MBA', 9, '2017-03-15', 50000, 9000, 2000],
      ['STF004', 'Mr. V. Karthik', 'transport.staff@campusconnect.edu', '9840200004', 'IT Administrator & Transport Officer', 'M.Tech IT', 11, '2015-07-01', 62000, 12000, 2500],
      ['STF005', 'Mr. S. Mohan', 'accounts.staff@campusconnect.edu', '9840200005', 'Finance Officer (Accounts)', 'M.Com, CA Inter', 12, '2015-11-01', 65000, 12500, 2600],
      ['STF006', 'Mr. K. Arun', 'hr.placement@tkcet.edu.in', '9840200006', 'HR Manager & Training & Placement Officer', 'MBA HR', 11, '2016-02-01', 70000, 14000, 2800],
      ['STF007', 'Mr. D. Praveen', 'coe@tkcet.edu.in', '9840200007', 'Controller of Examinations', 'M.E., Ph.D. Scholar', 13, '2014-06-01', 74000, 15000, 3000],
      ['STF008', 'Mr. R. Prakash', 'cao@tkcet.edu.in', '9840200008', 'Chief Administrative Officer', 'MBA, LL.B.', 15, '2012-08-01', 85000, 17000, 3500],
    ];
    for (let i = 0; i < staffList.length; i++) {
      const s = staffList[i];
      const uname = i === 0 ? 'staff' : s[0].toLowerCase();
      const uRes = await runQuery(
        'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation) VALUES (?, ?, ?, ?, 3, ?)',
        [uname, s[2], hash, s[1], s[4]]
      );
      await runQuery(
        `INSERT INTO staff (user_id, employee_id, full_name, email, phone, address, department_id, staff_category, designation, qualification, experience_years, joining_date, basic_salary, allowances, deductions, status)
         VALUES (?, ?, ?, ?, ?, 'TKCET Administration Block, Chennai', NULL, 'Non-Teaching', ?, ?, ?, ?, ?, ?, ?, 'Active')`,
        [uRes.lastInsertRowid, s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10]]
      );
    }

    const libraryUser = await queryOne("SELECT id FROM users WHERE email = 'library.staff@campusconnect.edu'");
    const wardenStaff = await queryOne("SELECT id FROM staff WHERE email = 'hostel.staff@campusconnect.edu'");

    // 9. Subjects & Allocations
    const subjects = [
      [1, 1, 3, 'CS301', 'Data Structures & Algorithms', 4, 'Theory', 40, 60],
      [1, 1, 3, 'CS302', 'Database Management Systems', 4, 'Theory', 40, 60],
      [1, 1, 3, 'CS303', 'Operating Systems', 3, 'Theory', 40, 60],
      [1, 1, 3, 'CS304L', 'DBMS & DSA Lab', 2, 'Lab', 50, 50],
      [1, 1, 5, 'CS501', 'Cloud & Distributed Computing', 4, 'Theory', 40, 60],
      [2, 2, 3, 'IT301', 'Full-Stack Web Engineering', 4, 'Theory', 40, 60],
      [3, 3, 3, 'AD301', 'Machine Learning & Neural Nets', 4, 'Theory', 40, 60],
      [4, 4, 3, 'EC301', 'Digital Signal Processing', 4, 'Theory', 40, 60],
      [5, 5, 3, 'EE301', 'Electrical Machines & Drives', 4, 'Theory', 40, 60],
      [6, 6, 3, 'ME301', 'Engineering Thermodynamics', 4, 'Theory', 40, 60],
      [7, 7, 3, 'CE301', 'Structural Mechanics', 4, 'Theory', 40, 60],
    ];
    for (const sub of subjects) {
      await runQuery(
        'INSERT INTO subjects (department_id, course_id, semester_number, code, name, credits, subject_type, max_internal, max_external) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        sub
      );
    }

    const allocations = [
      [1, 1, 1, 2], [2, 8, 1, 2], [3, 13, 1, 2], [4, 1, 1, 2],
      [5, 1, 2, 2], [6, 2, 3, 2], [7, 3, 4, 2], [8, 4, 5, 2],
      [9, 5, 6, 2], [10, 6, 7, 2], [11, 7, 8, 2],
    ];
    for (const a of allocations) {
      await runQuery('INSERT INTO subject_allocations (subject_id, staff_id, section_id, academic_year_id) VALUES (?, ?, ?, ?)', a);
    }

    // 10. 50 Sample Students across all 7 Engineering Departments
    const firstNames = ['Aarav', 'Diya', 'Rohan', 'Sneha', 'Aditya', 'Kavya', 'Siddharth', 'Meera', 'Pranav', 'Niharika', 'Vikram', 'Pooja', 'Harish', 'Anjali', 'Karthik', 'Shruti', 'Nikhil', 'Divya', 'Rahul', 'Swathi', 'Arjun', 'Lavanya', 'Varun', 'Ishita', 'Gautam'];
    const lastNames = ['Sharma', 'Patel', 'Reddy', 'Nair', 'Verma', 'Iyer', 'Krishnan', 'Gupta', 'Menon', 'Joshi', 'Kulkarni', 'Rao', 'Desai', 'Pillai', 'Bhat'];
    const studentDeptMap = [
      ...Array.from({ length: 16 }, () => ({ dept: 1, course: 1, sem: 3, sec: 1, code: 'CSE' })),
      ...Array.from({ length: 6 }, () => ({ dept: 1, course: 1, sem: 5, sec: 2, code: 'CSE' })),
      ...Array.from({ length: 6 }, () => ({ dept: 2, course: 2, sem: 3, sec: 3, code: 'IT' })),
      ...Array.from({ length: 6 }, () => ({ dept: 3, course: 3, sem: 3, sec: 4, code: 'AIDS' })),
      ...Array.from({ length: 6 }, () => ({ dept: 4, course: 4, sem: 3, sec: 5, code: 'ECE' })),
      ...Array.from({ length: 4 }, () => ({ dept: 5, course: 5, sem: 3, sec: 6, code: 'EEE' })),
      ...Array.from({ length: 3 }, () => ({ dept: 6, course: 6, sem: 3, sec: 7, code: 'MECH' })),
      ...Array.from({ length: 3 }, () => ({ dept: 7, course: 7, sem: 3, sec: 8, code: 'CIVIL' })),
    ];

    for (let i = 1; i <= 50; i++) {
      const cfg = studentDeptMap[i - 1];
      const fname = firstNames[(i - 1) % firstNames.length];
      const lname = lastNames[(i * 3) % lastNames.length];
      const fullName = `${fname} ${lname}`;
      const stuId = `TKCET26${String(i).padStart(3, '0')}`;
      const regNo = `2026${cfg.code}${String(i).padStart(3, '0')}`;
      const email = i === 1 ? 'student@campusconnect.edu' : `${fname.toLowerCase()}.${i}@student.tkcet.edu.in`;
      const username = i === 1 ? 'student' : regNo.toLowerCase();
      const gender = i % 2 === 0 ? 'Female' : 'Male';

      const uRes = await runQuery(
        'INSERT INTO users (username, email, password_hash, full_name, role_id) VALUES (?, ?, ?, ?, 4)',
        [username, email, hash, fullName]
      );
      const status = i === 49 ? 'Graduated' : i === 50 ? 'Suspended' : 'Active';
      const sRes = await runQuery(
        `INSERT INTO students (user_id, student_id, register_number, full_name, dob, gender, phone, email, address, parent_name, parent_phone, department_id, course_id, semester_number, section_id, admission_date, academic_year_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2025-08-01', 2, ?)`,
        [
          uRes.lastInsertRowid, stuId, regNo, fullName,
          `200${4 + (i % 3)}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
          gender, `98765${String(10000 + i)}`, email,
          `${10 + i}, Tambaram West, Chennai - 600045`,
          `Mr. ${lname}`, `98409${String(10000 + i)}`,
          cfg.dept, cfg.course, cfg.sem, cfg.sec, status,
        ]
      );
      await runQuery(
        'INSERT INTO student_academic_history (student_id, academic_year_id, semester_number, gpa, cgpa, credits_earned, remarks) VALUES (?, 1, ?, ?, ?, 22, ?)',
        [sRes.lastInsertRowid, Math.max(1, cfg.sem - 1), Number((7.2 + (i % 24) * 0.1).toFixed(2)), Number((7.4 + (i % 20) * 0.1).toFixed(2)), 'Promoted']
      );
    }

    // 11. Sample Admissions
    const admissionRows = [
      ['APP2026001', 'Tanvi Krishnan', '2007-04-12', 'Female', 'tanvi.k@mail.com', '9811100001', 'Adyar, Chennai', 'R. Krishnan', '9811100101', '12th CBSE', 'DAV Senior Secondary', 94.5, 1, 1, 2, 1, 1, 1, 'Fee Paid'],
      ['APP2026002', 'Rishabh Verma', '2007-08-21', 'Male', 'rishabh.v@mail.com', '9811100002', 'Velachery, Chennai', 'S. Verma', '9811100102', '12th State', 'PSBB School', 89.2, 3, 3, 2, 1, 1, 0, 'Approved'],
      ['APP2026003', 'Keerthana Devi', '2007-01-19', 'Female', 'keerthana.d@mail.com', '9811100003', 'Tambaram, Chennai', 'M. Devi', '9811100103', '12th CBSE', 'Kendriya Vidyalaya', 86.0, 4, 4, 2, 1, 0, 0, 'Under Review'],
      ['APP2026004', 'Nitin Choudhary', '2007-09-05', 'Male', 'nitin.c@mail.com', '9811100004', 'Coimbatore', 'P. Choudhary', '9811100104', '12th ISC', 'Stanes School', 78.5, 6, 6, 2, 0, 0, 0, 'Applied'],
      ['APP2026005', 'Sanya Kapoor', '2007-11-11', 'Female', 'sanya.k@mail.com', '9811100005', 'Bengaluru', 'A. Kapoor', '9811100105', '12th CBSE', 'National Public School', 91.0, 2, 2, 2, 1, 1, 1, 'Admitted'],
      ['APP2026006', 'Deepak Raj', '2007-03-30', 'Male', 'deepak.r@mail.com', '9811100006', 'Madurai', 'V. Raj', '9811100106', '12th State', 'TVS School', 52.0, 7, 7, 2, 0, 0, 0, 'Rejected'],
    ];
    for (const a of admissionRows) {
      await runQuery(
        `INSERT INTO admissions (application_number, full_name, dob, gender, email, phone, address, parent_name, parent_phone, previous_qualification, previous_institution, marks_percentage, department_id, course_id, academic_year_id, certificates_verified, eligibility_verified, fee_paid, status, converted_student_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...a, a[18] === 'Admitted' ? 23 : null]
      );
    }

    // 12. Attendance Records (last 5 days ending today in local time)
    const fmtLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const nowDate = new Date();
    const dates = [4, 3, 2, 1, 0].map((offset) => fmtLocal(new Date(nowDate.getTime() - offset * 86400000)));
    for (let stuId = 1; stuId <= 16; stuId++) {
      for (const dt of dates) {
        const st1 = (stuId + dt.charCodeAt(9)) % 7 === 0 ? 'Absent' : (stuId % 9 === 0 ? 'Late' : 'Present');
        const st2 = (stuId + dt.charCodeAt(8)) % 6 === 0 ? 'Absent' : 'Present';
        await runQuery('INSERT INTO attendance (student_id, subject_id, section_id, attendance_date, period_number, status, marked_by) VALUES (?, 1, 1, ?, 1, ?, 2)', [stuId, dt, st1]);
        await runQuery('INSERT INTO attendance (student_id, subject_id, section_id, attendance_date, period_number, status, marked_by) VALUES (?, 2, 1, ?, 2, ?, 9)', [stuId, dt, st2]);
      }
    }
    const allStaffRows = await queryAll('SELECT id FROM staff');
    const todayIso = fmtLocal(nowDate);
    for (const st of allStaffRows) {
      await runQuery("INSERT INTO staff_attendance (staff_id, attendance_date, status, check_in, check_out) VALUES (?, ?, 'Present', '08:50', '16:45')", [st.id, todayIso]);
    }
    // Leave 1: CSE Assistant Prof (staff_id 13) -> Pending HOD (must go to CSE HOD first, NOT Principal!)
    // Leave 2: AIDS HOD (staff_id 3) -> Pending Principal (HOD leave goes directly to Principal)
    await runQuery("INSERT INTO staff_leaves (staff_id, leave_type, start_date, end_date, days_count, reason, status) VALUES (13, 'Casual Leave', '2026-12-02', '2026-12-03', 2, 'Family function', 'Pending HOD')");
    await runQuery("INSERT INTO staff_leaves (staff_id, leave_type, start_date, end_date, days_count, reason, status) VALUES (3, 'Academic Duty', '2026-12-05', '2026-12-06', 2, 'National AI Conference Keynote', 'Pending Principal')");

    // 13. Fees, Scholarships & Payments
    await runQuery("INSERT INTO fee_structures (course_id, semester_number, academic_year_id, fee_type, amount, due_date, description) VALUES (1, 3, 2, 'Tuition Fee', 55000, '2026-12-15', 'Semester 3 B.E. CSE Tuition')");
    await runQuery("INSERT INTO fee_structures (course_id, semester_number, academic_year_id, fee_type, amount, due_date, description) VALUES (1, 3, 2, 'Exam Fee', 2500, '2026-12-10', 'Semester 3 Examination Fee')");
    await runQuery("INSERT INTO scholarships (student_id, name, discount_type, amount_or_percent, academic_year_id) VALUES (1, 'TKCET Merit Excellence Scholarship', 'Fixed', 12000, 2)");
    await runQuery("INSERT INTO scholarships (student_id, name, discount_type, amount_or_percent, academic_year_id) VALUES (2, 'First Graduate Engineering Grant', 'Fixed', 10000, 2)");

    for (let stuId = 1; stuId <= 50; stuId++) {
      const total = 55000;
      const discount = stuId === 1 ? 12000 : stuId === 2 ? 10000 : 0;
      let paid = 0;
      let status = 'Pending';
      let due = '2026-12-15';
      if (stuId <= 25) {
        paid = total - discount;
        status = 'Paid';
      } else if (stuId <= 38) {
        paid = 25000;
        status = 'Partial';
      } else if (stuId >= 45) {
        paid = 0;
        status = 'Overdue';
        due = '2026-10-15';
      }
      const feeRes = await runQuery(
        `INSERT INTO student_fees (student_id, fee_structure_id, fee_type, title, total_amount, discount_amount, paid_amount, due_date, installment_number, status)
         VALUES (?, 1, 'Tuition Fee', 'Semester Tuition Fee (2026-2027)', ?, ?, ?, ?, 1, ?)`,
        [stuId, total, discount, paid, due, status]
      );
      if (paid > 0) {
        await runQuery(
          `INSERT INTO payments (receipt_number, student_fee_id, student_id, amount, payment_method, transaction_ref, payment_date, collected_by, remarks)
           VALUES (?, ?, ?, ?, ?, ?, '2026-11-10 11:30:00', 1, 'TKCET Semester Fee Payment')`,
          [`TKCET-RCPT-${String(stuId).padStart(4, '0')}`, feeRes.lastInsertRowid, stuId, paid, stuId % 2 === 0 ? 'UPI' : 'NetBanking', `TXN${900000 + stuId}`]
        );
      }
    }

    // 14. Exams, Schedules, Marks & Results
    await runQuery("INSERT INTO exams (name, exam_type, academic_year_id, semester_number, course_id, start_date, end_date, is_published) VALUES ('Internal Assessment I (CSE)', 'Internal', 2, 3, 1, '2026-10-12', '2026-10-18', 1)");
    await runQuery("INSERT INTO exams (name, exam_type, academic_year_id, semester_number, course_id, start_date, end_date, is_published) VALUES ('End Semester Examinations Dec 2026 (CSE)', 'Semester', 2, 3, 1, '2026-12-05', '2026-12-18', 0)");
    await runQuery("INSERT INTO exams (name, exam_type, academic_year_id, semester_number, course_id, start_date, end_date, is_published) VALUES ('Internal Assessment I (IT)', 'Internal', 2, 3, 2, '2026-10-12', '2026-10-18', 1)");
    await runQuery("INSERT INTO exams (name, exam_type, academic_year_id, semester_number, course_id, start_date, end_date, is_published) VALUES ('Internal Assessment I (ECE)', 'Internal', 2, 3, 4, '2026-10-12', '2026-10-18', 1)");

    await runQuery("INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, hall_name, max_marks) VALUES (1, 1, '2026-10-12', '09:30', '11:30', 'LH-101', 100)");
    await runQuery("INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, hall_name, max_marks) VALUES (1, 2, '2026-10-14', '09:30', '11:30', 'LH-101', 100)");
    await runQuery("INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, hall_name, max_marks) VALUES (1, 3, '2026-10-16', '09:30', '11:30', 'LH-101', 100)");
    await runQuery("INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, hall_name, max_marks) VALUES (2, 1, '2026-12-05', '09:30', '12:30', 'Main Exam Hall A', 100)");
    await runQuery("INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, hall_name, max_marks) VALUES (2, 2, '2026-12-08', '09:30', '12:30', 'Main Exam Hall A', 100)");
    await runQuery("INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, hall_name, max_marks) VALUES (3, 6, '2026-10-12', '09:30', '11:30', 'LH-103', 100)");
    await runQuery("INSERT INTO exam_schedules (exam_id, subject_id, exam_date, start_time, end_time, hall_name, max_marks) VALUES (4, 8, '2026-10-12', '09:30', '11:30', 'LH-301', 100)");

    for (let stuId = 1; stuId <= 16; stuId++) {
      await runQuery('INSERT INTO exam_registrations (exam_id, student_id, hall_ticket_number) VALUES (1, ?, ?)', [stuId, `HT-E1-${String(stuId).padStart(3, '0')}`]);
      await runQuery('INSERT INTO exam_registrations (exam_id, student_id, hall_ticket_number) VALUES (2, ?, ?)', [stuId, `HT-E2-${String(stuId).padStart(3, '0')}`]);

      const m1Int = 28 + (stuId % 12);
      const m1Ext = 38 + (stuId % 20);
      const m1Tot = m1Int + m1Ext;
      const g1 = m1Tot >= 90 ? ['O', 10] : m1Tot >= 80 ? ['A+', 9] : m1Tot >= 70 ? ['A', 8] : m1Tot >= 60 ? ['B+', 7] : ['B', 6];

      const m2Int = 26 + ((stuId * 2) % 13);
      const m2Ext = 34 + ((stuId * 3) % 24);
      const m2Tot = m2Int + m2Ext;
      const g2 = m2Tot >= 90 ? ['O', 10] : m2Tot >= 80 ? ['A+', 9] : m2Tot >= 70 ? ['A', 8] : m2Tot >= 60 ? ['B+', 7] : ['B', 6];

      // Include cross-dept open elective IT301 (subject 6) for CSE students in Exam 1, plus Exam 2 preview marks for CS301
      const m3Int = 30 + (stuId % 10);
      const m3Ext = 40 + (stuId % 18);
      const m3Tot = m3Int + m3Ext;
      const g3 = m3Tot >= 90 ? ['O', 10] : m3Tot >= 80 ? ['A+', 9] : m3Tot >= 70 ? ['A', 8] : ['B+', 7];

      await runQuery("INSERT INTO marks (exam_id, student_id, subject_id, internal_marks, external_marks, total_marks, max_marks, grade, grade_points, pass_status, entered_by) VALUES (1, ?, 1, ?, ?, ?, 100, ?, ?, 'Pass', 2)", [stuId, m1Int, m1Ext, m1Tot, g1[0], g1[1]]);
      await runQuery("INSERT INTO marks (exam_id, student_id, subject_id, internal_marks, external_marks, total_marks, max_marks, grade, grade_points, pass_status, entered_by) VALUES (1, ?, 2, ?, ?, ?, 100, ?, ?, 'Pass', 9)", [stuId, m2Int, m2Ext, m2Tot, g2[0], g2[1]]);
      await runQuery("INSERT INTO marks (exam_id, student_id, subject_id, internal_marks, external_marks, total_marks, max_marks, grade, grade_points, pass_status, entered_by) VALUES (1, ?, 6, ?, ?, ?, 100, ?, ?, 'Pass', 3)", [stuId, m3Int, m3Ext, m3Tot, g3[0], g3[1]]);
      await runQuery("INSERT INTO marks (exam_id, student_id, subject_id, internal_marks, external_marks, total_marks, max_marks, grade, grade_points, pass_status, entered_by) VALUES (2, ?, 1, ?, 0, ?, 100, 'B', 6, 'Pass', 2)", [stuId, m1Int, m1Int]);

      const tot = m1Tot + m2Tot + m3Tot;
      const gpa = Number(((g1[1] + g2[1] + g3[1]) / 3).toFixed(2));
      await runQuery(
        "INSERT INTO results (exam_id, student_id, total_obtained, total_max, percentage, gpa, cgpa, result_status, published_at) VALUES (1, ?, ?, 300, ?, ?, ?, 'Pass', '2026-10-25 14:00:00')",
        [stuId, tot, Number((tot / 3).toFixed(2)), gpa, gpa]
      );
    }

    // 15. Library Books & Transactions
    const bookRows = [
      ['BK-1001', '978-0262033848', 'Introduction to Algorithms', 'Thomas H. Cormen', 'MIT Press', 'Computer Science', '4th', 10, 8, 'A-12', 'Available'],
      ['BK-1002', '978-0132350884', 'Clean Code', 'Robert C. Martin', 'Pearson', 'Software Engineering', '1st', 6, 5, 'A-14', 'Available'],
      ['BK-1003', '978-0078022159', 'Database System Concepts', 'Silberschatz', 'McGraw Hill', 'Computer Science', '7th', 8, 6, 'A-18', 'Available'],
      ['BK-1004', '978-0133594140', 'Operating System Concepts', 'Abraham Silberschatz', 'Wiley', 'Computer Science', '10th', 7, 7, 'A-20', 'Available'],
      ['BK-1005', '978-0131103627', 'Deep Learning', 'Ian Goodfellow', 'MIT Press', 'AI & Data Science', '1st', 5, 4, 'B-02', 'Available'],
      ['BK-1006', '978-0131989283', 'Digital Signal Processing', 'Proakis & Manolakis', 'Pearson', 'Electronics', '4th', 6, 6, 'C-05', 'Available'],
      ['BK-1007', '978-0073398136', 'Thermodynamics: An Engineering Approach', 'Yunus Cengel', 'McGraw Hill', 'Mechanical', '9th', 5, 5, 'D-01', 'Available'],
      ['BK-1008', '978-0134472133', 'Structural Analysis', 'R.C. Hibbeler', 'Pearson', 'Civil Engineering', '10th', 4, 3, 'E-04', 'Available'],
    ];
    for (const b of bookRows) {
      await runQuery('INSERT INTO books (book_code, isbn, title, author, publisher, category, edition, quantity, available_copies, shelf_location, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', b);
    }
    const stu1User = await queryOne('SELECT user_id FROM students WHERE id = 1');
    const stu2User = await queryOne('SELECT user_id FROM students WHERE id = 2');
    await runQuery("INSERT INTO book_transactions (book_id, borrower_user_id, borrower_type, issue_date, due_date, status, issued_by) VALUES (1, ?, 'Student', '2026-11-15', '2026-11-29', 'Issued', ?)", [stu1User.user_id, libraryUser.id]);
    await runQuery("INSERT INTO book_transactions (book_id, borrower_user_id, borrower_type, issue_date, due_date, status, fine_amount, issued_by) VALUES (2, ?, 'Student', '2026-11-01', '2026-11-15', 'Overdue', 55, ?)", [stu2User.user_id, libraryUser.id]);
    await runQuery("INSERT INTO book_transactions (book_id, borrower_user_id, borrower_type, issue_date, due_date, return_date, status, issued_by) VALUES (3, ?, 'Student', '2026-10-10', '2026-10-24', '2026-10-22', 'Returned', ?)", [stu1User.user_id, libraryUser.id]);

    // 16. Hostels, Rooms & Allocations
    await runQuery("INSERT INTO hostels (name, hostel_type, building_code, warden_staff_id, total_floors, monthly_fee) VALUES ('TKCET Boys Hostel - Block A', 'Boys', 'BH-01', ?, 4, 4800)", [wardenStaff.id]);
    await runQuery("INSERT INTO hostels (name, hostel_type, building_code, warden_staff_id, total_floors, monthly_fee) VALUES ('TKCET Girls Hostel - Block B', 'Girls', 'GH-01', ?, 4, 4800)", [wardenStaff.id]);
    const hostelRooms = [
      [1, 'B-101', 1, 2, 2, 'Double', 'Full'],
      [1, 'B-102', 1, 2, 1, 'Double', 'Available'],
      [1, 'B-201', 2, 3, 0, 'Triple', 'Available'],
      [2, 'G-101', 1, 2, 2, 'Double', 'Full'],
      [2, 'G-102', 1, 2, 1, 'Double', 'Available'],
      [2, 'G-201', 2, 3, 0, 'Triple', 'Available'],
    ];
    for (const hr of hostelRooms) {
      await runQuery('INSERT INTO rooms (hostel_id, room_number, floor, capacity, occupied_beds, room_type, status) VALUES (?, ?, ?, ?, ?, ?, ?)', hr);
    }
    await runQuery("INSERT INTO hostel_allocations (student_id, hostel_id, room_id, bed_number, allotted_date, fee_status, status) VALUES (1, 1, 1, 'B1', '2026-07-15', 'Paid', 'Active')");
    await runQuery("INSERT INTO hostel_allocations (student_id, hostel_id, room_id, bed_number, allotted_date, fee_status, status) VALUES (3, 1, 1, 'B2', '2026-07-15', 'Paid', 'Active')");
    await runQuery("INSERT INTO hostel_allocations (student_id, hostel_id, room_id, bed_number, allotted_date, fee_status, status) VALUES (2, 2, 4, 'G1', '2026-07-15', 'Paid', 'Active')");
    await runQuery("INSERT INTO hostel_complaints (student_id, hostel_id, room_id, category, description, status) VALUES (1, 1, 1, 'Electrical', 'Study lamp socket needs replacement', 'Open')");

    // 17. Transport Buses, Routes & Stops
    await runQuery("INSERT INTO buses (bus_number, vehicle_number, vehicle_type, capacity, driver_name, driver_phone, driver_license, insurance_expiry, last_maintenance_date, status) VALUES ('TKCET-01', 'TN-09-TK-1001', 'AC Coach', 50, 'Murugan S.', '9840500001', 'TN09-201500441', '2027-06-30', '2026-10-15', 'Active')");
    await runQuery("INSERT INTO buses (bus_number, vehicle_number, vehicle_type, capacity, driver_name, driver_phone, driver_license, insurance_expiry, last_maintenance_date, status) VALUES ('TKCET-02', 'TN-09-TK-1002', 'Standard Bus', 55, 'Selvam K.', '9840500002', 'TN09-201600812', '2027-04-20', '2026-11-01', 'Active')");
    await runQuery("INSERT INTO routes (route_number, route_name, bus_id, start_point, end_point, departure_time, monthly_fee) VALUES ('R-01', 'Adyar - Guindy - TKCET Campus', 1, 'Adyar Depot', 'TKCET Main Gate', '07:15', 2200)");
    await runQuery("INSERT INTO routes (route_number, route_name, bus_id, start_point, end_point, departure_time, monthly_fee) VALUES ('R-02', 'Anna Nagar - Koyambedu - TKCET Campus', 2, 'Anna Nagar Tower', 'TKCET Main Gate', '07:10', 2000)");
    await runQuery("INSERT INTO bus_stops (route_id, stop_name, stop_order, pickup_time, drop_time) VALUES (1, 'Adyar Signal', 1, '07:15', '17:45')");
    await runQuery("INSERT INTO bus_stops (route_id, stop_name, stop_order, pickup_time, drop_time) VALUES (1, 'Guindy Kathipara', 2, '07:35', '17:20')");
    await runQuery("INSERT INTO bus_stops (route_id, stop_name, stop_order, pickup_time, drop_time) VALUES (2, 'Anna Nagar Roundtana', 1, '07:10', '17:50')");
    await runQuery("INSERT INTO transport_assignments (route_id, stop_id, user_id, assignee_type, fee_status) VALUES (2, 3, ?, 'Student', 'Paid')", [stu1User.user_id]);

    // 18. Sports
    const sportsList = [
      ['Cricket', 'Outdoor', 'Coach Parthiban', 'TKCET Cricket Ground'],
      ['Football', 'Outdoor', 'Coach Dinesh', 'TKCET Turf Arena'],
      ['Basketball', 'Court', 'Coach Raghav', 'Indoor Court A'],
      ['Volleyball', 'Outdoor', 'Coach Mahesh', 'Volleyball Court 1'],
      ['Badminton', 'Indoor', 'Coach Sindhu R.', 'Indoor Sports Complex'],
      ['Athletics', 'Track & Field', 'Coach Velu', '400m Synthetic Track'],
    ];
    for (const sp of sportsList) {
      await runQuery('INSERT INTO sports (name, category, coach_name, venue) VALUES (?, ?, ?, ?)', sp);
    }
    await runQuery("INSERT INTO teams (sport_id, name, captain_student_id, academic_year_id) VALUES (1, 'TKCET Strikers XI', 1, 2)");
    await runQuery("INSERT INTO teams (sport_id, name, captain_student_id, academic_year_id) VALUES (3, 'TKCET Hoop Stars', 4, 2)");
    await runQuery("INSERT INTO team_players (team_id, student_id, position, jersey_number, attendance_count, status) VALUES (1, 1, 'All-Rounder', 7, 14, 'Approved')");
    await runQuery("INSERT INTO team_players (team_id, student_id, position, jersey_number, attendance_count, status) VALUES (1, 3, 'Bowler', 18, 12, 'Approved')");
    await runQuery("INSERT INTO team_players (team_id, student_id, position, jersey_number, attendance_count, status) VALUES (2, 4, 'Point Guard', 11, 0, 'Pending')");
    await runQuery("INSERT INTO tournaments (sport_id, title, match_date, venue, opponent, result, achievement) VALUES (1, 'Anna University Zone T20 Cup', '2026-12-12', 'TKCET Cricket Ground', 'CIT XI', 'Upcoming', 'Defending Champions')");
    await runQuery("INSERT INTO sports_equipment (sport_id, item_name, quantity, available_quantity, condition_status) VALUES (1, 'English Willow Cricket Bat', 12, 10, 'Good')");
    await runQuery("INSERT INTO sports_equipment (sport_id, item_name, quantity, available_quantity, condition_status) VALUES (3, 'Spalding Match Basketball', 10, 9, 'Excellent')");

    // 19. Placements
    await runQuery("INSERT INTO companies (name, industry, website, hr_name, hr_email, hr_phone, location) VALUES ('Zoho Corporation', 'Enterprise SaaS', 'https://zoho.com', 'Divya Bharathi', 'campus@zohocorp.com', '044-67447000', 'Chennai')");
    await runQuery("INSERT INTO companies (name, industry, website, hr_name, hr_email, hr_phone, location) VALUES ('TCS Digital', 'IT Services & Consulting', 'https://tcs.com', 'Sandeep Kulkarni', 'talent@tcs.com', '080-28520261', 'Chennai / Bengaluru')");
    await runQuery("INSERT INTO companies (name, industry, website, hr_name, hr_email, hr_phone, location) VALUES ('Qualcomm India', 'Semiconductors & Telecom', 'https://qualcomm.com', 'Neha Gupta', 'university@qualcomm.com', '040-66950000', 'Hyderabad')");

    await runQuery("INSERT INTO jobs (company_id, title, package_lpa, min_cgpa, eligible_departments, required_skills, drive_date, deadline, location, description, status) VALUES (1, 'Member Technical Staff (Software)', 10.5, 7.0, 'CSE,IT,AIDS', 'Java, React, SQL, Data Structures', '2026-12-10', '2026-12-03', 'Chennai', 'Full-stack product engineering role', 'Open')");
    await runQuery("INSERT INTO jobs (company_id, title, package_lpa, min_cgpa, eligible_departments, required_skills, drive_date, deadline, location, description, status) VALUES (2, 'Systems Engineer Digital', 7.2, 6.5, 'All', 'Python, Java, Cloud Fundamentals', '2026-12-18', '2026-12-10', 'Chennai / Bengaluru', 'Enterprise cloud & digital transformation', 'Open')");
    await runQuery("INSERT INTO jobs (company_id, title, package_lpa, min_cgpa, eligible_departments, required_skills, drive_date, deadline, location, description, status) VALUES (3, 'Embedded Firmware Engineer', 14.2, 7.5, 'ECE,EEE,CSE', 'C, Embedded Linux, RTOS, Microcontrollers', '2026-11-20', '2026-11-12', 'Hyderabad', 'Next-gen 5G & Edge AI chipset firmware', 'Completed')");

    await runQuery("INSERT INTO placement_applications (job_id, student_id, aptitude_score, interview_round, status) VALUES (1, 1, 88, 'Technical Round 1', 'Shortlisted')");
    await runQuery("INSERT INTO placement_applications (job_id, student_id, aptitude_score, interview_round, status, offer_package_lpa, offer_letter_ref) VALUES (3, 35, 92, 'HR Round', 'Selected', 14.2, 'QCOM-TKCET-2026-019')");
    await runQuery("INSERT INTO placement_applications (job_id, student_id, aptitude_score, interview_round, status, offer_package_lpa, offer_letter_ref) VALUES (3, 36, 89, 'HR Round', 'Offer Accepted', 14.2, 'QCOM-TKCET-2026-022')");

    // 20. Events & Announcements
    await runQuery("INSERT INTO events (title, category, description, event_date, start_time, venue, audience, max_participants, created_by) VALUES ('TKCET InnovateX 2026 Hackathon', 'Technical', '24-hour national level AI & Engineering hackathon hosted at TK College of Engineering and Technology', '2026-12-08', '09:00', 'TKCET Main Auditorium & Innovation Lab', 'All', 200, 1)");
    await runQuery("INSERT INTO events (title, category, description, event_date, start_time, venue, audience, max_participants, created_by) VALUES ('Annual Techno-Cultural Fest', 'Cultural', 'Engineering expo, robotics challenge, music and cultural showcase', '2026-12-20', '16:00', 'Open Air Amphitheatre', 'All', 500, 1)");
    await runQuery("INSERT INTO event_registrations (event_id, user_id) VALUES (1, ?)", [stu1User.user_id]);

    await runQuery("INSERT INTO announcements (title, description, category, publish_date, audience, published_by) VALUES ('End Semester Examination Schedule Released by COE', 'Mr. D. Praveen (Controller of Examinations) has published the Dec 2026 End Semester timetable. Verify hall tickets before Dec 1.', 'Exam Notice', '2026-11-24', 'All', 1)");
    await runQuery("INSERT INTO announcements (title, description, category, publish_date, audience, published_by) VALUES ('Zoho Campus Placement Drive — TPO Notice', 'Mr. K. Arun (Training & Placement Officer) invites eligible CSE, IT & AIDS students to apply before Dec 3.', 'Placement', '2026-11-25', 'Student', 1)");
    await runQuery("INSERT INTO announcements (title, description, category, publish_date, audience, published_by) VALUES ('Research & Innovation Seed Grant 2026-27', 'Dr. N. Priya (Dean – Research & Innovation) invites faculty R&D grant proposals across all 7 engineering departments by Dec 15.', 'Academic', '2026-11-26', 'Faculty', 1)");

    // 21. Payroll (Nov 2026)
    const allStaff = await queryAll('SELECT id, employee_id, basic_salary, allowances, deductions FROM staff');
    for (const st of allStaff) {
      const bonus = st.id <= 7 ? 3000 : 2000;
      const gross = st.basic_salary + st.allowances + bonus;
      const tax = Number((gross * 0.1).toFixed(2));
      const net = Number((gross - st.deductions - tax).toFixed(2));
      const isPaid = st.id <= 16;
      await runQuery(
        `INSERT INTO payroll (staff_id, pay_month, basic_salary, allowances, bonuses, deductions, tax_amount, leave_deduction, gross_salary, net_salary, payment_status, approval_status, paid_date, payslip_number, processed_by)
         VALUES (?, '2026-11', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 1)`,
        [st.id, st.basic_salary, st.allowances, bonus, st.deductions, tax, gross, net, isPaid ? 'Paid' : 'Pending', isPaid ? 'Paid' : 'Pending Finance', isPaid ? '2026-11-25' : null, `TKCET-PAY-2611-${st.employee_id}`]
      );
    }

    // 22. Certificates
    await runQuery("INSERT INTO certificates (serial_number, verification_code, certificate_type, holder_type, student_id, purpose, issue_date, issued_by, status) VALUES ('CERT-2026-0001', 'TKCET-VER-9A41F', 'Bonafide Certificate', 'Student', 1, 'Passport Renewal Application', '2026-11-18', 1, 'Issued')");
    await runQuery("INSERT INTO certificates (serial_number, verification_code, certificate_type, holder_type, student_id, purpose, issue_date, issued_by, status) VALUES ('CERT-2026-0002', 'TKCET-VER-7B29C', 'Study Certificate', 'Student', 2, 'Education Loan Bank Verification', '2026-11-20', 1, 'Issued')");

    // 23. Timetables (Full Mon-Sat slots for CSE Sem 3 Sec A so Attendance auto-allocates periods)
    const ttEntries = [
      ['Monday', 1, '09:00', '09:55', 0, 1, 1, 1],
      ['Monday', 2, '10:00', '10:55', 0, 2, 8, 1],
      ['Monday', 3, '10:55', '11:15', 1, null, null, null],
      ['Monday', 4, '11:15', '12:10', 0, 3, 13, 1],
      ['Tuesday', 1, '09:00', '09:55', 0, 2, 8, 1],
      ['Tuesday', 2, '10:00', '10:55', 0, 4, 1, 9],
      ['Tuesday', 3, '11:15', '12:10', 0, 3, 13, 1],
      ['Wednesday', 1, '09:00', '09:55', 0, 1, 1, 1],
      ['Wednesday', 2, '10:00', '10:55', 0, 3, 13, 1],
      ['Wednesday', 3, '11:15', '12:10', 0, 2, 8, 1],
      ['Thursday', 1, '09:00', '09:55', 0, 1, 1, 1],
      ['Thursday', 2, '10:00', '10:55', 0, 4, 1, 9],
      ['Thursday', 3, '11:15', '12:10', 0, 3, 13, 1],
      ['Friday', 1, '09:00', '09:55', 0, 1, 1, 1],
      ['Friday', 2, '10:00', '10:55', 0, 2, 8, 1],
      ['Saturday', 1, '09:00', '09:55', 0, 3, 13, 1],
      ['Saturday', 2, '10:00', '10:55', 0, 1, 1, 1],
    ];
    for (const t of ttEntries) {
      await runQuery(
        'INSERT INTO timetables (department_id, course_id, semester_number, section_id, day_of_week, period_number, start_time, end_time, is_break, subject_id, staff_id, classroom_id) VALUES (1, 1, 3, 1, ?, ?, ?, ?, ?, ?, ?, ?)',
        t
      );
    }

    // 24. Assignments & Submissions
    await runQuery("INSERT INTO assignments (title, subject_id, section_id, faculty_staff_id, description, deadline, max_marks) VALUES ('Binary Search Trees & AVL Rotations', 1, 1, 1, 'Implement AVL tree insertion, deletion, and traversal in C++/Java with complexity analysis.', '2026-12-02 23:59:00', 20)");
    await runQuery("INSERT INTO assignments (title, subject_id, section_id, faculty_staff_id, description, deadline, max_marks) VALUES ('ER Diagram & 3NF Normalization Case Study', 2, 1, 8, 'Design a normalized relational schema for an Online Hospital Management System.', '2026-12-06 23:59:00', 20)");
    await runQuery("INSERT INTO submissions (assignment_id, student_id, submission_text, is_late, marks_obtained, feedback, status) VALUES (1, 1, 'Implemented balanced AVL rotations with O(log n) worst-case lookup.', 0, 18, 'Excellent analysis and clean code structure.', 'Evaluated')");
    await runQuery("INSERT INTO submissions (assignment_id, student_id, submission_text, is_late, status) VALUES (1, 2, 'Submitted AVL rotation implementation and test cases.', 0, 'Submitted')");

    // 25. Notifications & Audit Logs
    await runQuery("INSERT INTO notifications (user_id, role_target, title, message, category, link) VALUES (NULL, 'All', 'Welcome to TKCET CampusConnect', 'TK College of Engineering and Technology — Innovate Today, Lead Tomorrow.', 'General', '/events')");
    await runQuery("INSERT INTO notifications (user_id, role_target, title, message, category, link) VALUES (?, 'Student', 'Library Book Due Soon', 'Introduction to Algorithms is due on 2026-11-29.', 'Library', '/library')", [stu1User.user_id]);
    await runQuery("INSERT INTO notifications (user_id, role_target, title, message, category, link) VALUES (1, 'Admin', 'Pending Admission Reviews', 'Applications awaiting review by Mrs. S. Revathi (Admission Officer).', 'Admissions', '/admissions')");

    // 26. Core Management Trustees, Finance Controller & Parent Portal Account (added after core seeded IDs to keep IDs deterministic)
    const fcUserRes = await runQuery(
      'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation) VALUES (?, ?, ?, ?, 3, ?)',
      ['stf009', 'controller.finance@tkcet.edu.in', hash, 'Mrs. L. Sundari', 'Finance Controller']
    );
    await runQuery(
      `INSERT INTO staff (user_id, employee_id, full_name, email, phone, address, department_id, staff_category, designation, qualification, experience_years, joining_date, basic_salary, allowances, deductions, status)
       VALUES (?, 'STF009', 'Mrs. L. Sundari', 'controller.finance@tkcet.edu.in', '9840200009', 'TKCET Administration Block, Chennai', NULL, 'Non-Teaching', 'Finance Controller', 'M.Com, FCA', 16, '2013-04-01', 92000, 18000, 3800, 'Active')`,
      [fcUserRes.lastInsertRowid]
    );

    const trustees = [
      ['chairman', 'chairman@tkcet.edu.in', 'Dr. R. Krishnamurthy', 'Chairman'],
      ['vicechairman', 'vicechairman@tkcet.edu.in', 'Mr. S. Rajendran', 'Vice Chairman'],
      ['secretary', 'secretary@tkcet.edu.in', 'Dr. K. Venkatesh', 'Secretary'],
      ['md', 'md@tkcet.edu.in', 'Mr. M. Aravind', 'Managing Director'],
      ['treasurer', 'treasurer@tkcet.edu.in', 'Mr. V. Balasubramanian', 'Treasurer'],
    ];
    for (const [uname, email, fullName, desig] of trustees) {
      await runQuery(
        'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation) VALUES (?, ?, ?, ?, 6, ?)',
        [uname, email, hash, fullName, desig]
      );
    }

    const parentUser = await runQuery(
      'INSERT INTO users (username, email, password_hash, full_name, role_id, staff_designation) VALUES (?, ?, ?, ?, 5, ?)',
      ['parent', 'parent@campusconnect.edu', hash, 'Mr. Rajesh Sharma (Parent)', 'Parent / Guardian']
    );
    await runQuery(
      'INSERT INTO student_guardians (parent_user_id, student_id, relationship, is_primary) VALUES (?, 1, ?, 1)',
      [parentUser.lastInsertRowid, 'Father']
    );

    // Seed sample Payroll (Pending Finance for STF009 so approval tests have an unapproved row)
    await runQuery(
      `INSERT INTO payroll (staff_id, pay_month, basic_salary, allowances, bonuses, deductions, tax_amount, leave_deduction, gross_salary, net_salary, payment_status, approval_status, payslip_number, processed_by)
       VALUES ((SELECT id FROM staff WHERE employee_id = 'STF009'), '2026-11', 92000, 18000, 2000, 3800, 11200, 0, 112000, 97000, 'Pending', 'Pending Finance', 'TKCET-PAY-2611-STF009', 1)`
    );

    // 27. Procurement, Budgets, Assets & HR Recruitment Demo Records
    const v1 = await runQuery(
      "INSERT INTO vendors (vendor_code, name, category, gstin, contact_person, email, phone, address) VALUES ('VND-001', 'TechSpark Scientific Systems Pvt Ltd', 'Lab Equipment & Computing', '33AABCT1234F1Z5', 'Mr. R. Karthik', 'sales@techspark.in', '9840991100', 'Guindy Industrial Estate, Chennai')"
    );
    await runQuery("INSERT INTO vendors (vendor_code, name, category, gstin, contact_person, email, phone, address) VALUES ('VND-002', 'Apex Campus Infra & Furniture Co.', 'Furniture & Civil Infrastructure', '33AAACA5678G1Z2', 'Mrs. M. Revathi', 'orders@apexinfra.in', '9840992200', 'Ambattur, Chennai')");

    await runQuery("INSERT INTO department_budgets (department_id, fiscal_year, category, allocated_amount, spent_amount, status, proposed_by, approved_by, approved_at) VALUES (1, '2026-2027', 'AI & Computing Lab Capex', 1500000, 420000, 'Approved', 2, 1, datetime('now'))");
    await runQuery("INSERT INTO department_budgets (department_id, fiscal_year, category, allocated_amount, spent_amount, status, proposed_by) VALUES (4, '2026-2027', 'VLSI Test Equipment', 950000, 0, 'Pending Approval', 5)");

    const pr1 = await runQuery(
      "INSERT INTO purchase_requests (pr_number, department_id, title, item_details, quantity, estimated_amount, justification, status, requested_by, finance_approved_by, finance_approved_at, final_approved_by, final_approved_at) VALUES ('PR-2026-0001', 1, 'CUDA GPU Workstation Upgrade', 'Dual RTX Academic Compute Nodes for AI Lab', 4, 420000, 'Semester 5 Deep Learning Lab expansion', 'Ordered', 2, ?, datetime('now'), 1, datetime('now'))",
      [fcUserRes.lastInsertRowid]
    );
    await runQuery(
      "INSERT INTO purchase_requests (pr_number, department_id, title, item_details, quantity, estimated_amount, justification, status, requested_by) VALUES ('PR-2026-0002', 4, 'Digital Storage Oscilloscopes 200MHz', '4-Channel Lab Oscilloscopes for ECE Lab', 10, 280000, 'NAAC lab modernization requirement', 'Pending Finance', 5)"
    );

    const po1 = await runQuery(
      "INSERT INTO purchase_orders (po_number, pr_id, vendor_id, quotation_ref, quoted_amount, expected_delivery_date, status, issued_by) VALUES ('PO-2026-0001', ?, ?, 'QTN-TS-2026-88', 418000, '2026-12-15', 'Goods Received', 1)",
      [pr1.lastInsertRowid, v1.lastInsertRowid]
    );
    await runQuery(
      "INSERT INTO vendor_invoices (invoice_number, po_id, vendor_id, invoice_amount, invoice_date, payment_status, submitted_by) VALUES ('INV-TS-9042', ?, ?, 418000, '2026-11-26', 'Pending Verification', 1)",
      [po1.lastInsertRowid, v1.lastInsertRowid]
    );

    await runQuery("INSERT INTO campus_assets (asset_tag, name, category, department_id, location, purchase_date, purchase_cost, condition_status, po_id) VALUES ('TKCET-AST-0001', 'AI Compute Workstation Node #1', 'Computing Hardware', 1, 'LAB-CS1', '2026-11-24', 104500, 'Good', ?)", [po1.lastInsertRowid]);
    await runQuery("INSERT INTO campus_assets (asset_tag, name, category, department_id, location, purchase_date, purchase_cost, condition_status) VALUES ('TKCET-AST-0002', 'Smart Interactive Classroom Board', 'AV Equipment', 2, 'LH-103', '2026-08-12', 85000, 'Good')");

    const jr1 = await runQuery(
      "INSERT INTO job_requisitions (req_number, title, department_id, staff_category, vacancies, salary_band, justification, status, requested_by, approved_by, approved_at) VALUES ('REQ-2026-0001', 'Associate Professor – AI & ML', 3, 'Faculty', 2, '₹85,000 - ₹1,05,000', 'Growing AI&DS intake requiring specialized Ph.D. faculty', 'Open', 4, 1, datetime('now'))"
    );
    await runQuery(
      "INSERT INTO job_applicants (requisition_id, full_name, email, phone, qualification, experience_years, stage, interview_notes) VALUES (?, 'Dr. K. Vignesh', 'vignesh.ml@example.edu', '9840881122', 'Ph.D. Deep Learning', 8, 'Interview', 'Strong publication record in IEEE TNNLS')",
      [jr1.lastInsertRowid]
    );
    await runQuery(
      "INSERT INTO fee_concessions (student_fee_id, student_id, concession_type, amount, reason, status, requested_by) VALUES (1, 1, 'Merit Scholarship Adjustment', 5000, 'Top 5 rank holder in CSE Sem 2', 'Pending Approval', 1)"
    );

    // 28. Dean – Research & Innovation + Dean – Student Affairs Sample Records
    await runQuery(
      "INSERT INTO research_projects (project_code, title, project_type, department_id, principal_investigator_staff_id, funding_agency, grant_amount, status) VALUES ('RND-2026-001', 'Edge AI Microgrid Fault Forecasting', 'Sponsored Grant', 1, 1, 'DST-SERB India', 1850000, 'Sanctioned')"
    );
    await runQuery(
      "INSERT INTO research_projects (project_code, title, project_type, department_id, principal_investigator_staff_id, funding_agency, grant_amount, status) VALUES ('RND-2026-002', 'Low-Power RISC-V Neural Accelerator', 'Patent', 4, 4, 'Indian Patent Office', 450000, 'Submitted')"
    );
    await runQuery(
      "INSERT INTO student_grievances (ticket_number, student_id, category, subject, description, severity, status) VALUES ('GRV-2026-0001', 1, 'Campus Facilities', 'Late evening library reading hall extension', 'Request extending central reading hall timing until 9:00 PM during end semester prep.', 'Normal', 'Open')"
    );
    await runQuery(
      "INSERT INTO student_grievances (ticket_number, student_id, category, subject, description, severity, status, resolution_notes, resolved_at) VALUES ('GRV-2026-0002', 3, 'Hostel & Mess', 'Solar heater maintenance in Hostel A', 'Hot water valve serviced and restored in Wing 2.', 'Low', 'Resolved', 'Verified by Hostel Engineer.', datetime('now'))"
    );

    await runQuery("INSERT INTO audit_logs (user_id, username, action, module, entity_id, details) VALUES (1, 'admin', 'SEED_TKCET', 'System', '1', 'Seeded TK College of Engineering and Technology (7 depts, 14 faculty, 9 officers, 5 trustees, parent portal, procurement, recruitment & 50 students)')");
  });

  console.log('[seed] TKCET CampusConnect CCMS database seeded successfully.');
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const force = process.argv.includes('--force');
  seedDatabase({ force })
    .then(() => {
      if (env.nodeEnv !== 'test') process.exit(0);
    })
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}
