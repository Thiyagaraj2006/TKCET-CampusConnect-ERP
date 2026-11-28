import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Edit2, Trash2, Calendar, Check, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { canMarkCentralStaffAttendance, isAdminOrCaoUser, isHrPlacementUser, isPrincipalUser } from '../utils/roles';
import { localDateOffset } from '../utils/dates';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, Pagination, StatusBadge } from '../components/UI';

const emptyStaff = {
  full_name: '', email: '', phone: '', address: '', department_id: '',
  staff_category: 'Faculty', designation: 'Assistant Professor', qualification: '',
  experience_years: 2, joining_date: localDateOffset(0), basic_salary: 55000, allowances: 10000, deductions: 2500, status: 'Active',
};

export default function StaffPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'Admin';
  const canManageDirectory = isAdminOrCaoUser(user);
  const isPrincipal = isPrincipalUser(user);
  const isHodUser = Boolean(user?.is_hod && user?.department_id);
  const isHrStaff = isHrPlacementUser(user);
  const canAccessRecruitment = isAdmin || user?.role === 'Management' || isPrincipal || canManageDirectory || isHodUser || isHrStaff;
  const isCentralAttMarker = canMarkCentralStaffAttendance(user);
  const canApproveLeaves = isAdmin || user?.is_hod || isPrincipal;

  const canEditAttendanceRow = (row) => (
    (isHodUser && row.department_id === user?.department_id) ||
    (isCentralAttMarker && !row.department_id)
  );

  const todayStr = localDateOffset(0);
  const yesterdayStr = localDateOffset(-1);

  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState('directory');
  const [staff, setStaff] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [governance, setGovernance] = useState(null);
  const [attendance, setAttendance] = useState([]);
  const [attDate, setAttDate] = useState(todayStr);
  const [leaves, setLeaves] = useState([]);
  const [recruitment, setRecruitment] = useState({ requisitions: [], applicants: [], canApproveRequisition: false, canManageRecruitment: false });
  const [reqModal, setReqModal] = useState(false);
  const [reqForm, setReqForm] = useState({ title: '', department_id: '', staff_category: 'Faculty', vacancies: 1, salary_band: '', justification: '' });
  const [appModal, setAppModal] = useState(false);
  const [appForm, setAppForm] = useState({ requisition_id: '', full_name: '', email: '', phone: '', qualification: '', experience_years: 2 });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [staffPage, setStaffPage] = useState(1);
  const [staffTotal, setStaffTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) {
      setSearch(q);
      setStaffPage(1);
    }
  }, [searchParams]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyStaff);
  const [leaveModal, setLeaveModal] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ leave_type: 'Casual Leave', start_date: '', end_date: '', days_count: 1, reason: '' });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sRes, dRes, lRes, gRes, recRes] = await Promise.all([
        apiFetch(`/staff?page=${staffPage}&limit=25&category=${categoryFilter}&search=${encodeURIComponent(search)}`),
        apiFetch('/academics/departments'),
        apiFetch('/staff/leaves/list'),
        apiFetch('/academics/governance'),
        apiFetch('/recruitment/overview').catch(() => ({ requisitions: [], applicants: [] })),
      ]);
      setStaff(sRes.data || []);
      setStaffTotal(sRes.total ?? (sRes.data || []).length);
      setDepartments(dRes.data || []);
      setLeaves(lRes.data || []);
      setGovernance(gRes);
      setRecruitment(recRes || { requisitions: [], applicants: [] });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadAttendance = async () => {
    const res = await apiFetch(`/staff/attendance/list?date=${attDate}`);
    setAttendance((res.data || []).map((r) => ({ ...r, status: r.status || 'Present' })));
  };

  useEffect(() => { loadAll(); }, [categoryFilter, search, staffPage]);
  useEffect(() => { if (tab === 'attendance') loadAttendance(); }, [tab, attDate]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/staff/${editingId}`, { method: 'PUT', body: form });
        toast.success('Employee updated');
      } else {
        await apiFetch('/staff', { method: 'POST', body: form });
        toast.success('Employee added');
      }
      setModalOpen(false);
      loadAll();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/staff/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Employee removed');
      setDeleteTarget(null);
      loadAll();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const saveAttendance = async () => {
    const editableRecords = attendance
      .filter(canEditAttendanceRow)
      .map((a) => ({ staff_id: a.staff_id || a.id, status: a.status }));
    if (editableRecords.length === 0) {
      toast.error('No staff records within your attendance authority are shown');
      return;
    }
    try {
      const res = await apiFetch('/staff/attendance/mark', {
        method: 'POST',
        body: { date: attDate, records: editableRecords },
      });
      toast.success(res.message);
      loadAttendance();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const applyLeave = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/staff/leaves', { method: 'POST', body: leaveForm });
      toast.success('Leave request submitted');
      setLeaveModal(false);
      loadAll();
    } catch (err) { toast.error(err.message); }
  };

  const updateLeave = async (id, status) => {
    let rejection_reason = '';
    if (status === 'Rejected') {
      rejection_reason = window.prompt('Enter mandatory leave rejection reason:') || '';
      if (!rejection_reason.trim()) return;
    }
    try {
      const res = await apiFetch(`/staff/leaves/${id}`, { method: 'PATCH', body: { status, rejection_reason } });
      toast.success(res.message || `Leave ${status}`);
      loadAll();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Staff & Faculty Management"
        subtitle="Manage teaching faculty, non-teaching staff, attendance, and leave approvals"
        actions={
          <div className="flex gap-2">
            {(user?.role === 'Faculty' || user?.role === 'Staff') && (
              <button onClick={() => setLeaveModal(true)} className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
                Apply Leave
              </button>
            )}
            {canManageDirectory && (
              <button onClick={() => { setEditingId(null); setForm(emptyStaff); setModalOpen(true); }} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                <Plus className="w-4 h-4" /> Add Employee
              </button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          ['directory', 'Employee Directory'],
          ['governance', 'TKCET Leadership & Org Chart'],
          ['attendance', 'Staff Attendance'],
          ['leaves', 'Leave Requests'],
          ...(canAccessRecruitment ? [['recruitment', 'HR Recruitment']] : []),
        ].map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === k ? 'bg-[#0F294A] text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'directory' && (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-3">
            <input value={search} onChange={(e) => { setSearch(e.target.value); setStaffPage(1); }} placeholder="Search employee ID, name, designation..." className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <select value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value); setStaffPage(1); }} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              <option value="">All Categories</option>
              <option value="Faculty">Faculty</option>
              <option value="Non-Teaching">Non-Teaching Staff</option>
            </select>
          </div>
          {loading ? <LoadingSpinner /> : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr><th className="px-4 py-3">ID</th><th className="px-4 py-3">Name</th><th className="px-4 py-3">Category & Designation</th><th className="px-4 py-3">Dept</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Status</th>{canManageDirectory && <th className="px-4 py-3 text-right">Actions</th>}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staff.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-bold text-[#0F294A]">{s.employee_id}</td>
                      <td className="px-4 py-3"><div className="font-semibold">{s.full_name}</div><div className="text-[11px] text-slate-500">{s.qualification}</div></td>
                      <td className="px-4 py-3"><div>{s.designation}</div><div className="text-[11px] text-slate-500">{s.staff_category} • {s.experience_years} yrs</div></td>
                      <td className="px-4 py-3">{s.department_code || 'Central Admin'}</td>
                      <td className="px-4 py-3"><div>{s.email}</div><div className="text-[11px] text-slate-500">{s.phone}</div></td>
                      <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                      {canManageDirectory && (
                        <td className="px-4 py-3 text-right space-x-1">
                          <button onClick={() => { setEditingId(s.id); setForm(s); setModalOpen(true); }} className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700"><Edit2 className="w-4 h-4" /></button>
                          <button onClick={() => setDeleteTarget(s)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={staffPage} total={staffTotal} limit={25} onPageChange={setStaffPage} />
            </div>
          )}
        </>
      )}

      {tab === 'governance' && governance && (
        <div className="space-y-6">
          <div className="bg-gradient-to-r from-[#0F294A] to-[#1E3A8A] text-white rounded-2xl p-6 flex flex-col sm:flex-row items-center gap-4 shadow-sm">
            <img src="/tkcet-logo.jpg" alt="TKCET Logo" className="w-20 h-20 rounded-full object-cover border-2 border-amber-300 bg-white shrink-0" />
            <div>
              <h2 className="text-xl font-bold">{governance.collegeName}</h2>
              <p className="text-sm text-amber-300 font-semibold italic mt-0.5">"{governance.motto}"</p>
              <p className="text-xs text-slate-200 mt-1">Official College Management, Department Heads & Administrative Officers Directory</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 font-bold text-sm text-[#0F294A]">
                College Management & Administration
              </div>
              <table className="w-full text-xs text-left">
                <thead className="border-b border-slate-100 text-slate-500"><tr><th className="px-4 py-2.5">S.No.</th><th className="px-4 py-2.5">Name</th><th className="px-4 py-2.5">Designation</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {governance.management.map((m) => (
                    <tr key={m.sno}><td className="px-4 py-2.5 font-semibold text-slate-500">{m.sno}</td><td className="px-4 py-2.5 font-bold text-slate-900">{m.name}</td><td className="px-4 py-2.5 text-blue-800 font-medium">{m.designation}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 font-bold text-sm text-[#0F294A]">
                  Department Heads (HODs)
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-100 text-slate-500"><tr><th className="px-4 py-2.5">S.No.</th><th className="px-4 py-2.5">Name</th><th className="px-4 py-2.5">Designation</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {governance.departmentHeads.map((h) => (
                      <tr key={h.sno}><td className="px-4 py-2.5 font-semibold text-slate-500">{h.sno}</td><td className="px-4 py-2.5 font-bold text-slate-900">{h.name}</td><td className="px-4 py-2.5 text-blue-800 font-medium">{h.designation}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 font-bold text-sm text-[#0F294A]">
                  Administrative Officers
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-100 text-slate-500"><tr><th className="px-4 py-2.5">Name</th><th className="px-4 py-2.5">Designation</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {governance.administrativeOfficers.map((o) => (
                      <tr key={o.sno}><td className="px-4 py-2.5 font-bold text-slate-900">{o.name}</td><td className="px-4 py-2.5 text-blue-800 font-medium">{o.designation}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'attendance' && (() => {
        const editableCount = attendance.filter(canEditAttendanceRow).length;
        const canSaveAny = editableCount > 0;
        return (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Calendar className="w-4 h-4 text-blue-700" />
                <input
                  type="date"
                  min={yesterdayStr}
                  max={todayStr}
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200"
                />
                <span className="text-slate-500">Allowed window: Yesterday ({yesterdayStr}) & Today ({todayStr})</span>
                {isCentralAttMarker && !isHodUser && (
                  <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 font-medium">
                    Central HR/Admin Override — Marks Central (non-departmental) staff; departmental faculty remain HOD-only
                  </span>
                )}
                {!isHodUser && !isCentralAttMarker && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                    View-only — Departmental staff are marked by their HOD; central staff by Admin/HR
                  </span>
                )}
              </div>
              {(isHodUser || isCentralAttMarker) && (
                <button
                  onClick={saveAttendance}
                  disabled={!canSaveAny}
                  className="px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold disabled:opacity-50"
                >
                  Save Attendance{isCentralAttMarker && !isHodUser ? ` (${editableCount} Central)` : ''}
                </button>
              )}
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Employee ID</th><th className="p-3">Name</th><th className="p-3">Designation</th><th className="p-3">Scope</th><th className="p-3">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {attendance.map((a, idx) => {
                  const editable = canEditAttendanceRow(a);
                  const rowKey = a.staff_id || a.id;
                  return (
                    <tr key={rowKey}>
                      <td className="p-3 font-semibold">{a.employee_id}</td>
                      <td className="p-3">{a.full_name}</td>
                      <td className="p-3">{a.designation}</td>
                      <td className="p-3 text-slate-500">{a.department_code || 'Central Admin'}</td>
                      <td className="p-3">
                        <select
                          disabled={!editable}
                          value={a.status}
                          onChange={(e) => {
                            const next = [...attendance];
                            next[idx] = { ...a, status: e.target.value };
                            setAttendance(next);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 disabled:bg-slate-100 disabled:text-slate-500"
                        >
                          {['Present', 'Absent', 'Late', 'Leave'].map((st) => <option key={st}>{st}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })()}

      {tab === 'leaves' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <div className="p-3.5 border-b border-slate-100 text-xs text-slate-600 bg-slate-50">
            Leave Workflow: <strong>Dept Staff</strong> → <strong>Dept HOD Approval</strong> → <strong>Principal Final Approval</strong> (HOD leaves go directly to Principal).
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Employee</th><th className="p-3">Dept</th><th className="p-3">Type</th><th className="p-3">Dates</th><th className="p-3">Reason</th><th className="p-3">Status</th>{canApproveLeaves && <th className="p-3 text-right">Action</th>}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {leaves.map((l) => {
                const canHodAct = user?.is_hod && !isAdmin && l.status === 'Pending HOD';
                const canPrincipalAct = (isAdmin || isPrincipal) && l.status === 'Pending Principal';
                return (
                  <tr key={l.id}>
                    <td className="p-3 font-semibold">{l.full_name} ({l.employee_id})</td>
                    <td className="p-3">{l.department_code || 'Admin'}</td>
                    <td className="p-3">{l.leave_type} ({l.days_count}d)</td>
                    <td className="p-3">{l.start_date} to {l.end_date}</td>
                    <td className="p-3">{l.reason}</td>
                    <td className="p-3"><StatusBadge status={l.status} /></td>
                    {canApproveLeaves && (
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        {canHodAct && (
                          <>
                            <button onClick={() => updateLeave(l.id, 'Approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-semibold" title="Approve & Forward to Principal"><Check className="w-3.5 h-3.5" />Forward to Principal</button>
                            <button onClick={() => updateLeave(l.id, 'Rejected')} className="p-1.5 rounded-lg bg-rose-100 text-rose-700" title="Reject Leave"><X className="w-3.5 h-3.5" /></button>
                          </>
                        )}
                        {canPrincipalAct && (
                          <>
                            <button onClick={() => updateLeave(l.id, 'Approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold" title="Final Approve"><Check className="w-3.5 h-3.5" />Approve</button>
                            <button onClick={() => updateLeave(l.id, 'Rejected')} className="p-1.5 rounded-lg bg-rose-100 text-rose-700" title="Reject Leave"><X className="w-3.5 h-3.5" /></button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'recruitment' && canAccessRecruitment && (
        <div className="space-y-5">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <p className="text-xs text-slate-600">Employee Recruitment Workflow: <strong>Requisition Request</strong> → <strong>Principal/Board Approval</strong> → <strong>Candidate Pipeline & Onboarding</strong></p>
            {recruitment.canManageRecruitment && (
              <div className="flex gap-2">
                <button onClick={() => setReqModal(true)} className="px-3.5 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">+ New Requisition</button>
                <button onClick={() => setAppModal(true)} className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">+ Add Candidate</button>
              </div>
            )}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Req No</th><th className="p-3">Role & Dept</th><th className="p-3">Vacancies</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {(recruitment.requisitions || []).map((jr) => (
                  <tr key={jr.id}>
                    <td className="p-3 font-bold text-[#0F294A]">{jr.req_number}</td>
                    <td className="p-3"><strong>{jr.title}</strong> ({jr.department_code || 'Central'})<div className="text-[11px] text-slate-500">{jr.justification}</div>{jr.rejection_reason && <div className="text-[11px] text-rose-600">Rejected: {jr.rejection_reason}</div>}</td>
                    <td className="p-3">{jr.vacancies}</td>
                    <td className="p-3"><StatusBadge status={jr.status} /></td>
                    <td className="p-3 text-right space-x-1 whitespace-nowrap">
                      {jr.status === 'Pending Approval' && recruitment.canApproveRequisition && (
                        <>
                          <button onClick={() => apiFetch(`/recruitment/requisitions/${jr.id}/decide`, { method: 'PATCH', body: { decision: 'Open' } }).then(() => { toast.success('Requisition opened'); loadAll(); }).catch((e) => toast.error(e.message))} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Approve & Open</button>
                          <button onClick={() => { const r = window.prompt('Rejection reason:') || ''; if (r.trim()) apiFetch(`/recruitment/requisitions/${jr.id}/decide`, { method: 'PATCH', body: { decision: 'Rejected', rejection_reason: r } }).then(() => { toast.success('Rejected'); loadAll(); }).catch((e) => toast.error(e.message)); }} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold">Reject</button>
                        </>
                      )}
                      {jr.status === 'Pending Approval' && (jr.requested_by === user?.id || isAdmin) && (
                        <button onClick={() => apiFetch(`/recruitment/requisitions/${jr.id}`, { method: 'DELETE' }).then(() => { toast.success('Requisition withdrawn'); loadAll(); }).catch((e) => toast.error(e.message))} title="Withdraw requisition" className="p-1 rounded text-rose-600 hover:bg-rose-50 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Candidate</th><th className="p-3">Requisition</th><th className="p-3">Qualification</th><th className="p-3">Stage</th><th className="p-3 text-right">Workflow & Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {(recruitment.applicants || []).map((a) => (
                  <tr key={a.id}>
                    <td className="p-3 font-semibold">{a.full_name}<div className="text-[11px] text-slate-500">{a.email} • {a.phone}</div></td>
                    <td className="p-3">{a.req_number} — {a.requisition_title}</td>
                    <td className="p-3">{a.qualification} ({a.experience_years}y)</td>
                    <td className="p-3"><StatusBadge status={a.stage} />{a.rejection_reason && <div className="text-[11px] text-rose-600 mt-0.5">{a.rejection_reason}</div>}</td>
                    <td className="p-3 text-right space-x-1 whitespace-nowrap">
                      {recruitment.canManageRecruitment && ['Applied', 'Shortlisted', 'Interview'].includes(a.stage) && (
                        <>
                          <button onClick={() => apiFetch(`/recruitment/applicants/${a.id}`, { method: 'PATCH', body: { stage: a.stage === 'Applied' ? 'Shortlisted' : a.stage === 'Shortlisted' ? 'Interview' : 'Recommended' } }).then(() => { toast.success('Stage advanced'); loadAll(); }).catch((e) => toast.error(e.message))} className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold">Advance</button>
                          <button onClick={() => { const r = window.prompt('Rejection reason:') || ''; if (r.trim()) apiFetch(`/recruitment/applicants/${a.id}`, { method: 'PATCH', body: { stage: 'Rejected', rejection_reason: r.trim() } }).then(() => { toast.success('Candidate rejected'); loadAll(); }).catch((e) => toast.error(e.message)); }} className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-semibold">Reject</button>
                        </>
                      )}
                      {a.stage === 'Recommended' && recruitment.canApproveRequisition && (
                        <button onClick={() => apiFetch(`/recruitment/applicants/${a.id}`, { method: 'PATCH', body: { stage: 'Appointed' } }).then(() => { toast.success('Candidate appointed'); loadAll(); }).catch((e) => toast.error(e.message))} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Approve Appointment</button>
                      )}
                      {a.stage === 'Appointed' && (isAdmin || isPrincipal || isHrStaff || canManageDirectory) && (
                        <button onClick={() => apiFetch(`/recruitment/applicants/${a.id}/onboard`, { method: 'POST' }).then((res) => { toast.success(`Onboarded to Staff Directory (${res.staff?.employee_id})`); loadAll(); }).catch((e) => toast.error(e.message))} className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold">Onboard to Staff</button>
                      )}
                      {recruitment.canManageRecruitment && a.stage !== 'Appointed' && (
                        <button onClick={() => apiFetch(`/recruitment/applicants/${a.id}`, { method: 'DELETE' }).then(() => { toast.success('Candidate removed'); loadAll(); }).catch((e) => toast.error(e.message))} title="Remove candidate" className="p-1 rounded text-rose-600 hover:bg-rose-50 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={reqModal} onClose={() => setReqModal(false)} title="Create Job Requisition" maxWidth="max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); apiFetch('/recruitment/requisitions', { method: 'POST', body: reqForm }).then(() => { toast.success('Requisition submitted'); setReqModal(false); loadAll(); }).catch((err) => toast.error(err.message)); }} className="space-y-3 text-xs">
          <input required placeholder="Role Title *" value={reqForm.title} onChange={(e) => setReqForm({ ...reqForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <select value={reqForm.department_id} onChange={(e) => setReqForm({ ...reqForm, department_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Central</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <input type="number" min="1" required value={reqForm.vacancies} onChange={(e) => setReqForm({ ...reqForm, vacancies: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" placeholder="Vacancies" />
          <textarea required placeholder="Justification *" value={reqForm.justification} onChange={(e) => setReqForm({ ...reqForm, justification: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" rows="2" />
          <button className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Submit Requisition</button>
        </form>
      </Modal>

      <Modal open={appModal} onClose={() => setAppModal(false)} title="Register Job Candidate" maxWidth="max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); apiFetch('/recruitment/applicants', { method: 'POST', body: appForm }).then(() => { toast.success('Candidate added'); setAppModal(false); loadAll(); }).catch((err) => toast.error(err.message)); }} className="space-y-3 text-xs">
          <select required value={appForm.requisition_id} onChange={(e) => setAppForm({ ...appForm, requisition_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            <option value="">Select Open Requisition...</option>
            {(recruitment.requisitions || []).filter((r) => r.status === 'Open').map((r) => <option key={r.id} value={r.id}>{r.req_number} — {r.title}</option>)}
          </select>
          <input required placeholder="Full Name *" value={appForm.full_name} onChange={(e) => setAppForm({ ...appForm, full_name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="email" required placeholder="Email *" value={appForm.email} onChange={(e) => setAppForm({ ...appForm, email: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input required placeholder="Phone *" value={appForm.phone} onChange={(e) => setAppForm({ ...appForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input required placeholder="Qualification *" value={appForm.qualification} onChange={(e) => setAppForm({ ...appForm, qualification: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <button className="w-full py-2 rounded-xl bg-emerald-600 text-white font-semibold">Add Candidate</button>
        </form>
      </Modal>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editingId ? 'Edit Employee' : 'Add Employee'}>
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div><label className="font-semibold">Full Name *</label><input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Email *</label><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Phone *</label><input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Category *</label><select value={form.staff_category} onChange={(e) => setForm({ ...form, staff_category: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="Faculty">Faculty</option><option value="Non-Teaching">Non-Teaching</option></select></div>
          <div><label className="font-semibold">Designation *</label><input required value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Department</label><select value={form.department_id || ''} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Central Admin</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div><label className="font-semibold">Qualification</label><input value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Basic Salary (INR)</label><input type="number" value={form.basic_salary} onChange={(e) => setForm({ ...form, basic_salary: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Employee</button>
          </div>
        </form>
      </Modal>

      <Modal open={leaveModal} onClose={() => setLeaveModal(false)} title="Apply for Leave" maxWidth="max-w-md">
        <form onSubmit={applyLeave} className="space-y-3 text-xs">
          <div><label className="font-semibold">Leave Type</label><select value={leaveForm.leave_type} onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Casual Leave</option><option>Medical Leave</option><option>Academic Duty</option></select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Start Date</label><input type="date" required value={leaveForm.start_date} onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">End Date</label><input type="date" required value={leaveForm.end_date} onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div><label className="font-semibold">Reason</label><textarea required rows="2" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Submit Request</button>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Employee Record"
        message={deleteTarget ? `Permanently remove ${deleteTarget.full_name} (${deleteTarget.employee_id}) from the staff directory?` : ''}
        loading={deleting}
      />
    </div>
  );
}
