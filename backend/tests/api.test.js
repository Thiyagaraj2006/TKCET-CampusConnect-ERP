import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccms-test-'));
const tempDbPath = path.join(tempDir, 'test.sqlite');
process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'sqlite';
process.env.SQLITE_PATH = tempDbPath;

let closeDb;
let server;
let baseUrl;
let adminToken;
let facultyToken;
let studentToken;

async function req(urlPath, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, data: json, headers: res.headers };
}

describe('CampusConnect CCMS API Integration Suite', () => {
  before(async () => {
    const { createApp } = await import('../src/app.js');
    const { runMigrations } = await import('../src/db/migrate.js');
    const { seedDatabase } = await import('../src/db/seed.js');
    ({ closeDb } = await import('../src/db/connection.js'));

    await runMigrations();
    await seedDatabase({ force: true });
    const app = createApp();
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await closeDb();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('health endpoint responds ok', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('authenticates Admin, Faculty, and Student accounts', async () => {
    const a = await req('/api/auth/login', { method: 'POST', body: { identifier: 'admin', password: 'Campus@123' } });
    assert.equal(a.status, 200);
    adminToken = a.data.token;

    const f = await req('/api/auth/login', { method: 'POST', body: { identifier: 'faculty', password: 'Campus@123' } });
    assert.equal(f.status, 200);
    facultyToken = f.data.token;

    const s = await req('/api/auth/login', { method: 'POST', body: { identifier: 'student', password: 'Campus@123' } });
    assert.equal(s.status, 200);
    studentToken = s.data.token;
  });

  it('enforces RBAC: student cannot access other student or payroll', async () => {
    const other = await req('/api/students/2', { token: studentToken });
    assert.equal(other.status, 403);

    const payroll = await req('/api/payroll', { token: studentToken });
    assert.equal(payroll.status, 403);
  });

  it('enforces department-wise RBAC for HODs and department filtering for Admin', async () => {
    // CSE HOD (facultyToken) only sees CSE students even if ?department_id=2 (IT) is requested
    const cseList = await req('/api/students?department_id=2&limit=50', { token: facultyToken });
    assert.equal(cseList.status, 200);
    assert.ok(cseList.data.data.length > 0);
    assert.ok(cseList.data.data.every((s) => s.department_code === 'CSE'));

    // CSE HOD cannot read an IT student's profile directly (student 23 is IT)
    const crossDept = await req('/api/students/23', { token: facultyToken });
    assert.equal(crossDept.status, 403);

    // CSE HOD cannot mark attendance for IT subject (subject 6 is IT301)
    const crossAtt = await req('/api/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: { attendance_date: '2026-11-26', subject_id: 6, section_id: 3, entries: [{ student_id: 23, status: 'Present' }] },
    });
    assert.equal(crossAtt.status, 403);

    // Admin can filter dashboard by specific department_id=1 (CSE)
    const adminDeptDash = await req('/api/dashboard/summary?department_id=1', { token: adminToken });
    assert.equal(adminDeptDash.status, 200);
    assert.equal(adminDeptDash.data.departmentScope.departmentId, 1);
    assert.equal(adminDeptDash.data.kpis.totalDepartments, 1);

    // Officer & HOD payroll RBAC: Finance Officer & HOD can access dept payroll; non-HOD faculty gets 403
    const fin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'accounts.staff@campusconnect.edu', password: 'Campus@123' } });
    assert.equal(fin.status, 200);
    const finPayroll = await req('/api/reports/payroll', { token: fin.data.token });
    assert.equal(finPayroll.status, 200);

    const hodPayroll = await req('/api/payroll/dept-report', { token: facultyToken });
    assert.equal(hodPayroll.status, 200);
    assert.ok(hodPayroll.data.data.every((p) => p.department_code === 'CSE'));

    const admStaff = await req('/api/auth/login', { method: 'POST', body: { identifier: 'staff@campusconnect.edu', password: 'Campus@123' } });
    assert.equal(admStaff.status, 200);
    const admPayrollReport = await req('/api/reports/payroll', { token: admStaff.data.token });
    assert.equal(admPayrollReport.status, 403);
  });

  it('enforces HOD staff, leave, timetable, assignment, exam, transport, sports & placement scopes', async () => {
    // 1. Staff & Faculty list scoped to HOD dept (CSE) + 2-day attendance window + 2-stage leave workflow
    const hodStaff = await req('/api/staff', { token: facultyToken });
    assert.equal(hodStaff.status, 200);
    assert.ok(hodStaff.data.data.every((s) => s.department_id === 1));

    const now = new Date();
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todayStr = fmt(now);
    const yesterdayStr = fmt(new Date(now.getTime() - 86400000));

    // Only HOD can mark staff attendance (Admin & Staff blocked)
    const adminStaffAtt = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: adminToken,
      body: { date: todayStr, records: [{ staff_id: 13, status: 'Present' }] },
    });
    assert.equal(adminStaffAtt.status, 403);

    const oldAtt = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: { date: '2026-10-01', records: [{ staff_id: 1, status: 'Present' }] },
    });
    assert.equal(oldAtt.status, 403);

    const todayAtt = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: { date: todayStr, records: [{ staff_id: 13, status: 'Present' }] },
    });
    assert.equal(todayAtt.status, 200);

    const yestStaffAtt = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: { date: yesterdayStr, records: [{ staff_id: 13, status: 'Present' }] },
    });
    assert.equal(yestStaffAtt.status, 200);

    const crossStaffAtt = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: { date: todayStr, records: [{ staff_id: 2, status: 'Present' }] },
    });
    assert.equal(crossStaffAtt.status, 403);

    // Leave 1 belongs to staff_id 13 (CSE non-HOD, Pending HOD); Principal/Admin cannot bypass HOD
    const adminLeavesBefore = await req('/api/staff/leaves/list', { token: adminToken });
    assert.equal(adminLeavesBefore.status, 200);
    assert.ok(!adminLeavesBefore.data.data.some((l) => l.id === 1));

    const bypassHod = await req('/api/staff/leaves/1', { method: 'PATCH', token: adminToken, body: { status: 'Approved' } });
    assert.equal(bypassHod.status, 403);

    // Leave 2 belongs to staff_id 3 (AIDS HOD, Pending Principal); CSE HOD cannot approve AIDS leave
    const crossLeave = await req('/api/staff/leaves/2', { method: 'PATCH', token: facultyToken, body: { status: 'Approved' } });
    assert.equal(crossLeave.status, 403);

    // CSE HOD approves leave 1 -> Pending Principal -> Principal gives final Approval
    const hodApproveLeave = await req('/api/staff/leaves/1', { method: 'PATCH', token: facultyToken, body: { status: 'Approved' } });
    assert.equal(hodApproveLeave.status, 200);
    assert.equal(hodApproveLeave.data.status, 'Pending Principal');

    const principalApprove = await req('/api/staff/leaves/1', { method: 'PATCH', token: adminToken, body: { status: 'Approved' } });
    assert.equal(principalApprove.status, 200);
    assert.equal(principalApprove.data.status, 'Approved');

    // 1b. Courses, Subjects & Curriculum: HOD manipulates allocations, sections & classrooms for own dept only
    const crossSection = await req('/api/academics/sections', {
      method: 'POST',
      token: facultyToken,
      body: { course_id: 2, semester_number: 3, name: 'Z', capacity: 60 },
    });
    assert.equal(crossSection.status, 403);

    const ownSection = await req('/api/academics/sections', {
      method: 'POST',
      token: facultyToken,
      body: { course_id: 1, semester_number: 3, name: 'Z', room_number: 'LH-199', capacity: 55 },
    });
    assert.equal(ownSection.status, 201);
    await req('/api/academics/sections/' + ownSection.data.section.id, { method: 'DELETE', token: facultyToken });

    const crossRoom = await req('/api/academics/classrooms', {
      method: 'POST',
      token: facultyToken,
      body: { room_number: 'IT-999', building: 'IT Block', capacity: 60, department_id: 2 },
    });
    assert.equal(crossRoom.status, 403);

    const ownRoom = await req('/api/academics/classrooms', {
      method: 'POST',
      token: facultyToken,
      body: { room_number: 'CSE-999', building: 'Academic Block A', capacity: 60, department_id: 1 },
    });
    assert.equal(ownRoom.status, 201);
    await req('/api/academics/classrooms/' + ownRoom.data.classroom.id, { method: 'DELETE', token: facultyToken });

    const crossAlloc = await req('/api/academics/allocations', {
      method: 'POST',
      token: facultyToken,
      body: { staff_id: 2, subject_id: 6, section_id: 3 },
    });
    assert.equal(crossAlloc.status, 403);

    const ownAlloc = await req('/api/academics/allocations', {
      method: 'POST',
      token: facultyToken,
      body: { staff_id: 13, subject_id: 2, section_id: 2 },
    });
    assert.equal(ownAlloc.status, 201);
    await req('/api/academics/allocations/' + ownAlloc.data.id, { method: 'DELETE', token: facultyToken });

    // 2. Timetable & auto-allocated attendance slots: CSE HOD cannot add IT slot, can add/update CSE slot
    const crossTt = await req('/api/timetable', {
      method: 'POST',
      token: facultyToken,
      body: { department_id: 2, course_id: 2, semester_number: 3, section_id: 3, day_of_week: 'Saturday', period_number: 1, start_time: '09:00', end_time: '09:55', subject_id: 6, staff_id: 2, classroom_id: 3 },
    });
    assert.equal(crossTt.status, 403);

    const ownTt = await req('/api/timetable', {
      method: 'POST',
      token: facultyToken,
      body: { department_id: 1, course_id: 1, semester_number: 3, section_id: 1, day_of_week: 'Saturday', period_number: 6, start_time: '15:00', end_time: '15:55', subject_id: 1, staff_id: 1, classroom_id: 1 },
    });
    assert.equal(ownTt.status, 201);
    const updTt = await req('/api/timetable/' + ownTt.data.slot.id, {
      method: 'PUT',
      token: facultyToken,
      body: { start_time: '15:10', end_time: '16:05' },
    });
    assert.equal(updTt.status, 200);
    await req('/api/timetable/' + ownTt.data.slot.id, { method: 'DELETE', token: facultyToken });

    const attSlots = await req('/api/attendance/timetable-slots?date=2026-11-26&section_id=1', { token: facultyToken });
    assert.equal(attSlots.status, 200);
    assert.ok(Array.isArray(attSlots.data.slots) && attSlots.data.slots.length > 0);

    // 3. Assignments: only assigned subjects allowed
    const unauthAssign = await req('/api/assignments', {
      method: 'POST',
      token: facultyToken,
      body: { title: 'Test', subject_id: 2, section_id: 1, description: 'Not assigned to FAC001', deadline: '2026-12-20T23:59' },
    });
    assert.equal(unauthAssign.status, 403);

    // 4. Exams: HOD sees all subjects studied by dept students (including cross-dept IT301) & class-wise; non-HOD sees only assigned
    const subRep = await req('/api/exams/1/subject-reports', { token: facultyToken });
    assert.equal(subRep.status, 200);
    assert.equal(subRep.data.canViewAllDeptSubjects, true);
    assert.ok(subRep.data.departmentSubjects.some((s) => s.subject_code === 'IT301'));
    assert.ok(subRep.data.assignedSubjects.length > 0);
    assert.ok(subRep.data.classWiseReports.length > 0);

    const regFac = await req('/api/auth/login', { method: 'POST', body: { identifier: 'harish.cse@tkcet.edu.in', password: 'Campus@123' } });
    assert.equal(regFac.status, 200);
    const regRep = await req('/api/exams/1/subject-reports', { token: regFac.data.token });
    assert.equal(regRep.status, 200);
    assert.equal(regRep.data.canViewAllDeptSubjects, false);
    assert.equal(regRep.data.departmentSubjects.length, 0);
    assert.ok(regRep.data.assignedSubjects.length > 0 && regRep.data.assignedSubjects.every((s) => s.subject_code === 'CS303'));
    assert.ok(regRep.data.classWiseReports.every((c) => c.subject_code === 'CS303'));

    const unauthMarks = await req('/api/exams/1/marks', {
      method: 'POST',
      token: facultyToken,
      body: { subject_id: 2, entries: [{ student_id: 1, internal_marks: 35, external_marks: 50 }] },
    });
    assert.equal(unauthMarks.status, 403);

    // 5. Transport, Sports & Placements dept lists/reports
    const tr = await req('/api/transport/overview', { token: facultyToken });
    assert.equal(tr.status, 200);
    assert.ok(Array.isArray(tr.data.deptStudents));
    assert.ok(tr.data.deptStudents.every((s) => s.department_code === 'CSE'));

    const sp = await req('/api/sports/overview', { token: facultyToken });
    assert.equal(sp.status, 200);
    assert.ok(sp.data.deptSportsStudents.every((s) => s.department_code === 'CSE'));

    const pl = await req('/api/placements/overview', { token: facultyToken });
    assert.equal(pl.status, 200);
    assert.ok(pl.data.deptReport && pl.data.deptReport.summary);
  });

  it('returns seeded 50 students and admin dashboard metrics', async () => {
    const dash = await req('/api/dashboard/summary', { token: adminToken });
    assert.equal(dash.status, 200);
    assert.ok(dash.data.kpis.totalStudents >= 48);
    assert.ok(dash.data.kpis.totalFaculty >= 10);
    assert.ok(dash.data.kpis.totalStaff >= 5);
  });

  it('detects timetable faculty and classroom conflicts', async () => {
    const conflict = await req('/api/timetable', {
      method: 'POST',
      token: adminToken,
      body: {
        department_id: 1, course_id: 1, semester_number: 3, section_id: 1,
        day_of_week: 'Monday', period_number: 1, start_time: '09:00', end_time: '09:55',
        subject_id: 1, staff_id: 1, classroom_id: 1,
      },
    });
    assert.equal(conflict.status, 409);
  });

  it('generates PDF certificate and verifies certificate code', async () => {
    const pdf = await req('/api/certificates/1/pdf', { token: adminToken });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');

    const verify = await req('/api/certificates/verify/CERT-2026-0001');
    assert.equal(verify.status, 200);
    assert.equal(verify.data.valid, true);
  });

  it('exports reports to CSV and XLSX', async () => {
    const csv = await req('/api/reports/students/export?format=csv', { token: adminToken });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type'), /text\/csv/);
  });

  it('requires reason to update saved attendance and enforces 2-day attendance edit window', async () => {
    const now = new Date();
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todayStr = fmt(now);
    const yesterdayStr = fmt(new Date(now.getTime() - 86400000));

    const olderBlocked = await req('/api/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: {
        attendance_date: '2026-10-01',
        subject_id: 1,
        section_id: 1,
        period_number: 1,
        entries: [{ student_id: 1, status: 'Present' }],
      },
    });
    assert.equal(olderBlocked.status, 403);

    const missingReason = await req('/api/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: {
        attendance_date: todayStr,
        subject_id: 1,
        section_id: 1,
        period_number: 1,
        entries: [{ student_id: 1, status: 'Late' }],
      },
    });
    assert.equal(missingReason.status, 400);

    const withReason = await req('/api/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: {
        attendance_date: todayStr,
        subject_id: 1,
        section_id: 1,
        period_number: 1,
        edit_reason: 'Late bus arrival verified by HOD',
        entries: [{ student_id: 1, status: 'Present' }],
      },
    });
    assert.equal(withReason.status, 200);

    const yestWithReason = await req('/api/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: {
        attendance_date: yesterdayStr,
        subject_id: 1,
        section_id: 1,
        period_number: 1,
        edit_reason: 'Correction within yesterday window',
        entries: [{ student_id: 1, status: 'Present' }],
      },
    });
    assert.equal(yestWithReason.status, 200);
  });

  it('restricts End Semester (Semester) exam create, update, marks & publish exclusively to COE', async () => {
    const semPayload = {
      name: 'End Semester May 2027 (CSE)',
      exam_type: 'Semester',
      course_id: 1,
      semester_number: 4,
      start_date: '2027-05-05',
      end_date: '2027-05-20',
    };

    // Admin and HOD/Faculty cannot create, update, enter marks, or publish Semester exams
    assert.equal((await req('/api/exams', { method: 'POST', token: adminToken, body: semPayload })).status, 403);
    assert.equal((await req('/api/exams', { method: 'POST', token: facultyToken, body: semPayload })).status, 403);
    assert.equal((await req('/api/exams/2', { method: 'PUT', token: adminToken, body: { name: 'Tampered' } })).status, 403);
    assert.equal((await req('/api/exams/2/schedule', { method: 'POST', token: adminToken, body: { subject_id: 1, exam_date: '2026-12-12', start_time: '09:30', end_time: '12:30', hall_name: 'Hall B' } })).status, 403);
    assert.equal((await req('/api/exams/2/marks', { method: 'POST', token: adminToken, body: { subject_id: 1, entries: [{ student_id: 1, internal_marks: 35, external_marks: 50 }] } })).status, 403);
    assert.equal((await req('/api/exams/2/marks', { method: 'POST', token: facultyToken, body: { subject_id: 1, entries: [{ student_id: 1, internal_marks: 35, external_marks: 50 }] } })).status, 403);
    assert.equal((await req('/api/exams/2/publish', { method: 'POST', token: adminToken })).status, 403);
    assert.equal((await req('/api/exams/2/publish', { method: 'POST', token: facultyToken })).status, 403);

    // Controller of Examinations (COE) can create, update, schedule, enter marks & publish Semester exams
    const coeLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'coe@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(coeLogin.status, 200);
    assert.equal(coeLogin.data.user.is_coe, true);
    const coeToken = coeLogin.data.token;

    const createdSem = await req('/api/exams', { method: 'POST', token: coeToken, body: semPayload });
    assert.equal(createdSem.status, 201);
    const newExamId = createdSem.data.exam.id;

    const updatedSem = await req(`/api/exams/${newExamId}`, {
      method: 'PUT',
      token: coeToken,
      body: { name: 'End Semester May 2027 (Updated by COE)' },
    });
    assert.equal(updatedSem.status, 200);
    assert.equal(updatedSem.data.exam.name, 'End Semester May 2027 (Updated by COE)');

    const coePub = await req('/api/exams/2/publish', { method: 'POST', token: coeToken });
    assert.equal(coePub.status, 200);
  });

  it('provides own-dept fees report and all-exam class-wise & subject-wise reports in Reports Center', async () => {
    // 1. HOD fees report scoped strictly to own dept (CSE) with financial summary
    const hodFees = await req('/api/reports/fees', { token: facultyToken });
    assert.equal(hodFees.status, 200);
    assert.ok(hodFees.data.data.length > 0);
    assert.ok(hodFees.data.data.every((r) => r.department === 'CSE'));
    assert.ok(hodFees.data.summary && typeof hodFees.data.summary.totalCollected === 'number');

    // Non-HOD faculty gets 403 on fees report
    const regFac = await req('/api/auth/login', { method: 'POST', body: { identifier: 'harish.cse@tkcet.edu.in', password: 'Campus@123' } });
    assert.equal((await req('/api/reports/fees', { token: regFac.data.token })).status, 403);

    // 2. Class-wise exam report across ALL exams (Internal + End Semester) for CSE HOD
    const hodClassRep = await req('/api/reports/exam_class_wise', { token: facultyToken });
    assert.equal(hodClassRep.status, 200);
    assert.ok(hodClassRep.data.data.every((r) => r.department === 'CSE'));
    const classExamNames = new Set(hodClassRep.data.data.map((r) => r.exam_name));
    assert.ok(classExamNames.size >= 2);

    // 3. Subject-wise exam report across ALL exams (includes cross-dept IT301 for CSE HOD, assigned-only for non-HOD)
    const hodSubRep = await req('/api/reports/exam_subject_wise', { token: facultyToken });
    assert.equal(hodSubRep.status, 200);
    assert.ok(hodSubRep.data.data.some((r) => r.subject_code === 'IT301'));
    const subExamNames = new Set(hodSubRep.data.data.map((r) => r.exam_name));
    assert.ok(subExamNames.size >= 2);

    const regSubRep = await req('/api/reports/exam_subject_wise', { token: regFac.data.token });
    assert.equal(regSubRep.status, 200);
    assert.ok(regSubRep.data.data.every((r) => r.subject_code === 'CS303'));
  });

  it('applies Principal-only rules for Courses, Staff Designations, Attendance, Assignments & Placements', async () => {
    const pLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'principal@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(pLogin.status, 200);
    assert.equal(pLogin.data.user.is_principal, true);
    const principalToken = pLogin.data.token;

    // 1. Create Course without department_id (dept filter removed for Principal)
    const pCourse = await req('/api/academics/courses', {
      method: 'POST',
      token: principalToken,
      body: { code: 'BE-TESTP', name: 'B.E. Robotics & Automation', degree_type: 'UG', total_semesters: 8 },
    });
    assert.equal(pCourse.status, 201);

    // 2. Faculty Allocations = Allocate Staff Designation (only Principal allowed)
    const nonHod = await req('/api/auth/login', { method: 'POST', body: { identifier: 'harish.cse@tkcet.edu.in', password: 'Campus@123' } });
    assert.equal((await req('/api/staff/13/designation', { method: 'PATCH', token: nonHod.data.token, body: { designation: 'Professor' } })).status, 403);
    assert.equal((await req('/api/staff/13/designation', { method: 'PATCH', token: facultyToken, body: { designation: 'Professor' } })).status, 403);
    const pDesig = await req('/api/staff/13/designation', {
      method: 'PATCH',
      token: principalToken,
      body: { designation: 'Associate Professor', department_id: 1 },
    });
    assert.equal(pDesig.status, 200);
    assert.equal(pDesig.data.staff.designation, 'Associate Professor');

    // 3. Attendance restrictions removed ONLY for Principal (old dates + update without reason allowed; slots visible)
    const pSlots = await req('/api/attendance/timetable-slots?date=2026-11-26&section_id=1', { token: principalToken });
    assert.equal(pSlots.status, 200);
    assert.ok(pSlots.data.slots.length > 0);

    const pOldAtt = await req('/api/attendance/mark', {
      method: 'POST',
      token: principalToken,
      body: { attendance_date: '2026-10-01', subject_id: 1, section_id: 1, period_number: 1, entries: [{ student_id: 1, status: 'Present' }] },
    });
    assert.equal(pOldAtt.status, 200);

    const pNoReason = await req('/api/attendance/mark', {
      method: 'POST',
      token: principalToken,
      body: { attendance_date: '2026-10-01', subject_id: 1, section_id: 1, period_number: 1, entries: [{ student_id: 1, status: 'Late' }] },
    });
    assert.equal(pNoReason.status, 200);

    // 4. Assignments disabled ONLY for Principal
    assert.equal((await req('/api/assignments', { token: principalToken })).status, 403);

    // 5. Placements dept-wise report covers all departments for Principal
    const pPlac = await req('/api/placements/overview', { token: principalToken });
    assert.equal(pPlac.status, 200);
    assert.ok(Array.isArray(pPlac.data.deptReport?.departmentWise) && pPlac.data.deptReport.departmentWise.length >= 7);
  });

  it('applies COE-only Examination schedule fields, Hall Tickets (single & whole dept), and COE Reports Center restrictions', async () => {
    const coeLogin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'coe@tkcet.edu.in', password: 'Campus@123' } });
    assert.equal(coeLogin.status, 200);
    const coeToken = coeLogin.data.token;

    // 1. Create Semester exam with full schedule details (subject_code, subject_name, exam_date, session, semester_number)
    const coeExam = await req('/api/exams', {
      method: 'POST',
      token: coeToken,
      body: {
        name: 'End Semester Nov 2027 (CSE)',
        exam_type: 'Semester',
        course_id: 1,
        semester_number: 5,
        start_date: '2027-11-10',
        end_date: '2027-11-24',
        schedules: [
          { subject_code: 'CS599', subject_name: 'Cloud Native Computing', exam_date: '2027-11-12', session: 'AN', semester_number: 5, hall_name: 'Exam Hall C' },
        ],
      },
    });
    assert.equal(coeExam.status, 201);
    assert.equal(coeExam.data.schedules.length, 1);
    assert.equal(coeExam.data.schedules[0].session, 'AN');

    // Admin can create Internal exam with complete schedule fields while Semester remains blocked
    const adminInternalExam = await req('/api/exams', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Internal Assessment II (CSE)',
        exam_type: 'Internal',
        course_id: 1,
        semester_number: 3,
        start_date: '2026-12-10',
        end_date: '2026-12-15',
        schedules: [
          { subject_code: 'CS301', subject_name: 'Data Structures & Algorithms', exam_date: '2026-12-11', session: 'FN', semester_number: 3 },
        ],
      },
    });
    assert.equal(adminInternalExam.status, 201);
    assert.equal(adminInternalExam.data.schedules.length, 1);
    assert.equal(adminInternalExam.data.schedules[0].session, 'FN');

    // 2. Certificates: COE can ONLY generate Hall Tickets (single student + whole dept)
    const nonHt = await req('/api/certificates', {
      method: 'POST',
      token: coeToken,
      body: { certificate_type: 'Bonafide Certificate', holder_type: 'Student', student_id: 1 },
    });
    assert.equal(nonHt.status, 403);

    const singleHt = await req('/api/certificates', {
      method: 'POST',
      token: coeToken,
      body: { certificate_type: 'Hall Ticket', holder_type: 'Student', student_id: 1, exam_id: 2, purpose: 'Sem 3 Hall Ticket' },
    });
    assert.equal(singleHt.status, 201);
    const singlePdf = await req(`/api/certificates/${singleHt.data.certificate.id}/pdf`, { token: coeToken });
    assert.equal(singlePdf.status, 200);
    assert.equal(singlePdf.headers.get('content-type'), 'application/pdf');

    const deptHt = await req('/api/certificates/hall-tickets/department', {
      method: 'POST',
      token: coeToken,
      body: { department_id: 2, exam_id: 2, purpose: 'IT Dept Hall Tickets' },
    });
    assert.equal(deptHt.status, 201);
    assert.equal(deptHt.data.count, 6);

    const deptPdf = await req('/api/certificates/hall-tickets/department/pdf?department_id=2&exam_id=2', { token: coeToken });
    assert.equal(deptPdf.status, 200);
    assert.equal(deptPdf.headers.get('content-type'), 'application/pdf');

    // 3. Reports Center: COE restricted strictly to 4 reports (attendance, exams, end_sem_subject_wise, end_sem_dept_wise)
    assert.equal((await req('/api/reports/students', { token: coeToken })).status, 403);
    assert.equal((await req('/api/reports/fees', { token: coeToken })).status, 403);
    assert.equal((await req('/api/reports/attendance', { token: coeToken })).status, 200);
    assert.equal((await req('/api/reports/exams', { token: coeToken })).status, 200);

    const endSub = await req('/api/reports/end_sem_subject_wise', { token: coeToken });
    assert.equal(endSub.status, 200);
    assert.ok(endSub.data.data.length > 0);

    const endDept = await req('/api/reports/end_sem_dept_wise', { token: coeToken });
    assert.equal(endDept.status, 200);
    assert.ok(endDept.data.data.length > 0);

    // 4. Assigned Subject student listing for COE: only students assigned/enrolled for that subject
    const cs501Students = await req('/api/exams/2/subject-students?subject_id=5', { token: coeToken });
    assert.equal(cs501Students.status, 200);
    assert.equal(cs501Students.data.students.length, 6);
    assert.ok(cs501Students.data.students.every((s) => s.department_code === 'CSE' && s.semester_number === 5));

    const ec301Students = await req('/api/exams/4/subject-students?subject_id=8', { token: coeToken });
    assert.equal(ec301Students.status, 200);
    assert.equal(ec301Students.data.students.length, 6);
    assert.ok(ec301Students.data.students.every((s) => s.department_code === 'ECE'));

    // Faculty/HOD gets only students in sections assigned to them (and 403 for unassigned subjects)
    const hodOwnSub = await req('/api/exams/1/subject-students?subject_id=5', { token: facultyToken });
    assert.equal(hodOwnSub.status, 200);
    assert.equal(hodOwnSub.data.students.length, 6);
    assert.ok(hodOwnSub.data.students.every((s) => s.semester_number === 5));

    const hodUnassigned = await req('/api/exams/1/subject-students?subject_id=2', { token: facultyToken });
    assert.equal(hodUnassigned.status, 403);
  });

  it('restricts Finance Officer Reports Center strictly to Finance options', async () => {
    const finLogin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'accounts.staff@campusconnect.edu', password: 'Campus@123' } });
    assert.equal(finLogin.status, 200);
    const finToken = finLogin.data.token;

    // Non-finance reports blocked for Finance Officer
    assert.equal((await req('/api/reports/students', { token: finToken })).status, 403);
    assert.equal((await req('/api/reports/attendance', { token: finToken })).status, 403);
    assert.equal((await req('/api/reports/exams', { token: finToken })).status, 403);

    // Finance reports allowed
    const finFees = await req('/api/reports/fees', { token: finToken });
    assert.equal(finFees.status, 200);
    assert.ok(finFees.data.summary && typeof finFees.data.summary.totalCollected === 'number');

    const finDeptFees = await req('/api/reports/dept_fees', { token: finToken });
    assert.equal(finDeptFees.status, 200);
    assert.ok(finDeptFees.data.data.length >= 7);

    const finPayments = await req('/api/reports/fee_payments', { token: finToken });
    assert.equal(finPayments.status, 200);
    assert.ok(finPayments.data.data.length > 0);

    assert.equal((await req('/api/reports/payroll', { token: finToken })).status, 200);

    // Finance Officer Fees & Finance management operations
    assert.equal((await req('/api/fees/summary', { token: finToken })).status, 200);
    const finStuFees = await req('/api/fees/student-fees?department_id=1', { token: finToken });
    assert.equal(finStuFees.status, 200);
    assert.ok(finStuFees.data.data.every((f) => f.department_code === 'CSE'));

    const assignedFee = await req('/api/fees/student-fees', {
      method: 'POST',
      token: finToken,
      body: { student_id: 1, fee_type: 'Exam Fee', title: 'Arrear Exam Fee', total_amount: 1500, discount_amount: 0, due_date: '2026-12-25' },
    });
    assert.equal(assignedFee.status, 201);
  });

  it('authenticates Dr. P. Rajan (Faculty - Physical Director) and grants Sports management access', async () => {
    const pdLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'rajan.pd@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(pdLogin.status, 200);
    assert.equal(pdLogin.data.user.full_name, 'Dr. P. Rajan');
    assert.equal(pdLogin.data.user.role, 'Faculty');
    assert.equal(pdLogin.data.user.staff_designation, 'Physical Director');
    const pdToken = pdLogin.data.token;

    const spOverview = await req('/api/sports/overview', { token: pdToken });
    assert.equal(spOverview.status, 200);
    assert.ok(spOverview.data.deptSportsStudents.length >= 2);

    const tourn = await req('/api/sports/tournaments', {
      method: 'POST',
      token: pdToken,
      body: { sport_id: 1, title: 'TKCET Inter-Dept Trophy', match_date: '2026-12-18', venue: 'TKCET Cricket Ground', opponent: 'MIT', result: 'Upcoming', achievement: '' },
    });
    assert.equal(tourn.status, 201);

    const updTourn = await req(`/api/sports/tournaments/${tourn.data.tournament.id}`, {
      method: 'PATCH',
      token: pdToken,
      body: { result: 'Won', achievement: 'Champions Trophy' },
    });
    assert.equal(updTourn.status, 200);
    assert.equal(updTourn.data.tournament.result, 'Won');

    const disc = await req('/api/sports/disciplines', {
      method: 'POST',
      token: pdToken,
      body: { name: 'Kabaddi', category: 'Outdoor', coach_name: 'Dr. P. Rajan', venue: 'TKCET Arena' },
    });
    assert.equal(disc.status, 201);

    const equip = await req('/api/sports/equipment', {
      method: 'POST',
      token: pdToken,
      body: { sport_id: disc.data.sport.id, item_name: 'Kabaddi Mat Set', quantity: 4 },
    });
    assert.equal(equip.status, 201);

    const beforeAtt = spOverview.data.deptSportsStudents.find((p) => p.id === 1)?.attendance_count ?? 14;
    const attInc = await req('/api/sports/players/1/attendance', { method: 'PATCH', token: pdToken, body: {} });
    assert.equal(attInc.status, 200);
    assert.equal(attInc.data.player.attendance_count, beforeAtt + 1);

    const eqIssue = await req('/api/sports/equipment/issue', {
      method: 'POST',
      token: pdToken,
      body: { equipment_id: 1, student_id: 1, quantity: 1 },
    });
    assert.equal(eqIssue.status, 201);

    // Student join request appears in joinRequests (Pending) and Physical Director can approve it
    const stuReq = await req('/api/sports/players', {
      method: 'POST',
      token: studentToken,
      body: { team_id: 2, position: 'Forward', jersey_number: 23 },
    });
    assert.equal(stuReq.status, 201);
    assert.equal(stuReq.data.status, 'Pending');

    const pdCheck = await req('/api/sports/overview', { token: pdToken });
    assert.ok(pdCheck.data.joinRequests.some((r) => r.id === stuReq.data.id && r.status === 'Pending'));

    const pdApprove = await req(`/api/sports/players/${stuReq.data.id}/status`, {
      method: 'PATCH',
      token: pdToken,
      body: { status: 'Approved' },
    });
    assert.equal(pdApprove.status, 200);
    assert.equal(pdApprove.data.status, 'Approved');
  });

  it('enforces hardened security & RBAC controls against IDOR, self-payment, upload leakage, and privilege drift', async () => {
    const fin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'accounts.staff@campusconnect.edu', password: 'Campus@123' } });
    const regFac = await req('/api/auth/login', { method: 'POST', body: { identifier: 'harish.cse@tkcet.edu.in', password: 'Campus@123' } });
    const pd = await req('/api/auth/login', { method: 'POST', body: { identifier: 'rajan.pd@tkcet.edu.in', password: 'Campus@123' } });

    // 1. URL query token rejected; public logo works; private uploads require auth
    assert.equal((await req(`/api/students?token=${encodeURIComponent(adminToken)}`)).status, 401);
    assert.equal((await req('/uploads/assignments/nonexistent.pdf')).status, 401);
    assert.equal((await req('/uploads/tkcet-logo.jpg')).status, 200);

    // 2. Staff directory & attendance blocked for Students; salaries redacted for non-HR/non-HOD faculty
    assert.equal((await req('/api/staff', { token: studentToken })).status, 403);
    assert.equal((await req('/api/staff/attendance/list', { token: studentToken })).status, 403);
    const staffForRegFac = await req('/api/staff', { token: regFac.data.token });
    assert.equal(staffForRegFac.status, 200);
    const otherStaffRow = staffForRegFac.data.data.find((s) => s.id !== regFac.data.user.staff_id);
    assert.ok(otherStaffRow && otherStaffRow.basic_salary === undefined);

    // 3. Student cannot self-settle fee payments; regular Faculty cannot access fee receipts/ledgers
    assert.equal((await req('/api/fees/payments', {
      method: 'POST',
      token: studentToken,
      body: { student_fee_id: 1, amount: 100, payment_method: 'Online' },
    })).status, 403);
    assert.equal((await req('/api/fees/student-fees', { token: regFac.data.token })).status, 403);
    assert.equal((await req('/api/fees/payments/1/receipt', { token: regFac.data.token })).status, 403);

    // 4. Exam marks bounds & unpublished marksheet protection + assignment grading ownership
    assert.equal((await req('/api/exams/1/marks', {
      method: 'POST',
      token: adminToken,
      body: { subject_id: 1, entries: [{ student_id: 1, internal_marks: -5, external_marks: 10 }] },
    })).status, 400);
    assert.equal((await req('/api/exams/1/marks', {
      method: 'POST',
      token: adminToken,
      body: { subject_id: 1, entries: [{ student_id: 1, internal_marks: 50, external_marks: 70, max_marks: 100 }] },
    })).status, 400);

    const coe = await req('/api/auth/login', { method: 'POST', body: { identifier: 'coe@tkcet.edu.in', password: 'Campus@123' } });
    const unpubExam = await req('/api/exams', {
      method: 'POST',
      token: coe.data.token,
      body: { name: 'Draft Unpub Exam', exam_type: 'Semester', course_id: 1, semester_number: 3, start_date: '2027-06-01', end_date: '2027-06-15' },
    });
    assert.equal((await req(`/api/exams/${unpubExam.data.exam.id}/marksheet/1`, { token: studentToken })).status, 403);

    assert.equal((await req('/api/assignments/1/submissions', { token: regFac.data.token })).status, 403);

    // 5. Certificate PDF, Hostel logs isolation, Library renewal limits, Sports RBAC, Reports fallback, Settings, Notification IDOR
    assert.equal((await req('/api/certificates/1/pdf', { token: regFac.data.token })).status, 403);

    const stuHostel = await req('/api/hostel/overview', { token: studentToken });
    assert.equal(stuHostel.status, 200);
    assert.ok(stuHostel.data.logs.every((l) => l.student_id === 1));

    const otherUserRenew = await req('/api/library/transactions/1/renew', { method: 'POST', token: regFac.data.token });
    assert.equal(otherUserRenew.status, 403);

    assert.equal((await req('/api/sports/disciplines', {
      method: 'POST',
      token: fin.data.token,
      body: { name: 'Badminton', category: 'Indoor' },
    })).status, 403);

    assert.equal((await req('/api/reports/students', { token: pd.data.token })).status, 403);
    assert.equal((await req('/api/reports/unknown_report', { token: adminToken })).status, 403);
    assert.equal((await req('/api/settings', { token: studentToken })).status, 403);
    assert.equal((await req('/api/dashboard/notifications/3/read', { method: 'PATCH', token: studentToken })).status, 404);

    // 6. Section 2 endpoints: public admissions options, section_id roster filter, library/transport pickers
    const admOpts = await req('/api/admissions/options');
    assert.equal(admOpts.status, 200);
    assert.ok(admOpts.data.departments.length >= 7 && admOpts.data.courses.length >= 7);

    const secRoster = await req('/api/students?section_id=1&limit=200', { token: facultyToken });
    assert.equal(secRoster.status, 200);
    assert.ok(secRoster.data.data.length > 0 && secRoster.data.data.every((s) => s.section_id === 1));

    const libOfficer = await req('/api/auth/login', { method: 'POST', body: { identifier: 'deepa.lib@tkcet.edu.in', password: 'Campus@123' } });
    if (libOfficer.status === 200) {
      assert.equal((await req('/api/library/borrowers', { token: libOfficer.data.token })).status, 200);
    }
    assert.equal((await req('/api/library/borrowers', { token: studentToken })).status, 403);
    assert.equal((await req('/api/transport/passengers', { token: studentToken })).status, 403);

    // 7. Section 3 DB Integrity: cumulative CGPA across published exams, duplicate active hostel prevention, monotonic serials after delete
    const stuRes = await req('/api/exams/2/results', { token: studentToken });
    assert.equal(stuRes.status, 200);
    assert.ok(stuRes.data.data.length === 1);
    const e2Row = stuRes.data.data[0];
    assert.ok(e2Row.cgpa > e2Row.gpa, 'Cumulative CGPA should reflect Exam 1 + Exam 2 marks, not just Exam 2 single-exam GPA');

    // Student 1 already has an active hostel allocation; allocating another active room triggers unique active index
    let dupHostelFailed;
    try {
      const dupHostel = await req('/api/hostel/allocate', {
        method: 'POST',
        token: adminToken,
        body: { student_id: 1, room_id: 2, bed_number: 'B2' },
      });
      dupHostelFailed = dupHostel.status >= 400;
    } catch {
      dupHostelFailed = true;
    }
    assert.equal(dupHostelFailed, true);

    // Create + delete + create student must produce strictly increasing unique IDs without collision
    const s1 = await req('/api/students', {
      method: 'POST',
      token: adminToken,
      body: {
        full_name: 'Temp Student A', dob: '2006-01-01', gender: 'Male',
        phone: '9000000001', email: 'temp.a@tkcet.edu.in', address: 'Chennai',
        parent_name: 'Parent A', parent_phone: '9000000002', department_id: 1, course_id: 1,
      },
    });
    assert.equal(s1.status, 201);
    await req(`/api/students/${s1.data.student.id}`, { method: 'DELETE', token: adminToken });

    const s2 = await req('/api/students', {
      method: 'POST',
      token: adminToken,
      body: {
        full_name: 'Temp Student B', dob: '2006-01-02', gender: 'Female',
        phone: '9000000003', email: 'temp.b@tkcet.edu.in', address: 'Chennai',
        parent_name: 'Parent B', parent_phone: '9000000004', department_id: 1, course_id: 1,
      },
    });
    assert.equal(s2.status, 201);
    assert.notEqual(s2.data.student.student_id, s1.data.student.student_id);

    // 8. Production rollout checks: DB health probe, full JSON + SQLite snapshot backups, forced password change
    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.database, 'connected');

    const jsonBackup = await req('/api/settings/backup', { token: adminToken });
    assert.equal(jsonBackup.status, 200);
    assert.ok(jsonBackup.data.tables && jsonBackup.data.tables.payments && jsonBackup.data.tables.marks && jsonBackup.data.tables.payroll);
    assert.ok(jsonBackup.data.tables.users.every((u) => u.password_hash === undefined));

    const sqliteRes = await fetch(`${baseUrl}/api/settings/backup/sqlite`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(sqliteRes.status, 200);
    const sqliteBuf = Buffer.from(await sqliteRes.arrayBuffer());
    assert.equal(sqliteBuf.subarray(0, 15).toString('utf8'), 'SQLite format 3');

    // Newly created student s2 has must_change_password=true, blocked from dashboard until changed
    const tmpLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'temp.b@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(tmpLogin.status, 200);
    assert.equal(tmpLogin.data.user.must_change_password, true);
    const tmpToken = tmpLogin.data.token;

    const blockedDash = await req('/api/dashboard/summary', { token: tmpToken });
    assert.equal(blockedDash.status, 403);
    assert.equal(blockedDash.data.code, 'PASSWORD_CHANGE_REQUIRED');

    assert.equal((await req('/api/auth/me', { token: tmpToken })).status, 200);
    assert.equal((await req('/api/auth/change-password', {
      method: 'POST',
      token: tmpToken,
      body: { currentPassword: 'Campus@123', newPassword: 'Campus@123' },
    })).status, 400);

    const changed = await req('/api/auth/change-password', {
      method: 'POST',
      token: tmpToken,
      body: { currentPassword: 'Campus@123', newPassword: 'Tkcet#2026User' },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.data.must_change_password, false);
    assert.ok(changed.data.token);

    // Old token prior to password change is immediately revoked; rotated token works
    assert.equal((await req('/api/dashboard/summary', { token: tmpToken })).status, 401);
    assert.equal((await req('/api/dashboard/summary', { token: changed.data.token })).status, 200);

    // 9. HttpOnly; SameSite=Strict cookie session verification (login Set-Cookie -> cookie-only /me -> logout clear)
    const cookieLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin', password: 'Campus@123', remember: true }),
    });
    assert.equal(cookieLogin.status, 200);
    const setCookieHeader = cookieLogin.headers.get('set-cookie') || '';
    assert.match(setCookieHeader, /ccms_session=/);
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /SameSite=Strict/i);

    const sessionCookiePair = setCookieHeader.split(';')[0];
    const cookieMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookiePair },
    });
    assert.equal(cookieMe.status, 200);
    const cookieMeJson = await cookieMe.json();
    assert.equal(cookieMeJson.user.username, 'admin');

    const cookieLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookiePair },
    });
    assert.equal(cookieLogout.status, 200);
    const clearHeader = cookieLogout.headers.get('set-cookie') || '';
    assert.match(clearHeader, /ccms_session=;/);

    // 10. Server pagination on fee ledgers, payments, library transactions, and attendance logs
    const pFees1 = await req('/api/fees/student-fees?page=1&limit=5', { token: adminToken });
    assert.equal(pFees1.status, 200);
    assert.equal(pFees1.data.data.length, 5);
    assert.ok(pFees1.data.total >= 5 && pFees1.data.totalPages >= 1 && pFees1.data.page === 1);

    const pFees2 = await req('/api/fees/student-fees?page=2&limit=5', { token: adminToken });
    assert.equal(pFees2.status, 200);
    assert.ok(pFees2.data.data.length > 0 && pFees2.data.data[0].id !== pFees1.data.data[0].id);

    const pPay = await req('/api/fees/payments?page=1&limit=5', { token: adminToken });
    assert.equal(pPay.status, 200);
    assert.ok(typeof pPay.data.total === 'number' && pPay.data.limit === 5);

    const pLib = await req('/api/library/transactions?page=1&limit=2', { token: adminToken });
    assert.equal(pLib.status, 200);
    assert.ok(typeof pLib.data.total === 'number' && pLib.data.data.length <= 2);

    const pAtt = await req('/api/attendance?page=1&limit=5', { token: adminToken });
    assert.equal(pAtt.status, 200);
    assert.ok(typeof pAtt.data.total === 'number' && pAtt.data.records.length <= 5);

    const pAttPeriods = await req('/api/attendance/class-period-summary?page=1&limit=5', { token: adminToken });
    assert.equal(pAttPeriods.status, 200);
    assert.ok(typeof pAttPeriods.data.total === 'number');
  });

  it('allows Admin/HR central non-departmental staff attendance override while preserving HOD dept governance', async () => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // Attendance list always exposes non-null staff_id/id + department_id even before attendance is saved
    const listBefore = await req(`/api/staff/attendance/list?date=${todayStr}`, { token: adminToken });
    assert.equal(listBefore.status, 200);
    const centralRow = listBefore.data.data.find((r) => r.employee_id === 'STF001');
    assert.ok(centralRow && centralRow.staff_id && centralRow.id === centralRow.staff_id);
    assert.equal(centralRow.department_id, null);

    // Admin can mark central non-departmental staff attendance
    const adminCentralOk = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: adminToken,
      body: { date: todayStr, records: [{ staff_id: centralRow.staff_id, status: 'Present' }] },
    });
    assert.equal(adminCentralOk.status, 200);

    // Mixed payload containing both central staff and departmental faculty is blocked for Admin
    const mixedBlocked = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: adminToken,
      body: { date: todayStr, records: [{ staff_id: centralRow.staff_id, status: 'Absent' }, { staff_id: 13, status: 'Present' }] },
    });
    assert.equal(mixedBlocked.status, 403);

    // HR Manager can mark central non-departmental staff attendance, but not departmental faculty
    const hrLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'hr.placement@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(hrLogin.status, 200);
    const hrToken = hrLogin.data.token;

    const hrCentralOk = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: hrToken,
      body: { date: todayStr, records: [{ staff_id: centralRow.staff_id, status: 'Late' }] },
    });
    assert.equal(hrCentralOk.status, 200);

    const hrDeptBlocked = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: hrToken,
      body: { date: todayStr, records: [{ staff_id: 13, status: 'Present' }] },
    });
    assert.equal(hrDeptBlocked.status, 403);

    // Verify invalid status is rejected with 400
    const badStatus = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: hrToken,
      body: { date: todayStr, records: [{ staff_id: centralRow.staff_id, status: 'Holiday' }] },
    });
    assert.equal(badStatus.status, 400);

    // Non-HR central officer (Admission Officer) & CSE HOD are both blocked on central staff attendance
    const admStaff = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'staff@campusconnect.edu', password: 'Campus@123' },
    });
    assert.equal(admStaff.status, 200);
    const nonHrCentralBlocked = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: admStaff.data.token,
      body: { date: todayStr, records: [{ staff_id: centralRow.staff_id, status: 'Present' }] },
    });
    assert.equal(nonHrCentralBlocked.status, 403);

    const hodCentralBlocked = await req('/api/staff/attendance/mark', {
      method: 'POST',
      token: facultyToken,
      body: { date: todayStr, records: [{ staff_id: centralRow.staff_id, status: 'Present' }] },
    });
    assert.equal(hodCentralBlocked.status, 403);

    // Saved attendance list retains stable staff id and updated Late status from HR Manager
    const listAfter = await req(`/api/staff/attendance/list?date=${todayStr}`, { token: hrToken });
    const updatedCentral = listAfter.data.data.find((r) => r.employee_id === 'STF001');
    assert.equal(updatedCentral.status, 'Late');
    assert.equal(updatedCentral.id, centralRow.staff_id);
  });

  it('paginates Staff and Certificates directories and returns role-specific operational Staff KPIs', async () => {
    // 1. Server pagination on Staff directory
    const stfPage1 = await req('/api/staff?page=1&limit=5', { token: adminToken });
    assert.equal(stfPage1.status, 200);
    assert.equal(stfPage1.data.data.length, 5);
    assert.ok(stfPage1.data.total >= 20 && stfPage1.data.totalPages >= 4 && stfPage1.data.page === 1);

    const stfPage2 = await req('/api/staff?page=2&limit=5', { token: adminToken });
    assert.equal(stfPage2.status, 200);
    assert.equal(stfPage2.data.data.length, 5);
    assert.notEqual(stfPage2.data.data[0].id, stfPage1.data.data[0].id);

    // Unpaginated picker call still returns full matching faculty list
    const stfAllFac = await req('/api/staff?category=Faculty', { token: adminToken });
    assert.equal(stfAllFac.status, 200);
    assert.ok(stfAllFac.data.data.length >= 10);

    // 2. Server pagination + search on Certificates directory
    const certPage1 = await req('/api/certificates?page=1&limit=1', { token: adminToken });
    assert.equal(certPage1.status, 200);
    assert.equal(certPage1.data.data.length, 1);
    assert.ok(certPage1.data.total >= 1 && certPage1.data.page === 1);

    const certSearch = await req('/api/certificates?search=Bonafide&page=1&limit=10', { token: adminToken });
    assert.equal(certSearch.status, 200);
    assert.ok(certSearch.data.data.every((c) => c.certificate_type === 'Bonafide Certificate'));

    // 3. Role-specific operational KPIs returned on /api/dashboard/summary for Staff officers
    const libLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'library.staff@campusconnect.edu', password: 'Campus@123' },
    });
    assert.equal(libLogin.status, 200);
    const libDash = await req('/api/dashboard/summary', { token: libLogin.data.token });
    assert.equal(libDash.status, 200);
    assert.ok(libDash.data.staffOperations?.library);
    assert.ok(libDash.data.staffOperations?.finance);
    assert.ok(libDash.data.staffOperations?.hostel);
    assert.ok(libDash.data.staffOperations?.transport);
    assert.ok(typeof libDash.data.staffOperations.library.totalBooks === 'number');
    assert.ok(typeof libDash.data.staffOperations.transport.totalRoutes === 'number');
  });

  it('supports full edit and delete CRUD with RBAC on Transport and Events & Announcements', async () => {
    // 1. Transport Management CRUD (Transport Officer allowed, Library Officer blocked)
    const trLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'transport.staff@campusconnect.edu', password: 'Campus@123' },
    });
    assert.equal(trLogin.status, 200);
    const trToken = trLogin.data.token;

    const libLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'library.staff@campusconnect.edu', password: 'Campus@123' },
    });
    assert.equal(libLogin.status, 200);

    const cBus = await req('/api/transport/buses', {
      method: 'POST',
      token: trToken,
      body: { bus_number: 'TKCET-99', vehicle_number: 'TN-09-TK-9999', capacity: 45, driver_name: 'Selvam R', driver_phone: '9840999999' },
    });
    assert.equal(cBus.status, 201);
    const busId = cBus.data.bus.id;

    assert.equal((await req(`/api/transport/buses/${busId}`, { method: 'PUT', token: libLogin.data.token, body: { status: 'Maintenance' } })).status, 403);
    const uBus = await req(`/api/transport/buses/${busId}`, {
      method: 'PUT',
      token: trToken,
      body: { driver_name: 'Selvam Kumar', status: 'Maintenance', capacity: 48 },
    });
    assert.equal(uBus.status, 200);
    assert.equal(uBus.data.bus.driver_name, 'Selvam Kumar');
    assert.equal(uBus.data.bus.status, 'Maintenance');
    assert.equal(uBus.data.bus.capacity, 48);

    const cRoute = await req('/api/transport/routes', {
      method: 'POST',
      token: trToken,
      body: { route_number: 'R-99', route_name: 'Porur Shuttle', bus_id: busId, start_point: 'Porur', end_point: 'TKCET', departure_time: '07:20', monthly_fee: 1950 },
    });
    assert.equal(cRoute.status, 201);
    const routeId = cRoute.data.route.id;

    const uRoute = await req(`/api/transport/routes/${routeId}`, {
      method: 'PUT',
      token: trToken,
      body: { route_name: 'Porur Express', monthly_fee: 2100 },
    });
    assert.equal(uRoute.status, 200);
    assert.equal(uRoute.data.route.monthly_fee, 2100);

    const cStop = await req('/api/transport/stops', {
      method: 'POST',
      token: trToken,
      body: { route_id: routeId, stop_name: 'Porur Junction', stop_order: 1, pickup_time: '07:25', drop_time: '17:20' },
    });
    assert.equal(cStop.status, 201);
    const stopId = cStop.data.stop.id;

    const uStop = await req(`/api/transport/stops/${stopId}`, {
      method: 'PUT',
      token: trToken,
      body: { stop_name: 'Porur Bypass', pickup_time: '07:30' },
    });
    assert.equal(uStop.status, 200);
    assert.equal(uStop.data.stop.stop_name, 'Porur Bypass');

    // Assign pass to HR staff user, update fee/status, then clean up pass, stop, route, bus
    const passengers = await req('/api/transport/passengers?q=STF006', { token: trToken });
    const hrUser = passengers.data.data[0];
    assert.ok(hrUser?.user_id);

    const cPass = await req('/api/transport/assign', {
      method: 'POST',
      token: trToken,
      body: { route_id: routeId, stop_id: stopId, user_id: hrUser.user_id, assignee_type: 'Staff', fee_status: 'Pending' },
    });
    assert.equal(cPass.status, 201);
    const passId = cPass.data.assignment.id;

    const uPass = await req(`/api/transport/assignments/${passId}`, {
      method: 'PUT',
      token: trToken,
      body: { fee_status: 'Paid', status: 'Inactive' },
    });
    assert.equal(uPass.status, 200);
    assert.equal(uPass.data.assignment.fee_status, 'Paid');
    assert.equal(uPass.data.assignment.status, 'Inactive');

    assert.equal((await req(`/api/transport/assignments/${passId}`, { method: 'DELETE', token: trToken })).status, 200);
    assert.equal((await req(`/api/transport/stops/${stopId}`, { method: 'DELETE', token: trToken })).status, 200);
    assert.equal((await req(`/api/transport/routes/${routeId}`, { method: 'DELETE', token: trToken })).status, 200);
    assert.equal((await req(`/api/transport/buses/${busId}`, { method: 'DELETE', token: trToken })).status, 200);

    // 2. Events & Announcements CRUD + Ownership RBAC
    const cEv = await req('/api/events/events', {
      method: 'POST',
      token: facultyToken,
      body: { title: 'AI Hacknight', category: 'Technical', description: '24hr coding sprint', event_date: '2026-12-28', venue: 'CSE Block' },
    });
    assert.equal(cEv.status, 201);
    const evId = cEv.data.event.id;

    // Different staff user cannot edit or delete Faculty's event; creator & Admin can
    assert.equal((await req(`/api/events/events/${evId}`, { method: 'PUT', token: trToken, body: { title: 'Hijack' } })).status, 403);
    const uEv = await req(`/api/events/events/${evId}`, {
      method: 'PUT',
      token: facultyToken,
      body: { title: 'TKCET AI Hacknight 2026', venue: 'Main Auditorium' },
    });
    assert.equal(uEv.status, 200);
    assert.equal(uEv.data.event.title, 'TKCET AI Hacknight 2026');

    // Student can register and cancel registration
    assert.equal((await req(`/api/events/events/${evId}/register`, { method: 'POST', token: studentToken })).status, 201);
    assert.equal((await req(`/api/events/events/${evId}/register`, { method: 'DELETE', token: studentToken })).status, 200);

    const cAnn = await req('/api/events/announcements', {
      method: 'POST',
      token: facultyToken,
      body: { title: 'Lab Schedule Change', category: 'Academic', description: 'Morning labs start at 8:45 AM', audience: 'Student' },
    });
    assert.equal(cAnn.status, 201);
    const annId = cAnn.data.announcement.id;

    assert.equal((await req(`/api/events/announcements/${annId}`, { method: 'DELETE', token: trToken })).status, 403);
    const uAnn = await req(`/api/events/announcements/${annId}`, {
      method: 'PUT',
      token: facultyToken,
      body: { title: 'Updated Lab Schedule Change' },
    });
    assert.equal(uAnn.status, 200);
    assert.equal(uAnn.data.announcement.title, 'Updated Lab Schedule Change');

    assert.equal((await req(`/api/events/announcements/${annId}`, { method: 'DELETE', token: facultyToken })).status, 200);
    assert.equal((await req(`/api/events/events/${evId}`, { method: 'DELETE', token: adminToken })).status, 200);
  });

  it('provides dedicated Library Officer options and restricts non-library reports in Reports Center', async () => {
    const libLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'library.staff@campusconnect.edu', password: 'Campus@123' },
    });
    assert.equal(libLogin.status, 200);
    const libToken = libLogin.data.token;

    // Non-library reports stay blocked
    assert.equal((await req('/api/reports/students', { token: libToken })).status, 403);
    assert.equal((await req('/api/reports/fees', { token: libToken })).status, 403);
    assert.equal((await req('/api/reports/transport', { token: libToken })).status, 403);

    // All 4 Library reports succeed with summary metrics
    const circ = await req('/api/reports/library', { token: libToken });
    assert.equal(circ.status, 200);
    assert.ok(circ.data.summary && typeof circ.data.summary.totalTransactions === 'number');

    const catalog = await req('/api/reports/library_catalog', { token: libToken });
    assert.equal(catalog.status, 200);
    assert.ok(catalog.data.data.length > 0 && catalog.data.summary.totalCopies > 0);

    const overdue = await req('/api/reports/library_overdue', { token: libToken });
    assert.equal(overdue.status, 200);
    assert.ok(overdue.data.summary && typeof overdue.data.summary.overdueCount === 'number');

    const catSum = await req('/api/reports/library_category_summary', { token: libToken });
    assert.equal(catSum.status, 200);
    assert.ok(catSum.data.data.length > 0 && catSum.data.summary.totalTitles > 0);
  });

  it('provides dedicated HR & Training & Placement options in Reports Center and blocks unrelated financial/exam reports', async () => {
    const hrLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'hr.placement@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(hrLogin.status, 200);
    const hrToken = hrLogin.data.token;

    // Non-HR/Placement reports stay blocked
    assert.equal((await req('/api/reports/fees', { token: hrToken })).status, 403);
    assert.equal((await req('/api/reports/library', { token: hrToken })).status, 403);
    assert.equal((await req('/api/reports/exams', { token: hrToken })).status, 403);

    // HR & Training & Placement reports succeed with summary metrics
    const plac = await req('/api/reports/placements', { token: hrToken });
    assert.equal(plac.status, 200);
    assert.ok(plac.data.summary && typeof plac.data.summary.placedCount === 'number');

    const compSum = await req('/api/reports/placement_company_summary', { token: hrToken });
    assert.equal(compSum.status, 200);
    assert.ok(compSum.data.data.length > 0 && compSum.data.summary.totalRecords > 0);

    const roster = await req('/api/reports/staff_directory', { token: hrToken });
    assert.equal(roster.status, 200);
    assert.ok(roster.data.data.length >= 20 && roster.data.summary.totalStaff >= 20);

    const stfAtt = await req('/api/reports/staff_attendance', { token: hrToken });
    assert.equal(stfAtt.status, 200);
    assert.ok(stfAtt.data.summary && typeof stfAtt.data.summary.staffCount === 'number');

    const stfLeaves = await req('/api/reports/staff_leaves', { token: hrToken });
    assert.equal(stfLeaves.status, 200);
    assert.ok(stfLeaves.data.summary && typeof stfLeaves.data.summary.totalRequests === 'number');

    assert.equal((await req('/api/reports/payroll', { token: hrToken })).status, 200);
    assert.equal((await req('/api/reports/students', { token: hrToken })).status, 200);
    assert.equal((await req('/api/reports/attendance', { token: hrToken })).status, 200);
  });

  it('supports full Company, Drive, and Application CRUD with RBAC in Training & Placement Cell', async () => {
    const hrLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'hr.placement@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(hrLogin.status, 200);
    const hrToken = hrLogin.data.token;

    // 1. Company create, edit, and non-placement RBAC check
    const cComp = await req('/api/placements/companies', {
      method: 'POST',
      token: hrToken,
      body: { name: 'Freshworks India', industry: 'SaaS Products', hr_name: 'Ananya S', hr_email: 'campus@freshworks.com', location: 'Chennai' },
    });
    assert.equal(cComp.status, 201);
    const compId = cComp.data.company.id;

    assert.equal((await req(`/api/placements/companies/${compId}`, { method: 'PUT', token: studentToken, body: { location: 'Remote' } })).status, 403);
    const uComp = await req(`/api/placements/companies/${compId}`, {
      method: 'PUT',
      token: hrToken,
      body: { hr_phone: '044-66001122', location: 'Chennai / Bengaluru' },
    });
    assert.equal(uComp.status, 200);
    assert.equal(uComp.data.company.location, 'Chennai / Bengaluru');

    // 2. Job drive create, edit status & package
    const cJob = await req('/api/placements/jobs', {
      method: 'POST',
      token: hrToken,
      body: { company_id: compId, title: 'Associate Product Engineer', package_lpa: 9.2, min_cgpa: 7.0, drive_date: '2026-12-29', deadline: '2026-12-26' },
    });
    assert.equal(cJob.status, 201);
    const jobId = cJob.data.job.id;

    // Student applies to open drive
    const applyRes = await req('/api/placements/apply', { method: 'POST', token: studentToken, body: { job_id: jobId } });
    assert.equal(applyRes.status, 201);
    const appId = applyRes.data.application.id;

    // Placement Officer updates interview round, aptitude score, and offer details
    const uApp = await req(`/api/placements/applications/${appId}`, {
      method: 'PATCH',
      token: hrToken,
      body: { status: 'Selected', interview_round: 'HR & Offer', aptitude_score: 88, offer_package_lpa: 10.5, offer_letter_ref: 'FW-TKCET-01' },
    });
    assert.equal(uApp.status, 200);
    assert.equal(uApp.data.application.offer_package_lpa, 10.5);
    assert.equal(uApp.data.application.offer_letter_ref, 'FW-TKCET-01');

    // Close drive, delete application, drive, and company cleanly
    const uJob = await req(`/api/placements/jobs/${jobId}`, { method: 'PUT', token: hrToken, body: { status: 'Completed', package_lpa: 10.5 } });
    assert.equal(uJob.status, 200);
    assert.equal(uJob.data.job.status, 'Completed');

    assert.equal((await req(`/api/placements/applications/${appId}`, { method: 'DELETE', token: hrToken })).status, 200);
    assert.equal((await req(`/api/placements/jobs/${jobId}`, { method: 'DELETE', token: hrToken })).status, 200);
    assert.equal((await req(`/api/placements/companies/${compId}`, { method: 'DELETE', token: hrToken })).status, 200);
  });

  it('grants Chief Administrative Officer institutional admin and operational access while preserving Principal/COE boundaries', async () => {
    const caoLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'cao@tkcet.edu.in', password: 'Campus@123' },
    });
    assert.equal(caoLogin.status, 200);
    assert.equal(caoLogin.data.user.is_cao, true);
    assert.equal(caoLogin.data.user.is_institution_leader, true);
    const caoToken = caoLogin.data.token;

    // 1. Departments & Students & Staff CRUD
    const cDept = await req('/api/academics/departments', {
      method: 'POST',
      token: caoToken,
      body: { code: 'AERO', name: 'Aeronautical Engineering', building: 'Block G' },
    });
    assert.equal(cDept.status, 201);
    const deptId = cDept.data.department.id;
    assert.equal((await req(`/api/academics/departments/${deptId}`, { method: 'PUT', token: caoToken, body: { building: 'Aero Block' } })).status, 200);

    const cStu = await req('/api/students', {
      method: 'POST',
      token: caoToken,
      body: {
        full_name: 'CAO Enrolled Student',
        dob: '2006-04-12',
        gender: 'Female',
        phone: '9876501122',
        email: 'cao.stu@tkcet.edu.in',
        address: 'Chennai',
        parent_name: 'Parent',
        parent_phone: '9876501100',
        department_id: 1,
        course_id: 1,
      },
    });
    assert.equal(cStu.status, 201);
    const stuId = cStu.data.student.id;
    assert.equal((await req(`/api/students/${stuId}`, { method: 'DELETE', token: caoToken })).status, 200);
    assert.equal((await req(`/api/academics/departments/${deptId}`, { method: 'DELETE', token: caoToken })).status, 200);

    // 2. Payroll overview & Settings / Backups
    const payRes = await req('/api/payroll', { token: caoToken });
    assert.equal(payRes.status, 200);
    assert.equal(payRes.data.canManage, true);

    const settingsRes = await req('/api/settings', { token: caoToken });
    assert.equal(settingsRes.status, 200);
    assert.ok(Array.isArray(settingsRes.data.users) && Array.isArray(settingsRes.data.auditLogs));
    assert.equal((await req('/api/settings/backup', { token: caoToken })).status, 200);

    // 3. Principal-only & COE-only rules stay enforced against CAO
    assert.equal((await req('/api/staff/13/designation', { method: 'PATCH', token: caoToken, body: { designation: 'Professor' } })).status, 403);
    assert.equal((await req('/api/exams/2/publish', { method: 'POST', token: caoToken })).status, 403);
  });

  it('supports full Hostel CRUD preserving RBAC and provides dedicated Hostel Officer report options', async () => {
    const hosLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'hostel.staff@campusconnect.edu', password: 'Campus@123' },
    });
    assert.equal(hosLogin.status, 200);
    const hosToken = hosLogin.data.token;

    // 1. Existing RBAC stays unchanged: Student and non-hostel staff remain blocked on Hostel CRUD
    assert.equal((await req('/api/hostel/hostels', { method: 'POST', token: studentToken, body: { name: 'X', hostel_type: 'Boys', building_code: 'HX' } })).status, 403);
    assert.equal((await req('/api/hostel/rooms', { method: 'POST', token: facultyToken, body: { hostel_id: 1, room_number: '999' } })).status, 403);

    // 2. Hostels & Rooms CRUD + capacity validation
    const cHos = await req('/api/hostel/hostels', {
      method: 'POST',
      token: hosToken,
      body: { name: 'Engineering Hostel C', hostel_type: 'Boys', building_code: 'HC', total_floors: 4, monthly_fee: 4800 },
    });
    assert.equal(cHos.status, 201);
    const hostelId = cHos.data.hostel.id;

    const uHos = await req(`/api/hostel/hostels/${hostelId}`, {
      method: 'PUT',
      token: hosToken,
      body: { monthly_fee: 5000, total_floors: 5 },
    });
    assert.equal(uHos.status, 200);
    assert.equal(uHos.data.hostel.monthly_fee, 5000);

    const cRoom = await req('/api/hostel/rooms', {
      method: 'POST',
      token: hosToken,
      body: { hostel_id: hostelId, room_number: 'C-101', floor: 1, capacity: 2, room_type: 'Double' },
    });
    assert.equal(cRoom.status, 201);
    const roomId = cRoom.data.room.id;

    // Allocate student 10 -> update bed & vacate -> verify room occupied_beds syncs atomically
    const allocRes = await req('/api/hostel/allocate', {
      method: 'POST',
      token: hosToken,
      body: { student_id: 10, room_id: roomId, bed_number: 'B1', fee_status: 'Pending' },
    });
    assert.equal(allocRes.status, 201);
    const allocId = allocRes.data.allocation.id;

    const uAlloc = await req(`/api/hostel/allocations/${allocId}`, {
      method: 'PUT',
      token: hosToken,
      body: { bed_number: 'B2', fee_status: 'Paid', status: 'Vacated' },
    });
    assert.equal(uAlloc.status, 200);
    assert.equal(uAlloc.data.allocation.status, 'Vacated');
    assert.equal(uAlloc.data.allocation.fee_status, 'Paid');

    // Now room has 0 occupied beds -> delete allocation, room, and hostel block cleanly
    assert.equal((await req(`/api/hostel/allocations/${allocId}`, { method: 'DELETE', token: hosToken })).status, 200);
    assert.equal((await req(`/api/hostel/rooms/${roomId}`, { method: 'DELETE', token: hosToken })).status, 200);
    assert.equal((await req(`/api/hostel/hostels/${hostelId}`, { method: 'DELETE', token: hosToken })).status, 200);

    // 3. Complaints & Gate Logs CRUD
    const stComp = await req('/api/hostel/complaints', {
      method: 'POST',
      token: studentToken,
      body: { hostel_id: 1, category: 'Electrical', description: 'Ceiling fan noisy' },
    });
    assert.equal(stComp.status, 201);
    const compId = stComp.data.complaint.id;
    assert.equal((await req(`/api/hostel/complaints/${compId}`, { method: 'PATCH', token: hosToken, body: { status: 'In Progress' } })).status, 200);
    // Student cannot delete In Progress complaint; Hostel Officer can
    assert.equal((await req(`/api/hostel/complaints/${compId}`, { method: 'DELETE', token: studentToken })).status, 403);
    assert.equal((await req(`/api/hostel/complaints/${compId}`, { method: 'DELETE', token: hosToken })).status, 200);

    const logRes = await req('/api/hostel/logs', {
      method: 'POST',
      token: hosToken,
      body: { student_id: 1, hostel_id: 1, log_type: 'Out', remarks: 'Weekend pass' },
    });
    assert.equal(logRes.status, 201);
    assert.equal((await req(`/api/hostel/logs/${logRes.data.log.id}`, { method: 'DELETE', token: hosToken })).status, 200);

    // 4. Dedicated Hostel Officer Reports Center options & non-hostel blocking
    assert.equal((await req('/api/reports/students', { token: hosToken })).status, 403);
    assert.equal((await req('/api/reports/fees', { token: hosToken })).status, 403);

    for (const repType of ['hostel', 'hostel_summary', 'hostel_allocations', 'hostel_complaints', 'hostel_logs']) {
      const r = await req(`/api/reports/${repType}`, { token: hosToken });
      assert.equal(r.status, 200, `Expected ${repType} report to succeed for Hostel Officer`);
      assert.ok(r.data.summary, `Expected summary payload for ${repType}`);
    }
  });
});
