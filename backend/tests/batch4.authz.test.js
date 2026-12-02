import test from 'node:test';
import assert from 'node:assert/strict';
import staffRouter from '../src/routes/staff.routes.js';
import eventsRouter from '../src/routes/events.routes.js';
import reportsRouter from '../src/routes/reports.routes.js';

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

test('Staff PATCH /:id/designation denies non-Principal (403)', async () => {
  const handlers = findRouteStack(staffRouter, 'patch', '/:id/designation');
  const res = await invokeHandlers(handlers, {
    user: { id: 10, role: 'Staff', staff_designation: 'HR', is_institution_leader: false },
    params: { id: '1' },
    body: { designation: 'Principal' },
  });
  assert.equal(res.statusCode, 403);
});

test('Events POST /announcements denies Student (403)', async () => {
  const handlers = findRouteStack(eventsRouter, 'post', '/announcements');
  const res = await invokeHandlers(handlers, {
    user: { id: 20, role: 'Student', permissions: [] },
    body: { title: 'Fake Notice', content: 'Test' },
  });
  assert.equal(res.statusCode, 403);
});

test('Reports GET /:type/export denies Student (403)', async () => {
  const handlers = findRouteStack(reportsRouter, 'get', '/:type/export');
  const res = await invokeHandlers(handlers, {
    user: { id: 30, role: 'Student', permissions: [] },
    params: { type: 'fees' },
    query: { format: 'csv' },
  });
  assert.equal(res.statusCode, 403);
});
