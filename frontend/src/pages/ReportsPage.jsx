import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../services/api';
import { useAuth, useDepartmentScope } from '../context/hooks';
import { isAdmissionUser, isCoeUser, isFinanceControllerUser, isFinanceUser, isHostelUser, isHrPlacementUser, isLibraryUser, isTreasurerUser } from '../utils/roles';
import { LoadingSpinner, PageHeader } from '../components/UI';

const COE_REPORT_TYPES = [
  { id: 'attendance', label: 'Attendance & Eligibility Report' },
  { id: 'exams', label: 'Examination & GPA/CGPA Report' },
  { id: 'end_sem_subject_wise', label: 'Subject-wise Exam Report (End Semester Examination)' },
  { id: 'end_sem_dept_wise', label: 'Dept-wise Exam Report (End Semester Examination)' },
];

const FINANCE_REPORT_TYPES = [
  { id: 'fees', label: 'Fee Collection & Pending Dues Report' },
  { id: 'dept_fees', label: 'Department-wise Fee Summary Report' },
  { id: 'fee_payments', label: 'Fee Payment Receipts & Transactions Report' },
  { id: 'payroll', label: 'Payroll Disbursement Report' },
];

const LIBRARY_REPORT_TYPES = [
  { id: 'library', label: 'Library Circulation & Transactions Report' },
  { id: 'library_catalog', label: 'Library Book Inventory & Availability Report' },
  { id: 'library_overdue', label: 'Overdue Books & Fine Dues Report' },
  { id: 'library_category_summary', label: 'Category-wise Library Holdings Summary' },
];

const HR_PLACEMENT_REPORT_TYPES = [
  { id: 'placements', label: 'Placement Drive & Student Offers Report' },
  { id: 'placement_company_summary', label: 'Company & Recruitment Drive Summary' },
  { id: 'staff_directory', label: 'HR Staff & Faculty Roster Report' },
  { id: 'staff_attendance', label: 'Staff Attendance & Punctuality Report' },
  { id: 'staff_leaves', label: 'Staff Leave Requests & Approvals Report' },
  { id: 'payroll', label: 'Payroll Disbursement Report' },
  { id: 'students', label: 'Student Strength & Placement Pool Report' },
  { id: 'attendance', label: 'Student Attendance & Eligibility Report' },
];

const HOSTEL_REPORT_TYPES = [
  { id: 'hostel', label: 'Hostel Rooms & Bed Occupancy Report' },
  { id: 'hostel_summary', label: 'Hostel Block Utilization Summary' },
  { id: 'hostel_allocations', label: 'Hostel Residents & Bed Allotment Roster' },
  { id: 'hostel_complaints', label: 'Hostel Maintenance & Complaints Report' },
  { id: 'hostel_logs', label: 'Hostel Gate Entry / Exit Logs Report' },
];

const ADMISSION_REPORT_TYPES = [
  { id: 'admissions', label: 'Admissions Pipeline Report' },
  { id: 'students', label: 'Student Enrollment & Roster Report' },
];

const DEAN_RESEARCH_REPORTS = [
  { id: 'students', label: 'Student Strength Report' },
  { id: 'placements', label: 'Placement Drive Report' },
];

const DEAN_SA_REPORTS = [
  { id: 'students', label: 'Student Strength Report' },
  { id: 'attendance', label: 'Attendance & Eligibility Report' },
  { id: 'hostel', label: 'Hostel Rooms & Occupancy Report' },
  { id: 'hostel_summary', label: 'Hostel Block Utilization Summary' },
];

