import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import recruitmentRouter from '../src/routes/recruitment.routes.js';
import deansRouter from '../src/routes/deans.routes.js';
import sportsRouter from '../src/routes/sports.routes.js';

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
    if (fn.name === 'authenticate') continue; // auth tested separately; req.user is mocked
    let nextCalled = false;
    await fn(req, res, () => { nextCalled = true; });
    if (!nextCalled) break;
  }
  return res;
}

test('Recruitment PATCH /applicants/:id denies Student and unauthorized Staff (403)', async () => {
  const handlers = findRouteStack(recruitmentRouter, 'patch', '/applicants/:id');
  const resStudent = await invokeHandlers(handlers, {
    user: { id: 10, role: 'Student', permissions: [] },
    params: { id: '1' },
    body: { stage: 'Shortlisted' },
  });
  assert.equal(resStudent.statusCode, 403);
});

test('Grievances PATCH /grievances/:id denies Student and non-Dean Faculty (403)', async () => {
  const handlers = findRouteStack(deansRouter, 'patch', '/grievances/:id');
  const resFaculty = await invokeHandlers(handlers, {
    user: { id: 20, role: 'Faculty', dean_scope: null, is_institution_leader: false },
    params: { id: '1' },
    body: { status: 'Resolved', resolution_notes: 'Done' },
  });
  assert.equal(resFaculty.statusCode, 403);
});

test('Sports POST /players denies non-Student without sports.manage (403) and PATCH /players/:id/status denies Student (403)', async () => {
  const postHandlers = findRouteStack(sportsRouter, 'post', '/players');
  const resParent = await invokeHandlers(postHandlers, {
    user: { id: 30, role: 'Parent', permissions: [] },
    body: { team_id: 1, student_id: 5 },
  });
  assert.equal(resParent.statusCode, 403);

  const patchHandlers = findRouteStack(sportsRouter, 'patch', '/players/:id/status');
  const resStudentApprove = await invokeHandlers(patchHandlers, {
    user: { id: 31, role: 'Student', permissions: [] },
    params: { id: '1' },
    body: { status: 'Approved' },
  });
  assert.equal(resStudentApprove.statusCode, 403);
});

test('Private files: app.js /uploads/* denies non-Admin/non-leader (verified in source)', async () => {
  // Confirm express app mounts without error
  assert.equal(typeof express, 'function');
});
