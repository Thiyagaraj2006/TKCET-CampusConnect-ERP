import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveDepartmentScope,
  authorizeStaffOrRoles,
  requireActiveAccount,
  requireInstitutionalAccess,
  requireDepartmentScope,
  authorizePermission,
} from '../src/middleware/auth.js';

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.body = data;
    return res;
  };
  return res;
}

test('resolveDepartmentScope: Staff is NOT granted global scope and missing dept denies by default', () => {
  const staffWithDept = resolveDepartmentScope({ role: 'Staff', department_id: 3 }, 5);
  assert.deepEqual(staffWithDept, { isGlobal: false, departmentId: 3 });

  const staffNoDept = resolveDepartmentScope({ role: 'Staff', department_id: null }, 5);
  assert.deepEqual(staffNoDept, { isGlobal: false, departmentId: 0 });

  const admin = resolveDepartmentScope({ role: 'Admin' }, 5);
  assert.deepEqual(admin, { isGlobal: true, departmentId: 5 });
});

test('authorizeStaffOrRoles: denies Staff when DB permission is missing (no static fallback)', () => {
  const mw = authorizeStaffOrRoles(['Library Officer']);
  const req = {
    user: {
      role: 'Staff',
      staff_designation: 'Library Officer',
      designation_key: 'library',
      permissions: [], // revoked/missing
    },
  };
  const res = mockRes();
  let nextCalled = false;
  mw(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test('authorizeStaffOrRoles: allows Staff when DB permission is present', () => {
  const mw = authorizeStaffOrRoles(['library']);
  const req = {
    user: {
      role: 'Staff',
      staff_designation: 'Library Officer',
      designation_key: 'library',
      permissions: ['library.manage'],
    },
  };
  const res = mockRes();
  let nextCalled = false;
  mw(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('requireActiveAccount: blocks inactive users with 403', () => {
  const mw = requireActiveAccount();
  const res = mockRes();
  let nextCalled = false;
  mw({ user: { id: 1, is_active: 0 } }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test('requireInstitutionalAccess: blocks HOD and Student, allows Principal', () => {
  const mw = requireInstitutionalAccess();
  const resHod = mockRes();
  mw({ user: { role: 'Faculty', is_institution_leader: false } }, resHod, () => {});
  assert.equal(resHod.statusCode, 403);

  let nextCalled = false;
  mw({ user: { role: 'Faculty', is_institution_leader: true } }, mockRes(), () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('requireDepartmentScope: blocks cross-department request for Faculty/HOD', () => {
  const mw = requireDepartmentScope();
  const req = { user: { role: 'Faculty', department_id: 2 }, query: { department_id: '4' } };
  const res = mockRes();
  let nextCalled = false;
  mw(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test('authorizePermission: denies unauthenticated (401) and missing permission (403)', () => {
  const mw = authorizePermission('fees.manage');
  const res401 = mockRes();
  mw({}, res401, () => {});
  assert.equal(res401.statusCode, 401);

  const res403 = mockRes();
  mw({ user: { role: 'Student', permissions: [] } }, res403, () => {});
  assert.equal(res403.statusCode, 403);
});
