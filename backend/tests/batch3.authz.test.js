import test from 'node:test';
import assert from 'node:assert/strict';
import hostelRouter from '../src/routes/hostel.routes.js';
import certificatesRouter from '../src/routes/certificates.routes.js';
import attendanceRouter from '../src/routes/attendance.routes.js';
import assignmentsRouter from '../src/routes/assignments.routes.js';

function findRouteStack(router, method, path) {
  const layer = router.stack.find(
    (l) => l.route && l.route.path === path && l.route.methods[method.toLowerCase()]
  );
  assert.ok(layer, `Route ${method.toUpperCase()} ${path} should exist`);
  return layer.route.stack.map((s) => s.handle);
}

async function invokeHandlers(handlers, req) {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
  for (const fn of handlers) {
    if (fn.name === 'authenticate') continue;
    let nextCalled = false;
    await fn(req, res, () => { nextCalled = true; });
    if (!nextCalled) break;
  }
  return res;
}

test('Hostel POST /complaints denies unrelated Faculty/Staff (403)', async () => {
  const handlers = findRouteStack(hostelRouter, 'post', '/complaints');
  const res = await invokeHandlers(handlers, {
    user: { id: 10, role: 'Faculty', permissions: [] },
    body: { student_id: 5, hostel_id: 1, category: 'Water', description: 'No water' },
  });
  assert.equal(res.statusCode, 403);
});

test('Certificates POST / denies unrelated Staff without Exam/Admission permission (403)', async () => {
  const handlers = findRouteStack(certificatesRouter, 'post', '/');
  const res = await invokeHandlers(handlers, {
    user: { id: 20, role: 'Staff', staff_designation: 'Transport', designation_key: 'transport', permissions: [] },
    body: { certificate_type: 'Bonafide', student_id: 1 },
  });
  assert.equal(res.statusCode, 403);
});

test('Attendance POST /mark requires subject_id for department-scoped Faculty (400)', async () => {
  const handlers = findRouteStack(attendanceRouter, 'post', '/mark');
  const today = new Date().toISOString().slice(0, 10);
  const res = await invokeHandlers(handlers, {
    user: { id: 30, role: 'Faculty', department_id: 2, is_institution_leader: false },
    body: { attendance_date: today, entries: [{ student_id: 1, status: 'Present' }] },
  });
  assert.equal(res.statusCode, 400);
});

test('Assignments POST / denies Student (403)', async () => {
  const handlers = findRouteStack(assignmentsRouter, 'post', '/');
  const res = await invokeHandlers(handlers, {
    user: { id: 40, role: 'Student', permissions: [] },
    body: { title: 'Test', subject_id: 1, section_id: 1 },
  });
  assert.equal(res.statusCode, 403);
});