const BASE_REPORT_TYPES = [
  { id: 'students', label: 'Student Strength Report' },
  { id: 'attendance', label: 'Attendance & Eligibility Report' },
  { id: 'fees', label: 'Fees Report (Own Dept Collection & Dues)', financial: 'fees' },
  { id: 'dept_fees', label: 'Department-wise Fee Summary Report', financial: 'fees' },
  { id: 'fee_payments', label: 'Fee Payment Receipts & Transactions Report', financial: 'fees' },
  { id: 'exams', label: 'Examination & GPA/CGPA Report' },
  { id: 'exam_class_wise', label: 'Class-wise Exam Report (All Exams)' },
  { id: 'exam_subject_wise', label: 'Subject-wise Exam Report (All Exams)' },
  { id: 'admissions', label: 'Admissions Pipeline Report' },
  { id: 'staff_directory', label: 'HR Staff & Faculty Roster Report', financial: 'payroll' },
  { id: 'staff_attendance', label: 'Staff Attendance & Punctuality Report', financial: 'payroll' },
  { id: 'staff_leaves', label: 'Staff Leave Requests & Approvals Report', financial: 'payroll' },
  { id: 'payroll', label: 'Payroll Disbursement Report', financial: 'payroll' },
  { id: 'placements', label: 'Placement Drive Report' },
  { id: 'placement_company_summary', label: 'Company & Recruitment Drive Summary' },
  { id: 'library', label: 'Library Circulation Report' },
  { id: 'library_catalog', label: 'Library Book Inventory & Availability Report' },
  { id: 'library_overdue', label: 'Library Overdue & Fine Dues Report' },
  { id: 'library_category_summary', label: 'Library Category-wise Summary Report' },
  { id: 'hostel', label: 'Hostel Rooms & Occupancy Report' },
  { id: 'hostel_summary', label: 'Hostel Block Utilization Summary' },
  { id: 'hostel_allocations', label: 'Hostel Residents & Allotment Roster' },
  { id: 'hostel_complaints', label: 'Hostel Maintenance & Complaints Report' },
  { id: 'hostel_logs', label: 'Hostel Gate Entry / Exit Logs Report' },
  { id: 'transport', label: 'Transport Route Report' },
];

