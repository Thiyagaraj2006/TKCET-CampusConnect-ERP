import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isAdmissionUser,
  isCoeUser,
  isPrincipalUser,
  isFinanceUser,
  isLibraryUser,
  isHrPlacementUser,
  isHostelUser,
  isChiefAdminUser,
  isAdminOrCaoUser,
  isPhysicalDirectorUser,
  canMarkCentralStaffAttendance,
  hasModuleAccess,
} from '../src/utils/roles.js';
import { ROUTE_ACCESS_BY_PATH } from '../src/config/navigation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

describe('CampusConnect Frontend Role & Build Smoke Suite', () => {
  it('distinguishes Principal vs Vice Principal cleanly', () => {
    assert.equal(isPrincipalUser({ role: 'Faculty', staff_designation: 'Principal' }), true);
    assert.equal(isPrincipalUser({ role: 'Faculty', staff_designation: 'Vice Principal' }), false);
    assert.equal(isPrincipalUser({ role: 'Admin', is_principal: true }), true);
  });

  it('identifies COE, Finance Officer, Physical Director, and Central Attendance markers accurately', () => {
    const coe = { role: 'Staff', staff_designation: 'Controller of Examinations' };
    const finance = { role: 'Staff', staff_designation: 'Finance Officer (Accounts)' };
    const cao = { role: 'Staff', staff_designation: 'Chief Administrative Officer' };
    const pd = { role: 'Faculty', staff_designation: 'Physical Director' };
    const hr = { role: 'Staff', staff_designation: 'HR Manager & Training & Placement Officer' };
    const lib = { role: 'Staff', staff_designation: 'Library Officer' };

    assert.equal(isCoeUser(coe), true);
    assert.equal(isCoeUser(finance), false);

    assert.equal(isFinanceUser(finance), true);
    assert.equal(isFinanceUser(cao), false);

    assert.equal(isLibraryUser(lib), true);
    assert.equal(isLibraryUser(cao), false);
    assert.equal(hasModuleAccess(lib, { to: '/reports', roles: ['Admin', 'Faculty', 'Staff'], staffMatch: ['Library'] }), true);

    assert.equal(isHrPlacementUser(hr), true);
    assert.equal(isHrPlacementUser(cao), false);
    assert.equal(hasModuleAccess(hr, { to: '/reports', roles: ['Admin', 'Faculty', 'Staff'], staffMatch: ['HR', 'Placement'] }), true);

    assert.equal(isChiefAdminUser(cao), true);
    assert.equal(isChiefAdminUser(hr), false);
    assert.equal(isAdminOrCaoUser(cao), true);
    assert.equal(isAdminOrCaoUser({ role: 'Admin' }), true);
    assert.equal(isAdminOrCaoUser(lib), false);

    const hostelOfficer = { role: 'Staff', staff_designation: 'Student Welfare Officer (Hostel)' };
    assert.equal(isHostelUser(hostelOfficer), true);
    assert.equal(isHostelUser(cao), false);
    assert.equal(hasModuleAccess(hostelOfficer, { to: '/hostel', roles: ['Admin', 'Staff'], staffMatch: ['Hostel'] }), true);

    assert.equal(isPhysicalDirectorUser(pd), true);
    assert.equal(hasModuleAccess(pd, { to: '/sports', roles: ['Admin', 'Staff'] }), true);
    assert.equal(hasModuleAccess(pd, { to: '/fees', roles: ['Admin', 'Staff'], excludePhysicalDirector: true }), false);

    assert.equal(canMarkCentralStaffAttendance(hr), true);
    assert.equal(canMarkCentralStaffAttendance(cao), true);
    assert.equal(canMarkCentralStaffAttendance(lib), false);
    assert.equal(canMarkCentralStaffAttendance({ role: 'Student' }), false);
  });

  it('validates module access filtering for specialized operational staff', () => {
    const fin = { role: 'Staff', staff_designation: 'Finance Officer (Accounts)' };
    assert.equal(hasModuleAccess(fin, { to: '/fees', roles: ['Admin', 'Staff'], staffMatch: ['Account'] }), true);
    assert.equal(hasModuleAccess(fin, { to: '/hostel', roles: ['Admin', 'Staff'], staffMatch: ['Hostel'] }), false);

    const student = { role: 'Student' };
    assert.equal(hasModuleAccess(student, { to: '/staff', roles: ['Admin', 'Faculty', 'Staff'] }), false);
    assert.equal(hasModuleAccess(student, { to: '/fees', roles: ['Admin', 'Staff', 'Student'] }), true);
    assert.equal(hasModuleAccess(student, ROUTE_ACCESS_BY_PATH.certificates), true);
    assert.equal(hasModuleAccess(student, ROUTE_ACCESS_BY_PATH['dean-portal']), false);

    // Strict RBAC navigation filtering: Chairman sees governance/finance/procurement, not daily Admissions/Courses/Timetable/Exams
    const chairman = { role: 'Management', staff_designation: 'Chairman' };
    assert.equal(hasModuleAccess(chairman, ROUTE_ACCESS_BY_PATH.procurement), true);
    assert.equal(hasModuleAccess(chairman, ROUTE_ACCESS_BY_PATH.reports), true);
    assert.equal(hasModuleAccess(chairman, ROUTE_ACCESS_BY_PATH.admissions), false);
    assert.equal(hasModuleAccess(chairman, ROUTE_ACCESS_BY_PATH.courses), false);
    assert.equal(hasModuleAccess(chairman, ROUTE_ACCESS_BY_PATH.timetable), false);
    assert.equal(hasModuleAccess(chairman, ROUTE_ACCESS_BY_PATH.exams), false);

    // Specialized Staff do not see generic Departments module; HOD & Faculty do
    const lib = { role: 'Staff', staff_designation: 'Library Officer' };
    assert.equal(hasModuleAccess(fin, ROUTE_ACCESS_BY_PATH.departments), false);
    assert.equal(hasModuleAccess(lib, ROUTE_ACCESS_BY_PATH.departments), false);
    const hostelStaff = { role: 'Staff', staff_designation: 'Student Welfare Officer (Hostel)' };
    assert.equal(hasModuleAccess(hostelStaff, ROUTE_ACCESS_BY_PATH.departments), false);
    const admStaff = { role: 'Staff', staff_designation: 'Admission Officer' };
    assert.equal(isAdmissionUser(admStaff), true);
    assert.equal(hasModuleAccess(admStaff, ROUTE_ACCESS_BY_PATH.reports), true);

    // Regular Faculty vs HOD vs Dean navigation boundaries
    const regularFaculty = { role: 'Faculty', staff_designation: 'Assistant Professor' };
    const hodFaculty = { role: 'Faculty', staff_designation: 'HOD - CSE', is_hod: true, department_id: 1 };
    const deanFaculty = { role: 'Faculty', staff_designation: 'Dean - Research & Innovation', dean_scope: 'research', permissions: ['deans.research'] };
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.procurement), false);
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH['dean-portal']), false);
    assert.equal(hasModuleAccess(hodFaculty, ROUTE_ACCESS_BY_PATH.procurement), true);
    assert.equal(hasModuleAccess(deanFaculty, ROUTE_ACCESS_BY_PATH['dean-portal']), true);

    // Role-strict main navigation checks (no 403 Settings or irrelevant operational modules)
    const parent = { role: 'Parent' };
    assert.equal(hasModuleAccess(parent, ROUTE_ACCESS_BY_PATH.dashboard), true);
    assert.equal(hasModuleAccess(parent, ROUTE_ACCESS_BY_PATH.events), true);
    assert.equal(hasModuleAccess(parent, ROUTE_ACCESS_BY_PATH.settings), false);
    assert.equal(hasModuleAccess(parent, ROUTE_ACCESS_BY_PATH.fees), false);

    assert.equal(hasModuleAccess(student, ROUTE_ACCESS_BY_PATH.settings), false);
    assert.equal(hasModuleAccess(student, ROUTE_ACCESS_BY_PATH.payroll), false);

    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.library), false);
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.transport), false);
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.sports), false);
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.placements), false);
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.certificates), false);
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.settings), false);
    assert.equal(hasModuleAccess(regularFaculty, ROUTE_ACCESS_BY_PATH.assignments), true);
    assert.equal(hasModuleAccess(hodFaculty, ROUTE_ACCESS_BY_PATH.placements), true);
    assert.equal(hasModuleAccess(hodFaculty, ROUTE_ACCESS_BY_PATH.library), false);

    // Scoped Deans / Vice Principal do not inherit unrelated regular-Faculty operational modules
    assert.equal(hasModuleAccess(deanFaculty, ROUTE_ACCESS_BY_PATH.assignments), false);
    assert.equal(hasModuleAccess(deanFaculty, ROUTE_ACCESS_BY_PATH.library), false);
    assert.equal(hasModuleAccess(deanFaculty, ROUTE_ACCESS_BY_PATH.reports), true);
    const deanStudentAffairs = { role: 'Faculty', staff_designation: 'Dean - Student Affairs', dean_scope: 'student_affairs', permissions: ['deans.student_affairs'] };
    assert.equal(hasModuleAccess(deanStudentAffairs, ROUTE_ACCESS_BY_PATH.hostel), true);
    assert.equal(hasModuleAccess(deanStudentAffairs, ROUTE_ACCESS_BY_PATH.sports), true);
    assert.equal(hasModuleAccess(deanStudentAffairs, ROUTE_ACCESS_BY_PATH.exams), false);
    const vp = { role: 'Faculty', staff_designation: 'Vice Principal', is_vice_principal: true, permissions: ['deans.academics'] };
    assert.equal(hasModuleAccess(vp, ROUTE_ACCESS_BY_PATH['dean-portal']), true);
    assert.equal(hasModuleAccess(vp, ROUTE_ACCESS_BY_PATH.courses), true);
    assert.equal(hasModuleAccess(vp, ROUTE_ACCESS_BY_PATH.assignments), false);

    // Operational designation isolation (Finance Controller vs Exam, IT/Transport vs Settings, PD)
    const finController = { role: 'Staff', staff_designation: 'Finance Controller' };
    assert.equal(hasModuleAccess(finController, ROUTE_ACCESS_BY_PATH.fees), true);
    assert.equal(hasModuleAccess(finController, ROUTE_ACCESS_BY_PATH['audit-logs']), true);
    assert.equal(hasModuleAccess(finController, ROUTE_ACCESS_BY_PATH.exams), false);
    assert.equal(hasModuleAccess(finController, ROUTE_ACCESS_BY_PATH.settings), false);

    const itTransport = { role: 'Staff', staff_designation: 'IT Administrator & Transport Officer' };
    assert.equal(hasModuleAccess(itTransport, ROUTE_ACCESS_BY_PATH.transport), true);
    assert.equal(hasModuleAccess(itTransport, ROUTE_ACCESS_BY_PATH.procurement), true);
    assert.equal(hasModuleAccess(itTransport, ROUTE_ACCESS_BY_PATH.settings), false);

    const physicalDirector = { role: 'Faculty', staff_designation: 'Physical Director' };
    assert.equal(hasModuleAccess(physicalDirector, ROUTE_ACCESS_BY_PATH.settings), false);
    assert.equal(hasModuleAccess(physicalDirector, ROUTE_ACCESS_BY_PATH.students), false);
    assert.equal(hasModuleAccess(chairman, ROUTE_ACCESS_BY_PATH.settings), false);

    const cao = { role: 'Staff', staff_designation: 'Chief Administrative Officer', is_institution_leader: true };
    assert.equal(hasModuleAccess(cao, ROUTE_ACCESS_BY_PATH.settings), true);
    assert.equal(hasModuleAccess(cao, ROUTE_ACCESS_BY_PATH.assignments), false);
  });

  it('verifies production dist bundle integrity when built', (t) => {
    const distHtmlPath = path.join(frontendRoot, 'dist', 'index.html');
    if (!fs.existsSync(distHtmlPath)) {
      t.skip('dist/index.html not built yet');
      return;
    }
    const html = fs.readFileSync(distHtmlPath, 'utf8');
    assert.match(html, /<div id="root"><\/div>/);
    const assetMatches = [...html.matchAll(/(src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[2]);
    assert.ok(assetMatches.length >= 2, 'Expected compiled JS and CSS assets in dist/index.html');
    for (const relAsset of assetMatches) {
      const fullAsset = path.join(frontendRoot, 'dist', relAsset.replace(/^\//, ''));
      assert.ok(fs.existsSync(fullAsset), `Missing built asset: ${relAsset}`);
    }
  });
});
