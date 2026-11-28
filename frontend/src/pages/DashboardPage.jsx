import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, GraduationCap, Briefcase, BookOpen, UserPlus,
  CalendarCheck, CreditCard, Award, Home, Library, ClipboardList,
  ArrowUpRight, FileCheck2, Trophy, Megaphone, Wallet
} from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useDepartmentScope } from '../context/hooks';
import { ROUTE_ACCESS_BY_PATH } from '../config/navigation';
import { getOperationalStaffKey, hasModuleAccess, isPhysicalDirectorUser } from '../utils/roles';
import { LoadingSpinner, PageHeader, StatCard, StatusBadge } from '../components/UI';
import OperationalStaffDashboard from '../components/OperationalStaffDashboard';

const DashboardCharts = lazy(() => import('../components/DashboardCharts'));

export default function DashboardPage() {
  const { user } = useAuth();
  const { selectedDeptId, activeDepartment } = useDepartmentScope();
  const isPhysicalDirector = isPhysicalDirectorUser(user);
  const [data, setData] = useState(null);
  const [sportsData, setSportsData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = selectedDeptId ? `?department_id=${selectedDeptId}` : '';
    Promise.all([
      apiFetch(`/dashboard/summary${qs}`),
      isPhysicalDirector ? apiFetch('/sports/overview') : Promise.resolve(null),
    ])
      .then(([dashRes, spRes]) => {
        setData(dashRes);
        setSportsData(spRes);
      })
      .finally(() => setLoading(false));
  }, [selectedDeptId, isPhysicalDirector]);

  if (loading) return <LoadingSpinner label="Loading dashboard analytics..." />;
  if (!data) return null;

  if (data.role === 'Dean') {
    const k = data.kpis || {};
    return (
      <div className="space-y-6">
        <PageHeader
          title={`${user?.staff_designation || 'Dean'} Portal — ${user?.full_name}`}
          subtitle={`Scoped Executive Analytics (${String(data.deanScope || 'academics').replace('_', ' ').toUpperCase()})`}
          actions={
            <Link to="/dean-portal" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
              Open Dean Governance Center
            </Link>
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Active Students" value={k.totalStudents} subtitle={`${k.totalCourses} engineering courses`} icon={Users} accent="blue" />
          <StatCard title="R&D Submissions" value={k.researchTotal} subtitle={`${k.researchActive} sanctioned/published`} icon={BookOpen} accent="indigo" />
          <StatCard title="Sanctioned Grants" value={`₹${Number(k.researchGrants || 0).toLocaleString('en-IN')}`} subtitle="Research & Innovation" icon={Award} accent="emerald" />
          <StatCard title="Open Grievances" value={k.openGrievances} subtitle={`${k.urgentGrievances} high/critical priority`} icon={ClipboardList} accent="amber" />
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-slate-900 mb-3">Executive Notices</h3>
          <div className="space-y-2">
            {(data.announcements || []).map((a) => (
              <div key={a.id} className="p-3 rounded-xl bg-sky-50/60 border border-sky-100">
                <div className="text-xs font-bold text-slate-900">{a.title}</div>
                <div className="text-xs text-slate-600 mt-0.5">{a.description}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (data.role === 'Parent') {
    const k = data.kpis;
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Parent / Guardian Portal — ${user?.full_name}`}
          subtitle={data.student ? `Ward: ${data.student.full_name} (${data.student.register_number}) • ${data.student.course_name} • Sem ${data.student.semester_number}` : 'Student Ward Monitoring'}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Ward Attendance" value={k.attendancePercentage !== null && k.attendancePercentage !== undefined ? `${k.attendancePercentage}%` : 'N/A'} subtitle={`${k.classesAttended}/${k.totalClasses} classes`} icon={CalendarCheck} accent="emerald" />
          <StatCard title="Pending Fees" value={`₹${Number(k.pendingFees || 0).toLocaleString('en-IN')}`} subtitle={`Paid: ₹${Number(k.paidFees || 0).toLocaleString('en-IN')}`} icon={CreditCard} accent="amber" />
          <StatCard title="Published CGPA" value={k.cgpa !== null && k.cgpa !== undefined ? k.cgpa : 'N/A'} subtitle={data.latestResult ? data.latestResult.exam_name : 'Pending exam results'} icon={Award} accent="blue" />
          <StatCard title="Department" value={data.student?.department_name || 'Engineering'} subtitle={`Section ${data.student?.section_name || 'A'}`} icon={GraduationCap} accent="sky" />
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-slate-900 mb-3">College Announcements for Parents & Students</h3>
          <div className="space-y-2">
            {data.announcements?.map((a) => (
              <div key={a.id} className="p-3 rounded-xl bg-sky-50/60 border border-sky-100">
                <div className="text-xs font-bold text-slate-900">{a.title}</div>
                <div className="text-xs text-slate-600 mt-0.5">{a.description}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (data.role === 'Student') {
    const k = data.kpis;
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Welcome back, ${data.student?.full_name || user?.full_name}`}
          subtitle={`${data.student?.register_number || ''} • ${data.student?.course_name || ''} • Semester ${data.student?.semester_number || ''}`}
          actions={
            <Link to="/certificates" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
              Download Certificates
            </Link>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Attendance" value={k.attendancePercentage !== null && k.attendancePercentage !== undefined ? `${k.attendancePercentage}%` : 'N/A'} subtitle={`${k.classesAttended}/${k.totalClasses} classes`} icon={CalendarCheck} accent="emerald" />
          <StatCard title="Pending Fees" value={`₹${Number(k.pendingFees).toLocaleString('en-IN')}`} subtitle={`Paid: ₹${Number(k.paidFees).toLocaleString('en-IN')}`} icon={CreditCard} accent="amber" />
          <StatCard title="Current CGPA" value={k.cgpa !== null && k.cgpa !== undefined ? k.cgpa : 'N/A'} subtitle={data.latestResult ? `Latest: ${data.latestResult.exam_name}` : 'No published results yet'} icon={Award} accent="blue" />
          <StatCard title="Pending Tasks" value={k.pendingAssignments} subtitle={`${k.booksIssued} library book(s) issued`} icon={FileCheck2} accent="sky" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-3">Upcoming Examinations</h3>
            <div className="divide-y divide-slate-100">
              {data.upcomingExams?.length ? data.upcomingExams.map((ex) => (
                <div key={ex.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-slate-800">{ex.subject_code} - {ex.subject_name}</div>
                    <div className="text-xs text-slate-500">{ex.exam_name} • Hall: {ex.hall_name}</div>
                  </div>
                  <div className="text-right text-xs font-semibold text-blue-700">
                    <div>{ex.exam_date}</div>
                    <div>{ex.start_time} - {ex.end_time}</div>
                  </div>
                </div>
              )) : <p className="text-xs text-slate-500 py-4">No upcoming exams.</p>}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-3">Campus Services & Notices</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-700">Hostel Allotment</div>
                <div className="text-slate-600 mt-1">{data.hostel ? `${data.hostel.hostel_name} • Room ${data.hostel.room_number}` : 'Day Scholar'}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-700">Transport Route</div>
                <div className="text-slate-600 mt-1">{data.transport ? `${data.transport.route_number} (${data.transport.stop_name})` : 'Not Assigned'}</div>
              </div>
            </div>
            <div className="space-y-2">
              {data.announcements?.map((a) => (
                <div key={a.id} className="p-3 rounded-xl bg-sky-50/60 border border-sky-100">
                  <div className="text-xs font-bold text-slate-900">{a.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5 line-clamp-2">{a.description}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isPhysicalDirector && sportsData) {
    const pendingJoins = (sportsData.joinRequests || []).length;
    const activeAthletes = (sportsData.deptSportsStudents || []).length;
    const issuedGear = (sportsData.issues || []).filter((i) => i.status === 'Issued').length;
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Physical Director Portal — ${user?.full_name}`}
          subtitle="Sports disciplines, college teams, athlete approvals, tournaments, and equipment inventory"
          actions={
            <div className="flex gap-2">
              <Link to="/sports" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                <Trophy className="w-3.5 h-3.5" /> Open Sports Portal
              </Link>
              <Link to="/events" className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold">Events & Notices</Link>
            </div>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Sports Disciplines" value={(sportsData.sports || []).length} subtitle={`${(sportsData.teams || []).length} college teams`} icon={Trophy} accent="blue" />
          <StatCard title="Approved Athletes" value={activeAthletes} subtitle="Across campus teams" icon={Users} accent="emerald" />
          <StatCard title="Pending Join Requests" value={pendingJoins} subtitle="Awaiting approval" icon={ClipboardList} accent="amber" />
          <StatCard title="Issued Equipment" value={issuedGear} subtitle={`${(sportsData.equipment || []).length} inventory items`} icon={Award} accent="sky" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-slate-900 text-sm">Upcoming & Recent Tournaments</h3>
              <Link to="/sports" className="text-xs font-semibold text-blue-700 hover:underline">Manage →</Link>
            </div>
            <div className="divide-y divide-slate-100">
              {(sportsData.tournaments || []).slice(0, 5).map((tr) => (
                <div key={tr.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-800">{tr.title}</div>
                    <div className="text-slate-500">{tr.sport_name} • {tr.venue}</div>
                  </div>
                  <StatusBadge status={tr.result || 'Upcoming'} />
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-slate-900 text-sm">Campus Announcements</h3>
              <Link to="/events" className="text-xs font-semibold text-blue-700 hover:underline">View all →</Link>
            </div>
            <div className="space-y-2">
              {(data.announcements || []).map((a) => (
                <div key={a.id} className="p-3 rounded-xl bg-sky-50/60 border border-sky-100">
                  <div className="text-xs font-bold text-slate-900">{a.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5 line-clamp-2">{a.description}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (data.role === 'Faculty') {
    const k = data.kpis;
    return (
      <div className="space-y-6">
        <PageHeader
          title={`${data.departmentScope?.isHod ? 'HOD' : 'Faculty'} Portal — ${user?.full_name}`}
          subtitle={`${user?.staff_designation || 'Academic & Evaluation Workspace'}${data.departmentScope?.departmentName ? ` • Scoped to ${data.departmentScope.departmentName} (${k.departmentStudents ?? 0} Active Students)` : ''}`}
          actions={
            <div className="flex gap-2">
              <Link to="/attendance" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">Mark Attendance</Link>
              <Link to="/assignments" className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold">Assignments</Link>
            </div>
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Assigned Subjects" value={k.assignedSubjects} icon={BookOpen} accent="blue" />
          <StatCard title="Scheduled Slots" value={k.scheduledClasses} icon={ClipboardList} accent="sky" />
          <StatCard title="Total Assignments" value={k.totalAssignments} icon={FileCheck2} accent="emerald" />
          <StatCard title="Pending Evaluations" value={k.pendingEvaluations} icon={CalendarCheck} accent="amber" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-3">Assigned Subjects & Sections</h3>
            <div className="divide-y divide-slate-100">
              {data.allocatedSubjects?.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-slate-800">{s.code} - {s.subject_name}</div>
                    <div className="text-xs text-slate-500">{s.course_name} • Sem {s.semester_number} • Sec {s.section_name}</div>
                  </div>
                  <Link to="/attendance" className="text-xs text-blue-700 font-semibold hover:underline">Attendance →</Link>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-3">Weekly Schedule</h3>
            <div className="divide-y divide-slate-100">
              {data.timetableToday?.map((t) => (
                <div key={t.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-[#0F294A]">{t.day_of_week}</span> • {t.start_time}-{t.end_time}
                    <div className="text-slate-600">{t.subject_code} {t.subject_name} (Sec {t.section_name})</div>
                  </div>
                  <span className="px-2 py-1 rounded bg-slate-100 font-semibold text-slate-700">{t.room_number}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Admin & Staff Dashboard
  const k = data.kpis;
  const quickActions = [
    { ...ROUTE_ACCESS_BY_PATH.students, label: 'Students', icon: Users },
    { ...ROUTE_ACCESS_BY_PATH.admissions, label: 'Admissions', icon: UserPlus },
    { ...ROUTE_ACCESS_BY_PATH.fees, label: 'Fees & Finance', icon: CreditCard },
    { ...ROUTE_ACCESS_BY_PATH.procurement, label: 'Procurement', icon: Award },
    { ...ROUTE_ACCESS_BY_PATH.attendance, label: 'Attendance', icon: CalendarCheck },
    { ...ROUTE_ACCESS_BY_PATH.certificates, label: 'Certificates', icon: Award },
    { ...ROUTE_ACCESS_BY_PATH.events, label: 'Events & Notices', icon: Megaphone },
    { ...ROUTE_ACCESS_BY_PATH.payroll, label: 'Payroll', icon: Wallet },
    { ...ROUTE_ACCESS_BY_PATH.reports, label: 'Reports & Export', icon: ClipboardList },
  ].filter((qa) => hasModuleAccess(user, qa));

  if (getOperationalStaffKey(user) && data.staffOperations) {
    return <OperationalStaffDashboard user={user} data={data} quickActions={quickActions} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          user?.role === 'Management'
            ? `Executive Governance Portal — ${user?.staff_designation || 'Board'}`
            : user?.role === 'Staff'
            ? `Staff Portal — ${user?.staff_designation || 'Operations'}`
            : 'Admin Executive Dashboard'
        }
        subtitle={activeDepartment
          ? `Department Focus: ${activeDepartment.code} — ${activeDepartment.name}`
          : 'Real-time campus-wide academics, admissions, finance, and operations overview'}
        actions={
          <div className="flex flex-wrap gap-2">
            {quickActions.slice(0, 3).map((qa) => (
              <Link
                key={qa.to}
                to={qa.to}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] hover:bg-[#1E3A8A] text-white text-xs font-semibold transition"
              >
                <qa.icon className="w-3.5 h-3.5" /> {qa.label}
              </Link>
            ))}
          </div>
        }
      />

      {data.pendingApprovals && (
        <div className="bg-white rounded-2xl border border-amber-200/80 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-[#0F294A]">Pending Institutional Approvals Queue</div>
          <div className="flex flex-wrap gap-2 text-xs">
            <Link to="/staff" className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 font-semibold text-amber-900">Leaves: {data.pendingApprovals.leaves}</Link>
            <Link to="/payroll" className="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 font-semibold text-indigo-900">Payroll: {data.pendingApprovals.payroll}</Link>
            <Link to="/fees" className="px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 font-semibold text-sky-900">Fee Concessions: {data.pendingApprovals.concessions}</Link>
            <Link to="/procurement" className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 font-semibold text-emerald-900">PRs: {data.pendingApprovals.purchaseRequests} • Invoices: {data.pendingApprovals.vendorInvoices}</Link>
            <Link to="/staff" className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 font-semibold text-slate-800">Hiring Reqs: {data.pendingApprovals.requisitions}</Link>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Students" value={k.totalStudents} subtitle={`${k.totalDepartments} Depts • ${k.totalCourses} Courses`} icon={GraduationCap} accent="blue" />
        <StatCard title="Faculty & Staff" value={k.totalFaculty + k.totalStaff} subtitle={`${k.totalFaculty} Faculty • ${k.totalStaff} Non-Teaching`} icon={Briefcase} accent="indigo" />
        <StatCard title="Attendance Rate" value={`${k.attendancePercentage}%`} subtitle={`${k.todayAttendancePresent}/${k.todayAttendanceTotal} marked latest day`} icon={CalendarCheck} accent="emerald" />
        <StatCard title="Fees Collected" value={`₹${Number(k.totalFeesCollected).toLocaleString('en-IN')}`} subtitle={`Pending: ₹${Number(k.pendingFees).toLocaleString('en-IN')}`} icon={CreditCard} accent="amber" />
      </div>

      {/* Secondary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Admissions" value={k.totalAdmissions} subtitle="Applications in pipeline" icon={UserPlus} accent="sky" />
        <StatCard title="Placements" value={`${k.placedStudents} Placed`} subtitle={`High: ${k.highestPackageLpa} LPA • Avg: ${k.avgPackageLpa} LPA`} icon={Award} accent="emerald" />
        <StatCard title="Hostel Occupancy" value={`${k.hostelOccupiedBeds}/${k.hostelTotalBeds}`} subtitle="Occupied beds across hostels" icon={Home} accent="blue" />
        <StatCard title="Library Catalog" value={k.libraryTotalBooks} subtitle={`${k.libraryIssuedBooks} books currently issued`} icon={Library} accent="rose" />
      </div>

      {/* Quick Actions Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Quick Campus Actions</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {quickActions.map((qa) => (
            <Link key={qa.label} to={qa.to} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-xs font-semibold text-slate-800 transition">
              <span className="flex items-center gap-2"><qa.icon className="w-4 h-4 text-blue-700" />{qa.label}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
            </Link>
          ))}
        </div>
      </div>

      {/* Charts */}
      <Suspense fallback={<div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm"><LoadingSpinner label="Loading analytics charts..." /></div>}>
        <DashboardCharts charts={data.charts} />
      </Suspense>

      {/* Tables Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-slate-900 text-sm">Recent Admissions</h3>
            <Link to="/admissions" className="text-xs font-semibold text-blue-700 hover:underline">View all</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-500 border-b border-slate-100">
                <tr><th className="py-2">App No</th><th className="py-2">Applicant</th><th className="py-2">Dept</th><th className="py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentAdmissions?.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 font-semibold text-slate-800">{a.application_number}</td>
                    <td className="py-2.5">{a.full_name}</td>
                    <td className="py-2.5">{a.dept_code}</td>
                    <td className="py-2.5"><StatusBadge status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-slate-900 text-sm">Upcoming Exams & Events</h3>
            <Link to="/events" className="text-xs font-semibold text-blue-700 hover:underline">Calendar</Link>
          </div>
          <div className="space-y-2.5">
            {data.upcomingExams?.map((ex) => (
              <div key={`ex-${ex.id}`} className="p-2.5 rounded-xl bg-slate-50 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-slate-900">{ex.name}</div>
                  <div className="text-slate-500">{ex.course_name} • {ex.exam_type}</div>
                </div>
                <span className="font-semibold text-blue-700">{ex.start_date}</span>
              </div>
            ))}
            {data.upcomingEvents?.map((ev) => (
              <div key={`ev-${ev.id}`} className="p-2.5 rounded-xl bg-sky-50/60 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-slate-900">{ev.title}</div>
                  <div className="text-slate-500">{ev.venue} • {ev.category}</div>
                </div>
                <span className="font-semibold text-sky-700">{ev.event_date}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Audit Activity */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <h3 className="font-bold text-slate-900 text-sm mb-3">Recent System Activities</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {data.recentActivities?.map((act) => (
            <div key={act.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
              <div className="font-bold text-[#0F294A]">{act.action}</div>
              <div className="text-slate-600 mt-0.5 truncate">{act.details}</div>
              <div className="text-[10px] text-slate-400 mt-1">{act.username} • {act.module}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