export default function ReportsPage() {
  const { user } = useAuth();
  const isCoe = isCoeUser(user);
  const isFinance = isFinanceUser(user) || isFinanceControllerUser(user) || isTreasurerUser(user);
  const isLibrary = isLibraryUser(user);
  const isHrPlacement = isHrPlacementUser(user);
  const isHostel = isHostelUser(user);
  const isAdmission = isAdmissionUser(user);
  const { departments, selectedDeptId, setSelectedDeptId, isGlobalScope } = useDepartmentScope();
  const [type, setType] = useState(
    isCoe ? 'attendance' : (isFinance ? 'fees' : (isLibrary ? 'library' : (isHrPlacement ? 'placements' : (isHostel ? 'hostel' : (isAdmission ? 'admissions' : 'students')))))
  );
  const [examId, setExamId] = useState('');
  const [exams, setExams] = useState([]);
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  const departmentId = (isCoe || isLibrary) ? '' : (selectedDeptId || '');
  const isExamReport = ['exams', 'exam_class_wise', 'exam_subject_wise'].includes(type);
  const desig = String(user?.staff_designation || '').toLowerCase();
  const canSeeFees = user?.role === 'Admin' || user?.is_institution_leader || user?.is_hod || isFinance;
  const canSeePayroll = user?.role === 'Admin' || user?.is_institution_leader || user?.is_hod || (user?.role === 'Staff' && /hr|finance|account/.test(desig));

  const visibleReportTypes = isCoe
    ? COE_REPORT_TYPES
    : isFinance
      ? FINANCE_REPORT_TYPES
      : isLibrary
        ? LIBRARY_REPORT_TYPES
        : isHrPlacement
          ? HR_PLACEMENT_REPORT_TYPES
          : isHostel
            ? HOSTEL_REPORT_TYPES
            : isAdmission
              ? ADMISSION_REPORT_TYPES
              : user?.dean_scope === 'research'
                ? DEAN_RESEARCH_REPORTS
                : user?.dean_scope === 'student_affairs'
                  ? DEAN_SA_REPORTS
                  : BASE_REPORT_TYPES.filter((rt) => {
                      if (rt.financial === 'fees') return canSeeFees;
                      if (rt.financial === 'payroll') return canSeePayroll;
                      if (user?.role === 'Faculty' && !user?.is_hod && !user?.dean_scope && !user?.is_vice_principal) {
                        return ['students', 'attendance', 'exams', 'exam_class_wise', 'exam_subject_wise', 'placements'].includes(rt.id);
                      }
                      return true;
                    });

  const isResearchDean = user?.dean_scope === 'research';
  const isStudentAffairsDean = user?.dean_scope === 'student_affairs';
  const isRegularFaculty = user?.role === 'Faculty' && !user?.is_hod && !user?.dean_scope && !user?.is_vice_principal;

  useEffect(() => {
    if (isCoe && !COE_REPORT_TYPES.some((r) => r.id === type)) {
      setType('attendance');
    } else if (isFinance && !FINANCE_REPORT_TYPES.some((r) => r.id === type)) {
      setType('fees');
    } else if (isLibrary && !LIBRARY_REPORT_TYPES.some((r) => r.id === type)) {
      setType('library');
    } else if (isHrPlacement && !HR_PLACEMENT_REPORT_TYPES.some((r) => r.id === type)) {
      setType('placements');
    } else if (isHostel && !HOSTEL_REPORT_TYPES.some((r) => r.id === type)) {
      setType('hostel');
    } else if (isAdmission && !ADMISSION_REPORT_TYPES.some((r) => r.id === type)) {
      setType('admissions');
    } else if (isResearchDean && !DEAN_RESEARCH_REPORTS.some((r) => r.id === type)) {
      setType('students');
    } else if (isStudentAffairsDean && !DEAN_SA_REPORTS.some((r) => r.id === type)) {
      setType('students');
    } else if (isRegularFaculty && !['students', 'attendance', 'exams', 'exam_class_wise', 'exam_subject_wise', 'placements'].includes(type)) {
      setType('students');
    }
  }, [isCoe, isFinance, isLibrary, isHrPlacement, isHostel, isAdmission, isResearchDean, isStudentAffairsDean, isRegularFaculty, type]);

  useEffect(() => {
    if (!isCoe && !isFinance && !isLibrary && !isHrPlacement && !isHostel && !isAdmission && !isResearchDean && !isStudentAffairsDean) {
      apiFetch('/exams').then((res) => setExams(res.exams || [])).catch(() => {});
    }
  }, [isCoe, isFinance, isLibrary, isHrPlacement, isHostel, isAdmission, isResearchDean, isStudentAffairsDean]);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (!isCoe && !isLibrary && departmentId) params.set('department_id', departmentId);
    if (!isCoe && !isLibrary && !isHrPlacement && !isHostel && isExamReport && examId) params.set('exam_id', examId);
    const qs = params.toString() ? `?${params.toString()}` : '';
    apiFetch(`/reports/${type}${qs}`)
      .then((res) => {
        setRows(res.data || []);
        setSummary(res.summary || null);
      })
      .catch(() => {
        setRows([]);
        setSummary(null);
      })
      .finally(() => setLoading(false));
  }, [type, departmentId, examId, isExamReport, isCoe, isLibrary, isHrPlacement, isHostel]);

  const exportQuery = (isCoe || isLibrary) ? '' : `department_id=${departmentId}${!isHrPlacement && !isHostel && isExamReport && examId ? `&exam_id=${examId}` : ''}`;
  const headers = rows.length ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Analytics Center"
        subtitle={isCoe
          ? 'COE Reports: Attendance & Eligibility, Examination GPA/CGPA, and End Semester Subject & Department Reports'
          : isFinance
            ? 'Finance & Accounts Reports: Fee Collections, Pending Dues, Payment Receipts & Payroll Disbursements'
            : isLibrary
              ? 'Library Reports: Book Inventory, Circulation Transactions, Overdue & Fine Dues & Category Summaries'
              : isHrPlacement
                ? 'HR & Training & Placement Reports: Campus Recruitment Drives, Staff Roster, Attendance, Leaves & Payroll'
                : isHostel
                  ? 'Hostel & Student Welfare Reports: Rooms, Bed Occupancy, Residents Roster, Complaints & Gate Logs'
                  : 'Filter operational, fee & all-exam analytics by department and export to Excel, CSV, or Print'}
        actions={
          <div className="flex flex-wrap gap-2 no-print">
            <button onClick={() => downloadWithAuth(`/reports/${type}/export?format=xlsx${exportQuery ? `&${exportQuery}` : ''}`, `campusconnect-${type}.xlsx`)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
              <Download className="w-4 h-4" /> Excel (.xlsx)
            </button>
            <button onClick={() => downloadWithAuth(`/reports/${type}/export?format=csv${exportQuery ? `&${exportQuery}` : ''}`, `campusconnect-${type}.csv`)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold">
              <Download className="w-4 h-4" /> CSV
            </button>
            <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
              <Printer className="w-4 h-4" /> Print / PDF
            </button>
          </div>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-3 items-center no-print">
        <select value={type} onChange={(e) => setType(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold">
          {visibleReportTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.label}</option>)}
        </select>
        {!isCoe && !isLibrary && (
          <>
            <select
              value={departmentId}
              disabled={!isGlobalScope}
              onChange={(e) => setSelectedDeptId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs disabled:bg-slate-100 disabled:text-slate-600"
            >
              {isGlobalScope && <option value="">All Departments</option>}
              {departments.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
            </select>
            {isExamReport && (
              <select value={examId} onChange={(e) => setExamId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium">
                <option value="">All Exams</option>
                {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name} ({ex.exam_type})</option>)}
              </select>
            )}
          </>
        )}
        <span className="text-xs text-slate-500 ml-auto">{rows.length} records</span>
      </div>

      {summary && (type === 'fees' || type === 'dept_fees') && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Billed</div><div className="text-lg font-bold text-[#0F294A]">₹{summary.totalBilled?.toLocaleString('en-IN')}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Collected</div><div className="text-lg font-bold text-emerald-700">₹{summary.totalCollected?.toLocaleString('en-IN')}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Pending Dues</div><div className="text-lg font-bold text-rose-600">₹{summary.totalPending?.toLocaleString('en-IN')}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">{type === 'dept_fees' ? 'Departments' : 'Paid / Due Records'}</div><div className="text-lg font-bold text-slate-800">{type === 'dept_fees' ? summary.paidCount : `${summary.paidCount} / ${summary.dueCount}`}</div></div>
        </div>
      )}

      {summary && type === 'fee_payments' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Receipts</div><div className="text-lg font-bold text-[#0F294A]">{summary.transactionCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Amount Received</div><div className="text-lg font-bold text-emerald-700">₹{summary.totalCollected?.toLocaleString('en-IN')}</div></div>
        </div>
      )}

      {summary && type === 'payroll' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Gross Payroll</div><div className="text-lg font-bold text-[#0F294A]">₹{summary.totalGross?.toLocaleString('en-IN')}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Net Payable</div><div className="text-lg font-bold text-emerald-700">₹{summary.totalNet?.toLocaleString('en-IN')}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Tax Deducted</div><div className="text-lg font-bold text-amber-700">₹{summary.totalTax?.toLocaleString('en-IN')}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Paid / Pending Payslips</div><div className="text-lg font-bold text-slate-800">{summary.paidCount} / {summary.pendingCount}</div></div>
        </div>
      )}

      {summary && ['exam_class_wise', 'exam_subject_wise', 'end_sem_subject_wise', 'end_sem_dept_wise'].includes(type) && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Exams Covered</div><div className="text-lg font-bold text-[#0F294A]">{summary.distinctExams}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Report Groups</div><div className="text-lg font-bold text-slate-800">{summary.groupCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Average Pass %</div><div className="text-lg font-bold text-emerald-700">{summary.avgPassPct}%</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Highest Score</div><div className="text-lg font-bold text-blue-700">{summary.highestMarks}</div></div>
        </div>
      )}

      {summary && ['library', 'library_overdue'].includes(type) && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Transactions</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalTransactions}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Currently Issued</div><div className="text-lg font-bold text-sky-700 tabular-nums">{summary.issuedCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Overdue</div><div className="text-lg font-bold text-rose-600 tabular-nums">{summary.overdueCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Fines</div><div className="text-lg font-bold text-amber-700 tabular-nums">₹{Number(summary.totalFines || 0).toLocaleString('en-IN')}</div></div>
        </div>
      )}

      {summary && ['library_catalog', 'library_category_summary'].includes(type) && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Book Titles</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalTitles}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Copies</div><div className="text-lg font-bold text-slate-800 tabular-nums">{summary.totalCopies}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Available Copies</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.availableCopies}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Issued Copies</div><div className="text-lg font-bold text-amber-700 tabular-nums">{summary.issuedCopies}</div></div>
        </div>
      )}

      {summary && ['placements', 'placement_company_summary'].includes(type) && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">{type === 'placements' ? 'Applications' : 'Recruitment Drives'}</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalRecords}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Selected / Offers</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.placedCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Highest Package</div><div className="text-lg font-bold text-blue-700 tabular-nums">{summary.highestLpa} LPA</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Average Package</div><div className="text-lg font-bold text-sky-700 tabular-nums">{summary.avgLpa} LPA</div></div>
        </div>
      )}

      {summary && type === 'staff_directory' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Staff</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalStaff}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Teaching Faculty</div><div className="text-lg font-bold text-blue-700 tabular-nums">{summary.facultyCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Non-Teaching Staff</div><div className="text-lg font-bold text-slate-800 tabular-nums">{summary.nonTeachingCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Active Employees</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.activeCount}</div></div>
        </div>
      )}

      {summary && type === 'staff_attendance' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Employees Tracked</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.staffCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Records Marked</div><div className="text-lg font-bold text-slate-800 tabular-nums">{summary.totalDaysMarked}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Present / Late</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.totalPresent}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Average Attendance</div><div className="text-lg font-bold text-blue-700 tabular-nums">{summary.avgAttendancePct}%</div></div>
        </div>
      )}

      {summary && type === 'staff_leaves' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Leave Requests</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalRequests}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Approved</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.approvedCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Pending Approval</div><div className="text-lg font-bold text-amber-700 tabular-nums">{summary.pendingCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Leave Days</div><div className="text-lg font-bold text-slate-800 tabular-nums">{summary.totalLeaveDays}</div></div>
        </div>
      )}

      {summary && ['hostel', 'hostel_summary'].includes(type) && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Rooms</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalRooms}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Capacity</div><div className="text-lg font-bold text-slate-800 tabular-nums">{summary.totalCapacity}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Occupied Beds</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.occupiedBeds}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Vacant Beds</div><div className="text-lg font-bold text-sky-700 tabular-nums">{summary.vacantBeds}</div></div>
        </div>
      )}

      {summary && type === 'hostel_allocations' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Allotments</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalRecords}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Active Residents</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.activeCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Vacated</div><div className="text-lg font-bold text-slate-700 tabular-nums">{summary.vacatedCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Fee Paid</div><div className="text-lg font-bold text-blue-700 tabular-nums">{summary.paidCount}</div></div>
        </div>
      )}

      {summary && type === 'hostel_complaints' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Complaints</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalComplaints}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Open</div><div className="text-lg font-bold text-rose-600 tabular-nums">{summary.openCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">In Progress</div><div className="text-lg font-bold text-amber-700 tabular-nums">{summary.inProgressCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Resolved</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.resolvedCount}</div></div>
        </div>
      )}

      {summary && type === 'hostel_logs' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Total Gate Logs</div><div className="text-lg font-bold text-[#0F294A] tabular-nums">{summary.totalLogs}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Gate In</div><div className="text-lg font-bold text-emerald-700 tabular-nums">{summary.inCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Gate Out</div><div className="text-lg font-bold text-amber-700 tabular-nums">{summary.outCount}</div></div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4"><div className="text-[11px] text-slate-500">Roll Call Attendance</div><div className="text-lg font-bold text-blue-700 tabular-nums">{summary.attCount}</div></div>
        </div>
      )}

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          {rows.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">No data matches the selected filter.</p>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>{headers.map((h) => <th key={h} className="p-3 capitalize">{h.replace(/_/g, ' ')}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, idx) => (
                  <tr key={idx}>
                    {headers.map((h) => <td key={h} className="p-3">{String(row[h] ?? '-')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
