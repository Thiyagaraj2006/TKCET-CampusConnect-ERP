import test from 'node:test';
import assert from 'node:assert/strict';
import payrollRouter from '../src/routes/payroll.routes.js';
import feesRouter from '../src/routes/fees.routes.js';
import procurementRouter from '../src/routes/procurement.routes.js';
import admissionsRouter from '../src/routes/admissions.routes.js';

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

test('Payroll GET /dept-report denies ordinary Staff and non-HOD Faculty (403)', async () => {
  const handlers = findRouteStack(payrollRouter, 'get', '/dept-report');
  const resStaff = await invokeHandlers(handlers, {
    user: { id: 10, role: 'Staff', staff_designation: 'Lab Assistant', permissions: [] },
    query: {},
  });
  assert.equal(resStaff.statusCode, 403);

  const resFaculty = await invokeHandlers(handlers, {
    user: { id: 11, role: 'Faculty', is_hod: false, department_id: 1, permissions: [] },
    query: {},
  });
  assert.equal(resFaculty.statusCode, 403);
});

test('Fees PATCH /refunds/:id denies unauthorized user (403)', async () => {
  const handlers = findRouteStack(feesRouter, 'patch', '/refunds/:id');
  const res = await invokeHandlers(handlers, {
    user: { id: 20, role: 'Staff', staff_designation: 'Admission', permissions: [] },
    params: { id: '1' },
    body: { status: 'Processed' },
  });
  assert.equal(res.statusCode, 403);
});

test('Procurement POST /purchase-requests denies cross-department request (403)', async () => {
  const handlers = findRouteStack(procurementRouter, 'post', '/purchase-requests');
  const res = await invokeHandlers(handlers, {
    user: { id: 30, role: 'Faculty', department_id: 2, is_institution_leader: false },
    body: {
      department_id: 5,
      title: 'Lab PCs',
      item_details: '10 PCs',
      quantity: 10,
      estimated_amount: 500000,
      justification: 'Lab upgrade',
    },
  });
  assert.equal(res.statusCode, 403);
});

test('Admissions PATCH /:id/workflow denies Admission staff without fees.manage', async () => {
  const handlers = findRouteStack(admissionsRouter, 'patch', '/:id/workflow');
  const res = await invokeHandlers(handlers, {
    user: { id: 40, role: 'Staff', designation_key: 'admission', permissions: [] },
    params: { id: '1' },
    body: { fee_paid: true },
  });
  assert.equal(res.statusCode, 403);
});
