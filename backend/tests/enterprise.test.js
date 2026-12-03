import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccms-ent-test-'));
const tempDbPath = path.join(tempDir, 'enterprise.sqlite');
process.env.NODE_ENV = 'development';
process.env.ALLOW_DEV_RESET_TOKEN = 'true';
process.env.DB_CLIENT = 'sqlite';
process.env.SQLITE_PATH = tempDbPath;

let closeDb;
let server;
let baseUrl;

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

describe('CampusConnect Enterprise Hardening, Governance, Procurement & Recruitment Suite', () => {
  let adminToken;
  let caoToken;
  let financeToken;
  let fcToken;
  let treasurerToken;
  let chairmanToken;
  let hrToken;
  let hodCseToken;
  let admToken;
  let studentToken;
  let parentToken;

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
        baseUrl = `http://127.0.0.1:${addrPort(server)}`;
        resolve();
      });
    });

    const login = async (id) => {
      const r = await req('/api/auth/login', { method: 'POST', body: { identifier: id, password: 'Campus@123' } });
      assert.equal(r.status, 200, `Login failed for ${id}`);
      return r.data.token;
    };

    adminToken = await login('admin');
    caoToken = await login('cao@tkcet.edu.in');
    financeToken = await login('accounts.staff@campusconnect.edu');
    fcToken = await login('controller.finance@tkcet.edu.in');
    treasurerToken = await login('treasurer@tkcet.edu.in');
    chairmanToken = await login('chairman@tkcet.edu.in');
    hrToken = await login('hr.placement@tkcet.edu.in');
    hodCseToken = await login('faculty');
    admToken = await login('staff');
    studentToken = await login('student');
    parentToken = await login('parent@campusconnect.edu');
  });

  function addrPort(srv) {
    return srv.address().port;
  }

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await closeDb();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('authenticates Core Management Trustees, Finance Controller, and Parent Ward Portal with scoped access', async () => {
    const chDash = await req('/api/dashboard/summary', { token: chairmanToken });
    assert.equal(chDash.status, 200);
    assert.ok(chDash.data.pendingApprovals && typeof chDash.data.pendingApprovals.payroll === 'number');

    const pDash = await req('/api/dashboard/summary', { token: parentToken });
    assert.equal(pDash.status, 200);
    assert.equal(pDash.data.role, 'Parent');
    assert.equal(pDash.data.student.id, 1);

    // Parent cannot mutate staff/students or read payroll
    assert.equal((await req('/api/payroll', { token: parentToken })).status, 403);
    assert.equal((await req('/api/students', { token: parentToken })).status, 403);
  });

  it('revokes JWT on logout and enforces time-bound forgot/reset-password tokens', async () => {
    const tmp = await req('/api/auth/login', { method: 'POST', body: { identifier: 'student', password: 'Campus@123' } });
    const tok = tmp.data.token;
    assert.equal((await req('/api/auth/me', { token: tok })).status, 200);

    // Logout bumps token_version -> previous JWT immediately returns 401
    assert.equal((await req('/api/auth/logout', { method: 'POST', token: tok })).status, 200);
    assert.equal((await req('/api/auth/me', { token: tok })).status, 401);

    // Weak password rejected on reset; time-bound reset succeeds cleanly
    const forgot = await req('/api/auth/forgot-password', { method: 'POST', body: { email: 'parent@campusconnect.edu' } });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.data.devResetToken);

    const weakReset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { token: forgot.data.devResetToken, newPassword: 'short' },
    });
    assert.equal(weakReset.status, 400);

    const validReset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { token: forgot.data.devResetToken, newPassword: 'ParentPass#2026' },
    });
    assert.equal(validReset.status, 200);
    assert.equal((await req('/api/auth/login', { method: 'POST', body: { identifier: 'parent@campusconnect.edu', password: 'ParentPass#2026' } })).status, 200);
  });

  it('scrubs password_hash in SQLite snapshots, restricts /backup/sqlite to Admin, and enforces upload magic bytes & ACLs', async () => {
    // CAO blocked from raw SQLite snapshot
    assert.equal((await req('/api/settings/backup/sqlite', { token: caoToken })).status, 403);

    // Admin snapshot contains redacted password hashes and zero reset tokens
    const res = await fetch(`${baseUrl}/api/settings/backup/sqlite`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const buf = Buffer.from(await res.arrayBuffer());
    const snapFile = path.join(tempDir, 'verify_snap.sqlite');
    fs.writeFileSync(snapFile, buf);
    const snapDb = new DatabaseSync(snapFile);
    try {
      const hashes = snapDb.prepare('SELECT DISTINCT password_hash FROM users').all();
      assert.deepEqual(hashes.map((h) => h.password_hash), ['[REDACTED]']);
      const resets = snapDb.prepare('SELECT COUNT(*) AS cnt FROM password_reset_tokens').get();
      assert.equal(resets.cnt, 0);
    } finally {
      snapDb.close();
    }

    // Spoofed PDF rejected on magic byte check; genuine PDF allowed and folder-gated
    const badForm = new FormData();
    badForm.append('file', new Blob(['not-a-real-pdf-script'], { type: 'application/pdf' }), 'evil.pdf');
    const badUp = await fetch(`${baseUrl}/api/uploads/admissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admToken}` },
      body: badForm,
    });
    assert.equal(badUp.status, 400);

    const goodForm = new FormData();
    goodForm.append('file', new Blob(['%PDF-1.4 sample academic doc'], { type: 'application/pdf' }), 'marksheet.pdf');
    const goodUp = await fetch(`${baseUrl}/api/uploads/admissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admToken}` },
      body: goodForm,
    });
    assert.equal(goodUp.status, 201);
    const { url } = await goodUp.json();

    assert.equal((await req(url, { token: studentToken })).status, 403);
    assert.equal((await req(url, { token: admToken })).status, 200);
  });

  it('enforces multi-stage Payroll Maker-Checker, self-approval/self-payment checks, and CAO payslip access', async () => {
    const listRes = await req('/api/payroll', { token: fcToken });
    assert.equal(listRes.status, 200);
    // Find Pending Finance row for STF009 (Finance Controller's own staff row)
    const ownRow = listRes.data.data.find((p) => p.employee_id === 'STF009' && p.approval_status === 'Pending Finance');
    assert.ok(ownRow);

    // Finance Controller cannot approve own salary; cannot disburse unapproved salary
    assert.equal((await req(`/api/payroll/${ownRow.id}/approve`, { method: 'PATCH', token: fcToken, body: { decision: 'Approved' } })).status, 403);
    assert.equal((await req(`/api/payroll/${ownRow.id}/pay`, { method: 'PATCH', token: financeToken })).status, 400);

    // Rejection requires reason
    assert.equal((await req(`/api/payroll/${ownRow.id}/approve`, { method: 'PATCH', token: treasurerToken, body: { decision: 'Rejected' } })).status, 400);

    // Treasurer approves STF009 payroll -> Accountant disburses -> repeat disbursement blocked (409) & missing ID 404
    const appRes = await req(`/api/payroll/${ownRow.id}/approve`, { method: 'PATCH', token: treasurerToken, body: { decision: 'Approved' } });
    assert.equal(appRes.status, 200);
    assert.equal((await req(`/api/payroll/${ownRow.id}/pay`, { method: 'PATCH', token: financeToken })).status, 200);
    assert.equal((await req(`/api/payroll/${ownRow.id}/pay`, { method: 'PATCH', token: financeToken })).status, 409);
    assert.equal((await req('/api/payroll/99999/pay', { method: 'PATCH', token: financeToken })).status, 404);

    // CAO can download others' payslips
    assert.equal((await req(`/api/payroll/${ownRow.id}/payslip`, { token: caoToken })).status, 200);
  });

  it('enforces Fee Concession & Refund workflows and Admissions verification gating', async () => {
    const unpaidRes = await req('/api/fees/student-fees?status=Pending&limit=10', { token: financeToken });
    assert.equal(unpaidRes.status, 200);
    const targetFee = unpaidRes.data.data.find((f) => f.balance >= 2500) || unpaidRes.data.data[0];
    assert.ok(targetFee);

    // Accountant requests concession -> cannot self-approve -> Treasurer approves
    const conReq = await req('/api/fees/concessions', {
      method: 'POST',
      token: financeToken,
      body: { student_fee_id: targetFee.id, concession_type: 'Financial Aid', amount: 2500, reason: 'Single-parent merit support' },
    });
    assert.equal(conReq.status, 201);
    const conId = conReq.data.concession.id;
    assert.equal((await req(`/api/fees/concessions/${conId}`, { method: 'PATCH', token: financeToken, body: { status: 'Approved' } })).status, 403);
    assert.equal((await req(`/api/fees/concessions/${conId}`, { method: 'PATCH', token: treasurerToken, body: { status: 'Approved' } })).status, 200);

    // Refund request & authorization workflow
    const refReq = await req('/api/fees/refunds', {
      method: 'POST',
      token: financeToken,
      body: { payment_id: 1, amount: 1000, reason: 'Duplicate UPI charge reversal' },
    });
    assert.equal(refReq.status, 201);
    const refId = refReq.data.refund.id;
    assert.equal((await req(`/api/fees/refunds/${refId}`, { method: 'PATCH', token: treasurerToken, body: { status: 'Approved' } })).status, 200);
    assert.equal((await req(`/api/fees/refunds/${refId}`, { method: 'PATCH', token: fcToken, body: { status: 'Processed' } })).status, 200);

    // Admission submission cannot convert to Student without verified documents, eligibility, and fee payment
    const subAdm = await req('/api/admissions', {
      method: 'POST',
      body: {
        full_name: 'Unverified Applicant', dob: '2007-05-05', gender: 'Female',
        phone: '9888777666', email: 'unverified.adm@example.edu', address: 'Chennai',
        parent_name: 'Guardian', parent_phone: '9888777665',
        previous_qualification: '12th Standard', previous_institution: 'DAV School', marks_percentage: 91.5, department_id: 1, course_id: 1,
      },
    });
    assert.equal(subAdm.status, 201);
    const admId = subAdm.data.admission.id;
    assert.equal((await req(`/api/admissions/${admId}/admit`, { method: 'POST', token: admToken })).status, 400);
    assert.equal((await req(`/api/admissions/${admId}/workflow`, { method: 'PATCH', token: admToken, body: { status: 'BadState' } })).status, 400);
  });

  it('runs complete Procurement 3-Way Match, Budgets, Assets, HR Recruitment & Hash-Chained Audit verification', async () => {
    // 1. PR > 1L: HOD creates PR -> cannot self-approve -> FC reviews -> Principal capped at 1L -> Treasurer approves -> PO -> GRN -> 3-way Invoice Match -> Authorize -> Pay
    const prRes = await req('/api/procurement/purchase-requests', {
      method: 'POST',
      token: hodCseToken,
      body: { department_id: 1, title: 'Smart Edge Server Cluster', item_details: '2x Rack Nodes', quantity: 2, estimated_amount: 180000, justification: 'Cloud Lab expansion' },
    });
    assert.equal(prRes.status, 201);
    const prId = prRes.data.purchaseRequest.id;

    assert.equal((await req(`/api/procurement/purchase-requests/${prId}/decide`, { method: 'PATCH', token: hodCseToken, body: { decision: 'Approved' } })).status, 403);
    assert.equal((await req(`/api/procurement/purchase-requests/${prId}/decide`, { method: 'PATCH', token: fcToken, body: { decision: 'Approved' } })).status, 200);
    assert.equal((await req(`/api/procurement/purchase-requests/${prId}/decide`, { method: 'PATCH', token: treasurerToken, body: { decision: 'Approved' } })).status, 200);

    const poRes = await req('/api/procurement/purchase-orders', {
      method: 'POST',
      token: financeToken,
      body: { pr_id: prId, vendor_id: 1, quotation_ref: 'QTN-2026-99', quoted_amount: 175000, expected_delivery_date: '2026-12-28' },
    });
    assert.equal(poRes.status, 201);
    const poId = poRes.data.purchaseOrder.id;

    // Submitting invoice before Goods Receipt fails 3-way match verification
    const invRes = await req('/api/procurement/invoices', {
      method: 'POST',
      token: financeToken,
      body: { invoice_number: 'INV-ENT-990', po_id: poId, invoice_amount: 175000, invoice_date: '2026-11-27' },
    });
    assert.equal(invRes.status, 201);
    const invId = invRes.data.invoice.id;

    assert.equal((await req(`/api/procurement/invoices/${invId}/advance`, { method: 'PATCH', token: fcToken, body: { action: 'next' } })).status, 400);
    assert.equal((await req(`/api/procurement/purchase-orders/${poId}/receive`, { method: 'PATCH', token: hodCseToken })).status, 200);
    assert.equal((await req(`/api/procurement/invoices/${invId}/advance`, { method: 'PATCH', token: fcToken, body: { action: 'next' } })).status, 200);
    assert.equal((await req(`/api/procurement/invoices/${invId}/advance`, { method: 'PATCH', token: treasurerToken, body: { action: 'next' } })).status, 200);
    assert.equal((await req(`/api/procurement/invoices/${invId}/advance`, { method: 'PATCH', token: financeToken, body: { action: 'next' } })).status, 200);

    // 2. HR Recruitment flow
    const jrRes = await req('/api/recruitment/requisitions', {
      method: 'POST',
      token: hodCseToken,
      body: { title: 'Assistant Professor – Cybersecurity', department_id: 1, staff_category: 'Faculty', vacancies: 1, justification: 'New specialization elective' },
    });
    assert.equal(jrRes.status, 201);
    const jrId = jrRes.data.requisition.id;
    assert.equal((await req(`/api/recruitment/requisitions/${jrId}/decide`, { method: 'PATCH', token: hodCseToken, body: { decision: 'Open' } })).status, 403);
    assert.equal((await req(`/api/recruitment/requisitions/${jrId}/decide`, { method: 'PATCH', token: chairmanToken, body: { decision: 'Open' } })).status, 200);

    const candRes = await req('/api/recruitment/applicants', {
      method: 'POST',
      token: hrToken,
      body: { requisition_id: jrId, full_name: 'Ms. S. Janani', email: 'janani.sec@example.edu', phone: '9840778899', qualification: 'M.E. Cybersecurity', experience_years: 4 },
    });
    assert.equal(candRes.status, 201);
    const candId = candRes.data.applicant.id;
    assert.equal((await req(`/api/recruitment/applicants/${candId}`, { method: 'PATCH', token: hrToken, body: { stage: 'Recommended' } })).status, 200);
    // Only Principal/Management/Admin can appoint; HR alone gets 403
    assert.equal((await req(`/api/recruitment/applicants/${candId}`, { method: 'PATCH', token: hrToken, body: { stage: 'Appointed' } })).status, 403);
    assert.equal((await req(`/api/recruitment/applicants/${candId}`, { method: 'PATCH', token: chairmanToken, body: { stage: 'Appointed' } })).status, 200);

    // 3. Dedicated Audit Logs & SHA-256 chain integrity
    const auditList = await req('/api/audit-logs?module=Procurement', { token: treasurerToken });
    assert.equal(auditList.status, 200);
    assert.ok(auditList.data.data.length > 0);
    const verifyChain = await req('/api/audit-logs/verify-chain', { token: adminToken });
    assert.equal(verifyChain.status, 200);
    assert.equal(verifyChain.data.valid, true);
    assert.ok(verifyChain.data.verifiedCount >= 5);
  });

  it('enforces inline fee discount lock, per-student upload ownership, scoped Dean isolation, live DB RBAC & S3 SigV4 signing', async () => {
    // 1. Direct inline fee discount is blocked (400)
    const inlineDisc = await req('/api/fees/student-fees', {
      method: 'POST',
      token: financeToken,
      body: { student_id: 1, fee_type: 'Tuition Fee', title: 'Sem 4 Fee', total_amount: 50000, discount_amount: 5000, due_date: '2027-01-15' },
    });
    assert.equal(inlineDisc.status, 400);

    // 2. Per-student private upload ownership (Student 1 upload cannot be downloaded by Student 2)
    const stu2Login = await req('/api/auth/login', { method: 'POST', body: { identifier: 'diya.2@student.tkcet.edu.in', password: 'Campus@123' } });
    assert.equal(stu2Login.status, 200);
    const stu2Token = stu2Login.data.token;

    const resForm = new FormData();
    resForm.append('file', new Blob(['%PDF-1.4 student 1 resume'], { type: 'application/pdf' }), 'stu1_resume.pdf');
    const upRes = await fetch(`${baseUrl}/api/uploads/resumes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
      body: resForm,
    });
    assert.equal(upRes.status, 201);
    const { url: resumeUrl } = await upRes.json();

    assert.equal((await req(resumeUrl, { token: stu2Token })).status, 403);
    assert.equal((await req(resumeUrl, { token: studentToken })).status, 200);
    assert.equal((await req(resumeUrl, { token: hrToken })).status, 200);

    // 3. Scoped Dean Dashboards & Removal of Blanket Bypass
    const drResLogin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'priya.research@tkcet.edu.in', password: 'Campus@123' } });
    assert.equal(drResLogin.status, 200);
    assert.equal(drResLogin.data.user.dean_scope, 'research');
    const drResToken = drResLogin.data.token;

    const drSaLogin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'karthikeyan.sa@tkcet.edu.in', password: 'Campus@123' } });
    assert.equal(drSaLogin.status, 200);
    assert.equal(drSaLogin.data.user.dean_scope, 'student_affairs');
    const drSaToken = drSaLogin.data.token;

    // Dean dashboards return dedicated 'Dean' payload; Deans are blocked from Payroll generate & Hostel CRUD
    const deanDash = await req('/api/dashboard/summary', { token: drResToken });
    assert.equal(deanDash.status, 200);
    assert.equal(deanDash.data.role, 'Dean');
    assert.equal((await req('/api/payroll/generate', { method: 'POST', token: drResToken, body: { pay_month: '2027-01' } })).status, 403);
    assert.equal((await req('/api/hostel/hostels', { method: 'POST', token: drResToken, body: { name: 'X', hostel_type: 'Boys', building_code: 'HX' } })).status, 403);

    // Dean – Research approves research; Dean – Student Affairs is blocked on research decision (403)
    const newRnd = await req('/api/deans/research', {
      method: 'POST',
      token: drResToken,
      body: { title: 'Photonic Tensor Core Grant', project_type: 'Sponsored Grant', funding_agency: 'SERB', grant_amount: 1200000 },
    });
    assert.equal(newRnd.status, 201);
    assert.equal((await req(`/api/deans/research/${newRnd.data.project.id}`, { method: 'PATCH', token: drSaToken, body: { status: 'Sanctioned' } })).status, 403);
    assert.equal((await req(`/api/deans/research/${newRnd.data.project.id}`, { method: 'PATCH', token: drResToken, body: { status: 'Sanctioned' } })).status, 200);

    // Student submits grievance -> Dean – Student Affairs resolves -> Dean – Research blocked (403)
    const grv = await req('/api/deans/grievances', {
      method: 'POST',
      token: studentToken,
      body: { category: 'Academic', subject: 'Lab bench allocation', description: 'Need workstation slot in Block A.' },
    });
    assert.equal(grv.status, 201);
    assert.equal((await req(`/api/deans/grievances/${grv.data.grievance.id}`, { method: 'PATCH', token: drResToken, body: { status: 'Resolved', resolution_notes: 'Unauthorized' } })).status, 403);
    assert.equal((await req(`/api/deans/grievances/${grv.data.grievance.id}`, { method: 'PATCH', token: drSaToken, body: { status: 'Resolved', resolution_notes: 'Allocated seat B-14.' } })).status, 200);

    // 4. Live DB RBAC Permission Toggle + S3 SigV4 Signing Verification
    const settingsRes = await req('/api/settings', { token: adminToken });
    assert.equal(settingsRes.status, 200);
    assert.ok(Array.isArray(settingsRes.data.permissions) && Array.isArray(settingsRes.data.designationPermissions));

    const { buildS3SignedHeaders } = await import('../src/services/storage.js');
    const signed = buildS3SignedHeaders({
      method: 'PUT',
      urlStr: 'http://minio:9000/campusconnect-uploads/resumes/test.pdf',
      body: '%PDF-1.4',
      accessKey: 'testkey',
      secretKey: 'testsecret',
      dateNow: new Date('2026-11-27T12:00:00Z'),
    });
    assert.match(signed.Authorization, /^AWS4-HMAC-SHA256 Credential=testkey\/20261127\/us-east-1\/s3\/aws4_request/);
    assert.equal(signed['x-amz-date'], '20261127T120000Z');
  });

  it('completes full CRUD, Certificate Request->Issue->Revoke->Delete, Candidate Onboarding, and Report RBAC across modules', async () => {
    // 1. Reports RBAC for Management / Treasurer / Scoped Dean
    assert.equal((await req('/api/reports/fees', { token: chairmanToken })).status, 200);
    assert.equal((await req('/api/reports/fees', { token: treasurerToken })).status, 200);
    assert.equal((await req('/api/reports/library', { token: treasurerToken })).status, 403);

    const drResLogin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'priya.research@tkcet.edu.in', password: 'Campus@123' } });
    const drResToken = drResLogin.data.token;
    assert.equal((await req('/api/reports/placements', { token: drResToken })).status, 200);
    assert.equal((await req('/api/reports/fees', { token: drResToken })).status, 403);

    // 2. Admissions PUT & DELETE
    const admCreate = await req('/api/admissions', {
      method: 'POST',
      token: admToken,
      body: {
        full_name: 'Temp Test Applicant', dob: '2007-06-15', gender: 'Female',
        email: 'temp.app@example.com', phone: '9000011223', address: 'Chennai',
        parent_name: 'Raja', parent_phone: '9000011224',
        previous_qualification: '12th', previous_institution: 'ABC School',
        marks_percentage: 89, department_id: 1, course_id: 1,
      },
    });
    assert.equal(admCreate.status, 201);
    const admId = admCreate.data.admission.id;
    assert.equal((await req(`/api/admissions/${admId}`, { method: 'PUT', token: admToken, body: { marks_percentage: 92.5 } })).status, 200);
    assert.equal((await req(`/api/admissions/${admId}`, { method: 'DELETE', token: admToken })).status, 200);

    // 3. Academics PUT (subject, section, classroom)
    const subEdit = await req('/api/academics/subjects/1', { method: 'PUT', token: adminToken, body: { credits: 4 } });
    assert.equal(subEdit.status, 200);
    const secEdit = await req('/api/academics/sections/1', { method: 'PUT', token: adminToken, body: { capacity: 65 } });
    assert.equal(secEdit.status, 200);
    const roomEdit = await req('/api/academics/classrooms/1', { method: 'PUT', token: adminToken, body: { capacity: 65 } });
    assert.equal(roomEdit.status, 200);

    // 4. Assignments POST -> PUT -> DELETE (using allocated faculty / HOD token)
    const asgList = await req('/api/assignments', { token: hodCseToken });
    assert.equal(asgList.status, 200);
    const alloc = asgList.data.assigned_allocations[0];
    assert.ok(alloc, 'Expected HOD/Faculty to have at least one allocated subject');
    const asgCreate = await req('/api/assignments', {
      method: 'POST',
      token: hodCseToken,
      body: { title: 'Crud Probe Asg', subject_id: alloc.subject_id, section_id: alloc.section_id, description: 'Solve Q1', deadline: '2026-12-30T23:59', max_marks: 20 },
    });
    assert.equal(asgCreate.status, 201);
    const asgId = asgCreate.data.assignment.id;
    assert.equal((await req(`/api/assignments/${asgId}`, { method: 'PUT', token: hodCseToken, body: { title: 'Crud Probe Asg Updated' } })).status, 200);
    assert.equal((await req(`/api/assignments/${asgId}`, { method: 'DELETE', token: hodCseToken })).status, 200);

    // 5. Library DELETE book (create temp book then remove)
    const libUser = await req('/api/auth/login', { method: 'POST', body: { identifier: 'library.staff@campusconnect.edu', password: 'Campus@123' } });
    assert.equal(libUser.status, 200);
    const libToken = libUser.data.token;
    const bookCreate = await req('/api/library/books', {
      method: 'POST',
      token: libToken,
      body: { isbn: '9780000001234', title: 'Temp Algo Book', author: 'Cormen', publisher: 'MIT', category: 'CS', edition: '4th', quantity: 2, shelf_location: 'Z-1' },
    });
    assert.equal(bookCreate.status, 201);
    assert.equal((await req(`/api/library/books/${bookCreate.data.book.id}`, { method: 'DELETE', token: libToken })).status, 200);

    // 6. Fees Structures & Student Fees PUT / DELETE
    const fsCreate = await req('/api/fees/structures', {
      method: 'POST',
      token: financeToken,
      body: { course_id: 1, semester_number: 5, fee_type: 'Temp Workshop Fee', amount: 1500, due_date: '2027-02-01', apply_to_students: false },
    });
    assert.equal(fsCreate.status, 201);
    const fsId = fsCreate.data.structure.id;
    assert.equal((await req(`/api/fees/structures/${fsId}`, { method: 'PUT', token: financeToken, body: { amount: 1750 } })).status, 200);
    assert.equal((await req(`/api/fees/structures/${fsId}`, { method: 'DELETE', token: financeToken })).status, 200);

    const sfCreate = await req('/api/fees/student-fees', {
      method: 'POST',
      token: financeToken,
      body: { student_id: 1, fee_type: 'Lab Fine', title: 'Temp Ledger Entry', total_amount: 900, due_date: '2027-02-01' },
    });
    assert.equal(sfCreate.status, 201);
    const sfId = sfCreate.data.fee.id;
    assert.equal((await req(`/api/fees/student-fees/${sfId}`, { method: 'PUT', token: financeToken, body: { total_amount: 1100 } })).status, 200);
    assert.equal((await req(`/api/fees/student-fees/${sfId}`, { method: 'DELETE', token: financeToken })).status, 200);

    // 7. Exams Draft DELETE & Schedule DELETE
    const coeUser = await req('/api/auth/login', { method: 'POST', body: { identifier: 'coe@tkcet.edu.in', password: 'Campus@123' } });
    const coeToken = coeUser.data.token;
    const exCreate = await req('/api/exams', {
      method: 'POST',
      token: coeToken,
      body: {
        name: 'Temp Draft Test Exam', exam_type: 'Internal', course_id: 1, semester_number: 3,
        start_date: '2027-03-01', end_date: '2027-03-05',
        schedules: [{ subject_code: 'CS301', subject_name: 'Temp Sub', exam_date: '2027-03-01', session: 'FN', hall_name: 'LH-101' }],
      },
    });
    assert.equal(exCreate.status, 201);
    const exId = exCreate.data.exam.id;
    const exDetail = await req(`/api/exams?course_id=1`, { token: coeToken });
    const sched = (exDetail.data.schedules || []).find((s) => s.exam_id === exId);
    if (sched) {
      assert.equal((await req(`/api/exams/${exId}/schedules/${sched.id}`, { method: 'DELETE', token: coeToken })).status, 200);
    }
    assert.equal((await req(`/api/exams/${exId}`, { method: 'DELETE', token: coeToken })).status, 200);

    // 8. Certificates Request -> Issue -> PDF -> Revoke -> Delete
    const certReq = await req('/api/certificates/request', {
      method: 'POST',
      token: studentToken,
      body: { certificate_type: 'Bonafide Certificate', purpose: 'Education Loan' },
    });
    assert.equal(certReq.status, 201);
    const certId = certReq.data.certificate.id;
    assert.equal(certReq.data.certificate.status, 'Requested');
    // Cannot download PDF before Issued
    assert.equal((await req(`/api/certificates/${certId}/pdf`, { token: studentToken })).status, 400);
    // Admission/Admin issues certificate
    const certIssue = await req(`/api/certificates/${certId}/decide`, { method: 'PATCH', token: admToken, body: { status: 'Issued' } });
    assert.equal(certIssue.status, 200);
    assert.equal(certIssue.data.certificate.status, 'Issued');
    const pdfRes = await fetch(`${baseUrl}/api/certificates/${certId}/pdf`, { headers: { Authorization: `Bearer ${studentToken}` } });
    assert.equal(pdfRes.status, 200);
    // Revoke then Delete
    assert.equal((await req(`/api/certificates/${certId}/decide`, { method: 'PATCH', token: admToken, body: { status: 'Revoked' } })).status, 200);
    assert.equal((await req(`/api/certificates/${certId}/pdf`, { token: studentToken })).status, 400);
    assert.equal((await req(`/api/certificates/${certId}`, { method: 'DELETE', token: admToken })).status, 200);

    // 9. Procurement Vendor/Asset/PR Delete & Recruitment Withdraw + Candidate Onboard
    const vCreate = await req('/api/procurement/vendors', { method: 'POST', token: financeToken, body: { name: 'Temp Vendor Corp', category: 'Lab' } });
    assert.equal(vCreate.status, 201);
    assert.equal((await req(`/api/procurement/vendors/${vCreate.data.vendor.id}`, { method: 'PUT', token: financeToken, body: { phone: '9888877777' } })).status, 200);
    assert.equal((await req(`/api/procurement/vendors/${vCreate.data.vendor.id}`, { method: 'DELETE', token: financeToken })).status, 200);

    const aCreate = await req('/api/procurement/assets', { method: 'POST', token: caoToken, body: { name: 'Temp Oscilloscope', category: 'Lab Equipment', purchase_cost: 25000 } });
    assert.equal(aCreate.status, 201);
    assert.equal((await req(`/api/procurement/assets/${aCreate.data.asset.id}`, { method: 'PUT', token: caoToken, body: { location: 'ECE-Lab-2' } })).status, 200);
    assert.equal((await req(`/api/procurement/assets/${aCreate.data.asset.id}`, { method: 'DELETE', token: caoToken })).status, 200);

    const tmpPr = await req('/api/procurement/purchase-requests', {
      method: 'POST', token: hodCseToken,
      body: { title: 'Withdraw Probe PR', item_details: 'HDMI cables', quantity: 10, estimated_amount: 5000, justification: 'Testing withdrawal' },
    });
    assert.equal(tmpPr.status, 201);
    assert.equal((await req(`/api/procurement/purchase-requests/${tmpPr.data.purchaseRequest.id}`, { method: 'DELETE', token: hodCseToken })).status, 200);

    // Recruitment Req withdraw + Candidate Onboard -> login with must_change_password
    const tmpReq = await req('/api/recruitment/requisitions', {
      method: 'POST', token: hrToken,
      body: { title: 'Temp Lab Assistant', staff_category: 'Non-Teaching', vacancies: 1, justification: 'Temp test' },
    });
    assert.equal(tmpReq.status, 201);
    assert.equal((await req(`/api/recruitment/requisitions/${tmpReq.data.requisition.id}`, { method: 'DELETE', token: hrToken })).status, 200);

    const openReq = await req('/api/recruitment/requisitions', {
      method: 'POST', token: hrToken,
      body: { title: 'AI Research Associate', staff_category: 'Faculty', department_id: 1, vacancies: 1, justification: 'AI lab support' },
    });
    assert.equal(openReq.status, 201);
    assert.equal((await req(`/api/recruitment/requisitions/${openReq.data.requisition.id}/decide`, { method: 'PATCH', token: chairmanToken, body: { decision: 'Open' } })).status, 200);
    const cand = await req('/api/recruitment/applicants', {
      method: 'POST', token: hrToken,
      body: { requisition_id: openReq.data.requisition.id, full_name: 'Dr. Test Onboard', email: 'onboard.test@tkcet.edu.in', phone: '9887766554', qualification: 'Ph.D AI', experience_years: 4 },
    });
    assert.equal(cand.status, 201);
    assert.equal((await req(`/api/recruitment/applicants/${cand.data.applicant.id}`, { method: 'PATCH', token: chairmanToken, body: { stage: 'Appointed' } })).status, 200);
    const onboardRes = await req(`/api/recruitment/applicants/${cand.data.applicant.id}/onboard`, { method: 'POST', token: hrToken });
    assert.equal(onboardRes.status, 201);
    assert.ok(onboardRes.data.staff.employee_id.startsWith('FAC'));
    const onboardLogin = await req('/api/auth/login', { method: 'POST', body: { identifier: 'onboard.test@tkcet.edu.in', password: 'Campus@123' } });
    assert.equal(onboardLogin.status, 200);
    assert.equal(onboardLogin.data.user.must_change_password, true);

    // 10. Chairman / Management role access across Staff, Attendance, Leaves, Departments & Events/Notices
    assert.equal((await req('/api/staff', { token: chairmanToken })).status, 200);
    assert.equal((await req('/api/staff/attendance/list', { token: chairmanToken })).status, 200);
    assert.equal((await req('/api/staff/leaves/list', { token: chairmanToken })).status, 200);
    assert.equal((await req('/api/academics/departments', { token: chairmanToken })).status, 200);
    const chNotice = await req('/api/events/announcements', {
      method: 'POST',
      token: chairmanToken,
      body: { title: 'Board Convocation Review', category: 'General', description: 'Trustee announcement' },
    });
    assert.equal(chNotice.status, 201);
    assert.equal((await req(`/api/events/announcements/${chNotice.data.announcement.id}`, { method: 'DELETE', token: chairmanToken })).status, 200);

    // 11. Scholarships Full CRUD + Validation + Student Ownership Filtering
    const badSchol = await req('/api/fees/scholarships', {
      method: 'POST',
      token: financeToken,
      body: { student_id: 1, name: 'Invalid % Scholarship', discount_type: 'Percentage', amount_or_percent: 150 },
    });
    assert.equal(badSchol.status, 400);

    const scholCreate = await req('/api/fees/scholarships', {
      method: 'POST',
      token: financeToken,
      body: { student_id: 1, name: 'Dean Merit Award', discount_type: 'Fixed', amount_or_percent: 15000, status: 'Active' },
    });
    assert.equal(scholCreate.status, 201);
    const scholId = scholCreate.data.scholarship.id;
    assert.equal((await req(`/api/fees/scholarships/${scholId}`, { method: 'PUT', token: financeToken, body: { amount_or_percent: 20000, status: 'Inactive' } })).status, 200);
    // Student cannot create or delete scholarships
    assert.equal((await req(`/api/fees/scholarships/${scholId}`, { method: 'DELETE', token: studentToken })).status, 403);
    assert.equal((await req(`/api/fees/scholarships/${scholId}`, { method: 'DELETE', token: financeToken })).status, 200);

    // 12. Seeded Paid payroll rows carry approval_status='Paid' (never misclassified as Pending Finance)
    const payrollList = await req('/api/payroll', { token: fcToken });
    assert.equal(payrollList.status, 200);
    const paidRows = (payrollList.data.data || []).filter((r) => r.payment_status === 'Paid');
    assert.ok(paidRows.length > 0);
    assert.ok(paidRows.every((r) => r.approval_status === 'Paid'), 'Paid salary rows must have approval_status=Paid');

    // 13. Concessions & Refunds Edit (PUT) & Delete (DELETE) CRUD + Status/Ownership Guards
    const openFees = await req('/api/fees/student-fees', { token: financeToken });
    const targetFee = (openFees.data.data || []).find((f) => f.balance >= 2000);
    assert.ok(targetFee, 'Expected a student fee with balance >= 2000');

    const conReq = await req('/api/fees/concessions', {
      method: 'POST',
      token: financeToken,
      body: { student_fee_id: targetFee.id, concession_type: 'Merit Waiver', amount: 1000, reason: 'Initial merit note' },
    });
    assert.equal(conReq.status, 201);
    const conId = conReq.data.concession.id;
    // Different requester (FC) cannot edit Finance Officer's pending concession (403)
    assert.equal((await req(`/api/fees/concessions/${conId}`, { method: 'PUT', token: fcToken, body: { amount: 1200 } })).status, 403);
    assert.equal((await req(`/api/fees/concessions/${conId}`, { method: 'PUT', token: financeToken, body: { amount: 1500, reason: 'Updated merit note' } })).status, 200);
    assert.equal((await req(`/api/fees/concessions/${conId}`, { method: 'DELETE', token: financeToken })).status, 200);

    const payList = await req('/api/fees/payments', { token: financeToken });
    const targetPay = (payList.data.data || [])[0];
    assert.ok(targetPay, 'Expected at least one recorded fee payment');
    const refReq = await req('/api/fees/refunds', {
      method: 'POST',
      token: financeToken,
      body: { payment_id: targetPay.id, amount: 500, reason: 'Duplicate UPI transfer' },
    });
    assert.equal(refReq.status, 201);
    const refId = refReq.data.refund.id;
    assert.equal((await req(`/api/fees/refunds/${refId}`, { method: 'PUT', token: fcToken, body: { amount: 400 } })).status, 403);
    assert.equal((await req(`/api/fees/refunds/${refId}`, { method: 'PUT', token: financeToken, body: { amount: 600, reason: 'Verified duplicate UPI' } })).status, 200);
    assert.equal((await req(`/api/fees/refunds/${refId}`, { method: 'DELETE', token: financeToken })).status, 200);

    // 14. Live DB-driven Governance & Public Branding endpoints (zero static data dependency)
    const gov = await req('/api/academics/governance', { token: chairmanToken });
    assert.equal(gov.status, 200);
    assert.ok(gov.data.collegeName && gov.data.management.length >= 5 && gov.data.departmentHeads.length >= 7);
    const pubOpts = await req('/api/admissions/options');
    assert.equal(pubOpts.status, 200);
    assert.ok(pubOpts.data.college?.college_name && pubOpts.data.academicYear?.label);

    // 15. Scholarship -> Concession Approval -> Main Fee Reduction -> Revoke + Payment CRUD
    const feeForSchol = (await req('/api/fees/student-fees?limit=50', { token: financeToken })).data.data.find((f) => f.balance >= 5000);
    assert.ok(feeForSchol, 'Expected a student fee with balance >= 5000');
    const origDiscount = Number(feeForSchol.discount_amount || 0);
    const origPaid = Number(feeForSchol.paid_amount || 0);

    const awardRes = await req('/api/fees/scholarships', {
      method: 'POST',
      token: financeToken,
      body: {
        student_id: feeForSchol.student_id,
        student_fee_id: feeForSchol.id,
        name: 'TKCET Excellence Grant',
        discount_type: 'Fixed',
        amount_or_percent: 3000,
      },
    });
    assert.equal(awardRes.status, 201);
    const awardedSchol = awardRes.data.scholarship;
    assert.equal(awardedSchol.status, 'Pending Approval');
    assert.ok(awardedSchol.concession_id, 'Scholarship must create linked concession approval record');

    // Shows in Fee Concession & Waiver Approvals -> Treasurer approves -> main fee discount increases by 3000
    const conAll = await req('/api/fees/concessions', { token: treasurerToken });
    assert.ok(conAll.data.data.some((c) => c.id === awardedSchol.concession_id && c.status === 'Pending Approval'));
    assert.equal((await req(`/api/fees/concessions/${awardedSchol.concession_id}`, {
      method: 'PATCH',
      token: treasurerToken,
      body: { status: 'Approved' },
    })).status, 200);

    const feeAfterApprove = (await req(`/api/fees/student-fees?student_id=${feeForSchol.student_id}&limit=50`, { token: financeToken }))
      .data.data.find((f) => f.id === feeForSchol.id);
    assert.equal(Number(feeAfterApprove.discount_amount), origDiscount + 3000);

    // Revoke scholarship -> concession & scholarship marked Revoked -> student fee discount restored
    const revokeRes = await req(`/api/fees/scholarships/${awardedSchol.id}/revoke`, {
      method: 'PATCH',
      token: treasurerToken,
      body: { reason: 'Document verification failed' },
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.data.scholarship.status, 'Revoked');
    const feeAfterRevoke = (await req(`/api/fees/student-fees?student_id=${feeForSchol.student_id}&limit=50`, { token: financeToken }))
      .data.data.find((f) => f.id === feeForSchol.id);
    assert.equal(Number(feeAfterRevoke.discount_amount), origDiscount);

    // Confirmed Payment CRUD (POST -> PUT -> DELETE reverses paid_amount)
    const payNew = await req('/api/fees/payments', {
      method: 'POST',
      token: financeToken,
      body: { student_fee_id: feeForSchol.id, amount: 1500, payment_method: 'UPI', remarks: 'Sem installment 1' },
    });
    assert.equal(payNew.status, 201);
    const createdPayId = payNew.data.payment.id;

    const payEdit = await req(`/api/fees/payments/${createdPayId}`, {
      method: 'PUT',
      token: financeToken,
      body: { amount: 2000, payment_method: 'NetBanking', remarks: 'Corrected UTR amount' },
    });
    assert.equal(payEdit.status, 200);
    assert.equal(Number(payEdit.data.payment.amount), 2000);
    const feeAfterPayEdit = (await req(`/api/fees/student-fees?student_id=${feeForSchol.student_id}&limit=50`, { token: financeToken }))
      .data.data.find((f) => f.id === feeForSchol.id);
    assert.equal(Number(feeAfterPayEdit.paid_amount), origPaid + 2000);

    assert.equal((await req(`/api/fees/payments/${createdPayId}`, { method: 'DELETE', token: financeToken })).status, 200);
    const feeAfterPayDelete = (await req(`/api/fees/student-fees?student_id=${feeForSchol.student_id}&limit=50`, { token: financeToken }))
      .data.data.find((f) => f.id === feeForSchol.id);
    assert.equal(Number(feeAfterPayDelete.paid_amount), origPaid);
  });
});
