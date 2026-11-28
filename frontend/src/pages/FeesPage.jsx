import React, { useEffect, useState } from 'react';
import { Ban, CreditCard, Download, Edit2, FileText, Plus, Trash2 } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../services/api';
import { useAuth, useDepartmentScope, useToast } from '../context/hooks';
import { isFinanceControllerUser, isFinanceUser, isPrincipalUser, isTreasurerUser } from '../utils/roles';
import { localDateOffset } from '../utils/dates';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, Pagination, StatCard, StatusBadge, StudentSearchPicker } from '../components/UI';

export default function FeesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user?.role === 'Student';
  const isFinance = isFinanceUser(user);
  const canManage = user?.role === 'Admin' || user?.role === 'Management' || user?.is_institution_leader || isFinance;
  const canModifyLedger = user?.role === 'Admin' || isFinance || user?.is_institution_leader;
  const canRequestAdjustments = user?.role === 'Admin' || isFinance;
  const canAuthorizeConcession = user?.role === 'Admin' || isPrincipalUser(user) || isTreasurerUser(user) || isFinanceControllerUser(user);
  const { departments } = useDepartmentScope();

  const [tab, setTab] = useState('ledger');
  const [summary, setSummary] = useState(null);
  const [fees, setFees] = useState([]);
  const [payments, setPayments] = useState([]);
  const [structures, setStructures] = useState([]);
  const [scholarships, setScholarships] = useState([]);
  const [concessions, setConcessions] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [feePage, setFeePage] = useState(1);
  const [feeTotal, setFeeTotal] = useState(0);
  const [paySearch, setPaySearch] = useState('');
  const [payPage, setPayPage] = useState(1);
  const [payTotal, setPayTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({ student_fee_id: '', amount: '', payment_method: 'Online', transaction_ref: '', remarks: '' });
  const [editPayModal, setEditPayModal] = useState(null);
  const [structModal, setStructModal] = useState(false);
  const [editingStructId, setEditingStructId] = useState(null);
  const [structForm, setStructForm] = useState({ course_id: '', semester_number: 1, fee_type: 'Exam Fee', amount: 2500, due_date: localDateOffset(30), apply_to_students: true });
  const [assignFeeModal, setAssignFeeModal] = useState(false);
  const [editingFeeId, setEditingFeeId] = useState(null);
  const [assignFeeForm, setAssignFeeForm] = useState({ student_id: '', fee_type: 'Tuition Fee', title: '', total_amount: '', discount_amount: 0, due_date: localDateOffset(30) });
  const [conModal, setConModal] = useState(false);
  const [editingConId, setEditingConId] = useState(null);
  const [conForm, setConForm] = useState({ student_fee_id: '', concession_type: 'Merit Waiver', amount: '', reason: '' });
  const [refModal, setRefModal] = useState(false);
  const [editingRefId, setEditingRefId] = useState(null);
  const [refForm, setRefForm] = useState({ payment_id: '', amount: '', reason: '' });
  const [scholModal, setScholModal] = useState(false);
  const [editingScholId, setEditingScholId] = useState(null);
  const [scholStudentFees, setScholStudentFees] = useState([]);
  const [scholForm, setScholForm] = useState({ student_id: '', student_fee_id: '', name: '', discount_type: 'Fixed', amount_or_percent: '', status: 'Pending Approval' });
  const [revokeModal, setRevokeModal] = useState(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deptConfigs, setDeptConfigs] = useState([]);
  const [savingConfig, setSavingConfig] = useState(null); // key being saved

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        search,
        page: feePage,
        limit: 25,
        ...(deptFilter ? { department_id: deptFilter } : {}),
      }).toString();
      const payQs = new URLSearchParams({
        page: payPage,
        limit: 25,
        ...(paySearch ? { search: paySearch } : {}),
      }).toString();
      const [fRes, pRes, stRes, scRes, conRes, refRes] = await Promise.all([
        apiFetch(`/fees/student-fees?${qs}`),
        apiFetch(`/fees/payments?${payQs}`),
        apiFetch('/fees/structures'),
        apiFetch('/fees/scholarships'),
        canManage ? apiFetch('/fees/concessions').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        canManage ? apiFetch('/fees/refunds').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      ]);
      setFees(fRes.data || []);
      setFeeTotal(fRes.total || 0);
      setPayments(pRes.data || []);
      setPayTotal(pRes.total || 0);
      setStructures(stRes.data || []);
      setScholarships(scRes.data || []);
      setConcessions(conRes.data || []);
      setRefunds(refRes.data || []);
      if (canManage) {
        const sum = await apiFetch('/fees/summary');
        setSummary(sum);
        const cfgRes = await apiFetch('/fees/dept-configs').catch(() => ({ data: [] }));
        setDeptConfigs(cfgRes.data || []);
        if (students.length === 0) {
          const [stuRes, crsRes] = await Promise.all([apiFetch('/students?limit=500'), apiFetch('/academics/courses')]);
          setStudents(stuRes.data || []);
          const crsList = crsRes.data || [];
          setCourses(crsList);
          if (crsList.length) {
            setStructForm((p) => ({ ...p, course_id: p.course_id || crsList[0].id }));
          }
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [statusFilter, search, deptFilter, feePage, payPage, paySearch]);

  const recordPayment = async (e) => {
    e.preventDefault();
    const targetFeeId = payModal?.isPicker ? payForm.student_fee_id : payModal?.id;
    if (!targetFeeId) {
      toast.error('Please select a student fee ledger entry');
      return;
    }
    try {
      const res = await apiFetch('/fees/payments', {
        method: 'POST',
        body: {
          student_fee_id: Number(targetFeeId),
          amount: payForm.amount,
          payment_method: payForm.payment_method,
          transaction_ref: payForm.transaction_ref,
          remarks: payForm.remarks,
        },
      });
      toast.success(`Payment recorded! Receipt: ${res.payment.receipt_number}`);
      setPayModal(null);
      setPayForm({ student_fee_id: '', amount: '', payment_method: 'Online', transaction_ref: '', remarks: '' });
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveEditedPayment = async (e) => {
    e.preventDefault();
    if (!editPayModal) return;
    try {
      await apiFetch(`/fees/payments/${editPayModal.id}`, {
        method: 'PUT',
        body: {
          amount: editPayModal.amount,
          payment_method: editPayModal.payment_method,
          transaction_ref: editPayModal.transaction_ref,
          remarks: editPayModal.remarks,
        },
      });
      toast.success(`Payment ${editPayModal.receipt_number} updated`);
      setEditPayModal(null);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveStructure = async (e) => {
    e.preventDefault();
    try {
      if (editingStructId) {
        await apiFetch(`/fees/structures/${editingStructId}`, { method: 'PUT', body: structForm });
        toast.success('Fee structure updated');
      } else {
        await apiFetch('/fees/structures', { method: 'POST', body: structForm });
        toast.success('Fee structure created');
      }
      setEditingStructId(null);
      setStructModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveStudentFee = async (e) => {
    e.preventDefault();
    if (!editingFeeId && !assignFeeForm.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      if (editingFeeId) {
        await apiFetch(`/fees/student-fees/${editingFeeId}`, { method: 'PUT', body: assignFeeForm });
        toast.success('Student fee updated');
      } else {
        await apiFetch('/fees/student-fees', { method: 'POST', body: assignFeeForm });
        toast.success('Fee assigned to student');
      }
      setEditingFeeId(null);
      setAssignFeeForm((p) => ({ ...p, student_id: '', title: '', total_amount: '' }));
      setAssignFeeModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveConcession = async (e) => {
    e.preventDefault();
    try {
      if (editingConId) {
        await apiFetch(`/fees/concessions/${editingConId}`, { method: 'PUT', body: conForm });
        toast.success('Concession request updated');
      } else {
        await apiFetch('/fees/concessions', { method: 'POST', body: conForm });
        toast.success('Concession request submitted for approval');
      }
      setEditingConId(null);
      setConForm({ student_fee_id: '', concession_type: 'Merit Waiver', amount: '', reason: '' });
      setConModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveRefund = async (e) => {
    e.preventDefault();
    try {
      if (editingRefId) {
        await apiFetch(`/fees/refunds/${editingRefId}`, { method: 'PUT', body: refForm });
        toast.success('Refund request updated');
      } else {
        await apiFetch('/fees/refunds', { method: 'POST', body: refForm });
        toast.success('Refund request submitted for approval');
      }
      setEditingRefId(null);
      setRefForm({ payment_id: '', amount: '', reason: '' });
      setRefModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const onScholarshipStudentChange = async (studentIdVal) => {
    setScholForm((p) => ({ ...p, student_id: studentIdVal, student_fee_id: '' }));
    if (!studentIdVal) {
      setScholStudentFees([]);
      return;
    }
    try {
      const res = await apiFetch(`/fees/student-fees?student_id=${studentIdVal}&limit=50`);
      const list = res.data || [];
      setScholStudentFees(list);
      const firstOpen = list.find((f) => Number(f.balance) > 0) || list[0];
      if (firstOpen) {
        setScholForm((p) => ({ ...p, student_fee_id: String(firstOpen.id) }));
      }
    } catch {
      setScholStudentFees([]);
    }
  };

  const saveScholarship = async (e) => {
    e.preventDefault();
    if (!editingScholId && !scholForm.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      if (editingScholId) {
        await apiFetch(`/fees/scholarships/${editingScholId}`, { method: 'PUT', body: scholForm });
        toast.success('Scholarship updated');
      } else {
        const res = await apiFetch('/fees/scholarships', { method: 'POST', body: scholForm });
        toast.success(
          res.scholarship?.concession_id
            ? 'Scholarship submitted to Fee Concession & Waiver Approvals'
            : 'Scholarship saved'
        );
      }
      setEditingScholId(null);
      setScholStudentFees([]);
      setScholForm({ student_id: '', student_fee_id: '', name: '', discount_type: 'Fixed', amount_or_percent: '', status: 'Pending Approval' });
      setScholModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const submitRevokeScholarship = async (e) => {
    e.preventDefault();
    if (!revokeModal) return;
    try {
      await apiFetch(`/fees/scholarships/${revokeModal.id}/revoke`, {
        method: 'PATCH',
        body: { reason: revokeReason || 'Revoked by Finance Administration' },
      });
      toast.success('Scholarship revoked and student fee balance restored');
      setRevokeModal(null);
      setRevokeReason('');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const url = deleteTarget.kind === 'structure'
        ? `/fees/structures/${deleteTarget.item.id}`
        : deleteTarget.kind === 'scholarship'
        ? `/fees/scholarships/${deleteTarget.item.id}`
        : deleteTarget.kind === 'concession'
        ? `/fees/concessions/${deleteTarget.item.id}`
        : deleteTarget.kind === 'refund'
        ? `/fees/refunds/${deleteTarget.item.id}`
        : deleteTarget.kind === 'payment'
        ? `/fees/payments/${deleteTarget.item.id}`
        : `/fees/student-fees/${deleteTarget.item.id}`;
      await apiFetch(url, { method: 'DELETE' });
      toast.success(
        deleteTarget.kind === 'structure'
          ? 'Fee structure deleted'
          : deleteTarget.kind === 'scholarship'
          ? 'Scholarship deleted'
          : deleteTarget.kind === 'concession'
          ? 'Concession request deleted'
          : deleteTarget.kind === 'refund'
          ? 'Refund request deleted'
          : deleteTarget.kind === 'payment'
          ? 'Payment deleted and fee ledger updated'
          : 'Fee ledger removed'
      );
      setDeleteTarget(null);
      load();
    } catch (err) { toast.error(err.message); } finally {
      setDeleting(false);
    }
  };

  const decideConcession = async (id, status) => {
    let rejection_reason = '';
    if (status === 'Rejected') {
      rejection_reason = window.prompt('Enter rejection reason:') || '';
      if (!rejection_reason.trim()) return;
    }
    try {
      await apiFetch(`/fees/concessions/${id}`, { method: 'PATCH', body: { status, rejection_reason } });
      toast.success(`Concession ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const decideRefund = async (id, status) => {
    let rejection_reason = '';
    if (status === 'Rejected') {
      rejection_reason = window.prompt('Enter rejection reason:') || '';
      if (!rejection_reason.trim()) return;
    }
    try {
      await apiFetch(`/fees/refunds/${id}`, { method: 'PATCH', body: { status, rejection_reason } });
      toast.success(`Refund ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const visibleTabs = canManage
    ? [['ledger', 'Fee Ledger & Dues'], ['payments', 'Payment History & Receipts'], ['structures', 'Fee Structures'], ['scholarships', 'Scholarships'], ['approvals', 'Concessions & Refunds'], ['deptconfig', 'Dept Fee Config']]
    : [['ledger', 'Fee Ledger & Dues'], ['payments', 'Payment History & Receipts'], ['structures', 'Fee Structures'], ['scholarships', 'Scholarships']];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Fees & Finance Management"
        subtitle={isFinance
          ? 'Finance & Accounts: Fee Ledger, Dues Collection, Payment Receipts & Fee Structures'
          : 'Track student tuition, exam fees, scholarships, online payments, and PDF receipts'}
        actions={canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => downloadWithAuth(`/reports/fees/export?format=xlsx${deptFilter ? `&department_id=${deptFilter}` : ''}`, 'campusconnect-fees.xlsx').catch((err) => toast.error(err.message))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold"
            >
              <Download className="w-4 h-4" /> Export Excel
            </button>
            {canModifyLedger && (
              <>
                <button onClick={() => { setEditingFeeId(null); setAssignFeeForm({ student_id: '', fee_type: 'Tuition Fee', title: '', total_amount: '', discount_amount: 0, due_date: localDateOffset(30) }); setAssignFeeModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                  <Plus className="w-4 h-4" /> Assign Student Fee
                </button>
                <button onClick={() => { setEditingStructId(null); setStructForm({ course_id: courses[0]?.id || '', semester_number: 1, fee_type: 'Exam Fee', amount: 2500, due_date: localDateOffset(30), apply_to_students: true }); setStructModal(true); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                  <Plus className="w-4 h-4" /> Add Fee Structure
                </button>
              </>
            )}
          </div>
        )}
      />

      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Total Billed" value={`₹${Number(summary.totalFees).toLocaleString('en-IN')}`} icon={CreditCard} accent="blue" />
          <StatCard title="Total Collected" value={`₹${Number(summary.totalCollected).toLocaleString('en-IN')}`} icon={CreditCard} accent="emerald" />
          <StatCard title="Pending Collection" value={`₹${Number(summary.pendingCollection).toLocaleString('en-IN')}`} subtitle={`${summary.pendingAccounts} accounts`} icon={CreditCard} accent="amber" />
          <StatCard title="Overdue Amount" value={`₹${Number(summary.overdueAmount).toLocaleString('en-IN')}`} subtitle={`Today: ₹${Number(summary.todayCollection).toLocaleString('en-IN')}`} icon={CreditCard} accent="rose" />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {visibleTabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === k ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>{l}</button>
        ))}
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          {tab === 'ledger' && (
            <>
              {!isStudent && (
                <div className="p-4 border-b border-slate-100 flex flex-wrap gap-3">
                  <input value={search} onChange={(e) => { setFeePage(1); setSearch(e.target.value); }} placeholder="Search student or register no..." className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                  {canManage && (
                    <select value={deptFilter} onChange={(e) => { setFeePage(1); setDeptFilter(e.target.value); }} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                      <option value="">All Departments</option>
                      {departments.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
                    </select>
                  )}
                  <select value={statusFilter} onChange={(e) => { setFeePage(1); setStatusFilter(e.target.value); }} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                    <option value="">All Statuses</option>
                    {['Pending', 'Partial', 'Paid', 'Overdue'].map((s) => <option key={s}>{s}</option>)}
                  </select>
                </div>
              )}
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Student</th><th className="p-3">Fee Title</th><th className="p-3">Total</th><th className="p-3">Discount</th><th className="p-3">Paid</th><th className="p-3">Balance</th><th className="p-3">Due Date</th><th className="p-3">Status</th><th className="p-3 text-right">Action</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {fees.map((f) => (
                    <tr key={f.id}>
                      <td className="p-3"><div className="font-bold">{f.full_name}</div><div className="text-[11px] text-slate-500">{f.register_number}</div></td>
                      <td className="p-3">{f.title}</td>
                      <td className="p-3">₹{Number(f.total_amount).toLocaleString('en-IN')}</td>
                      <td className="p-3 text-emerald-700">-₹{Number(f.discount_amount).toLocaleString('en-IN')}</td>
                      <td className="p-3">₹{Number(f.paid_amount).toLocaleString('en-IN')}</td>
                      <td className="p-3 font-bold">₹{Number(f.balance).toLocaleString('en-IN')}</td>
                      <td className="p-3">{f.due_date}</td>
                      <td className="p-3"><StatusBadge status={f.status} /></td>
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        {f.balance > 0 && canModifyLedger ? (
                          <button onClick={() => { setPayModal(f); setPayForm({ student_fee_id: String(f.id), amount: f.balance, payment_method: 'Online', transaction_ref: '', remarks: '' }); }} className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white font-semibold">
                            Record Payment
                          </button>
                        ) : f.balance > 0 && isStudent ? (
                          <span className="inline-block px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">Pay via Accounts</span>
                        ) : null}
                        {canModifyLedger && Number(f.paid_amount) === 0 && (
                          <>
                            <button
                              onClick={() => {
                                setEditingFeeId(f.id);
                                setAssignFeeForm({ student_id: f.student_id, fee_type: f.fee_type, title: f.title, total_amount: f.total_amount, discount_amount: f.discount_amount || 0, due_date: f.due_date || localDateOffset(30) });
                                setAssignFeeModal(true);
                              }}
                              title="Edit fee entry"
                              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700 inline-flex align-middle"
                            ><Edit2 className="w-3.5 h-3.5" /></button>
                            <button onClick={() => setDeleteTarget({ kind: 'fee', item: f })} title="Delete unpaid fee" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={feePage} total={feeTotal} limit={25} onPageChange={setFeePage} />
            </>
          )}

          {tab === 'payments' && (
            <>
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                {!isStudent ? (
                  <input value={paySearch} onChange={(e) => { setPayPage(1); setPaySearch(e.target.value); }} placeholder="Search receipt no, student, or register no..." className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-200 text-xs" />
                ) : <span className="text-xs font-semibold text-slate-600">Confirmed Fee Payment Receipts</span>}
                {canModifyLedger && (
                  <button
                    onClick={() => {
                      const firstOpen = fees.find((f) => Number(f.balance) > 0);
                      setPayModal({ isPicker: true });
                      setPayForm({
                        student_fee_id: firstOpen ? String(firstOpen.id) : '',
                        amount: firstOpen ? firstOpen.balance : '',
                        payment_method: 'Online',
                        transaction_ref: '',
                        remarks: '',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> Record Payment
                  </button>
                )}
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Receipt No</th><th className="p-3">Student</th><th className="p-3">Fee Type</th><th className="p-3">Amount</th><th className="p-3">Method</th><th className="p-3">Date</th><th className="p-3 text-right">Actions & Receipt</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="p-3 font-bold text-[#0F294A]">{p.receipt_number}</td>
                      <td className="p-3">{p.full_name} ({p.register_number})</td>
                      <td className="p-3">{p.fee_type}</td>
                      <td className="p-3 font-bold text-emerald-700">₹{Number(p.amount).toLocaleString('en-IN')}</td>
                      <td className="p-3">{p.payment_method}{p.transaction_ref ? <div className="text-[10px] text-slate-400">{p.transaction_ref}</div> : null}</td>
                      <td className="p-3">{p.payment_date}</td>
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        <button onClick={() => downloadWithAuth(`/fees/payments/${p.id}/receipt`, `${p.receipt_number}.pdf`, { openInNewTab: true }).catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-semibold align-middle">
                          <FileText className="w-3.5 h-3.5" /> PDF
                        </button>
                        {canModifyLedger && (
                          <>
                            <button
                              onClick={() => setEditPayModal({
                                id: p.id,
                                receipt_number: p.receipt_number,
                                full_name: p.full_name,
                                amount: p.amount,
                                payment_method: p.payment_method || 'Online',
                                transaction_ref: p.transaction_ref || '',
                                remarks: p.remarks || '',
                              })}
                              title="Edit confirmed payment"
                              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700 inline-flex align-middle"
                            ><Edit2 className="w-3.5 h-3.5" /></button>
                            <button
                              onClick={() => setDeleteTarget({ kind: 'payment', item: p })}
                              title="Delete payment & reverse ledger"
                              className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 inline-flex align-middle"
                            ><Trash2 className="w-3.5 h-3.5" /></button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={payPage} total={payTotal} limit={25} onPageChange={setPayPage} />
            </>
          )}

          {tab === 'structures' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Course</th><th className="p-3">Semester</th><th className="p-3">Fee Type</th><th className="p-3">Amount</th><th className="p-3">Due Date</th>{canModifyLedger && <th className="p-3 text-right">Actions</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {structures.map((s) => (
                  <tr key={s.id}>
                    <td className="p-3 font-semibold">{s.course_name}</td>
                    <td className="p-3">Sem {s.semester_number}</td>
                    <td className="p-3">{s.fee_type}</td>
                    <td className="p-3 font-bold">₹{Number(s.amount).toLocaleString('en-IN')}</td>
                    <td className="p-3">{s.due_date}</td>
                    {canModifyLedger && (
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setEditingStructId(s.id);
                            setStructForm({ course_id: s.course_id || courses[0]?.id || '', semester_number: s.semester_number || 1, fee_type: s.fee_type || 'Tuition Fee', amount: s.amount || 0, due_date: s.due_date || localDateOffset(30), apply_to_students: false });
                            setStructModal(true);
                          }}
                          title="Edit fee structure"
                          className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700"
                        ><Edit2 className="w-3.5 h-3.5" /></button>
                        <button onClick={() => setDeleteTarget({ kind: 'structure', item: s })} title="Delete fee structure" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'scholarships' && (
            <div>
              {canModifyLedger && (
                <div className="p-3 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                  <span className="text-xs font-semibold text-slate-600">Student Merit, Government & Financial Scholarships</span>
                  <button
                    onClick={() => {
                      setEditingScholId(null);
                      setScholStudentFees([]);
                      setScholForm({ student_id: '', student_fee_id: '', name: '', discount_type: 'Fixed', amount_or_percent: '', status: 'Pending Approval' });
                      setScholModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Scholarship
                  </button>
                </div>
              )}
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Student</th><th className="p-3">Scholarship & Fee Link</th><th className="p-3">Benefit</th><th className="p-3">Year</th><th className="p-3">Status</th>{canModifyLedger && <th className="p-3 text-right">Actions</th>}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {scholarships.map((sc) => (
                    <tr key={sc.id}>
                      <td className="p-3 font-semibold">{sc.full_name} ({sc.register_number})</td>
                      <td className="p-3">
                        <div className="font-semibold text-slate-900">{sc.name}</div>
                        {sc.fee_title && (
                          <div className="text-[11px] text-slate-500">
                            {sc.fee_title}{sc.waiver_amount ? ` • Waiver ₹${Number(sc.waiver_amount).toLocaleString('en-IN')}` : ''}
                          </div>
                        )}
                        {sc.revoke_reason && <div className="text-[11px] text-rose-600">{sc.status === 'Rejected' ? 'Rejected' : 'Revoked'}: {sc.revoke_reason}</div>}
                      </td>
                      <td className="p-3">{sc.discount_type === 'Fixed' ? `₹${Number(sc.amount_or_percent).toLocaleString('en-IN')}` : `${sc.amount_or_percent}%`}</td>
                      <td className="p-3">{sc.academic_year}</td>
                      <td className="p-3"><StatusBadge status={sc.status} /></td>
                      {canModifyLedger && (
                        <td className="p-3 text-right space-x-1 whitespace-nowrap">
                          {['Active', 'Pending Approval'].includes(sc.status) && (
                            <button
                              onClick={() => { setRevokeModal(sc); setRevokeReason(''); }}
                              title="Revoke scholarship & restore fee"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold align-middle"
                            ><Ban className="w-3 h-3" /> Revoke</button>
                          )}
                          {sc.status !== 'Revoked' && !(sc.status === 'Active' && sc.concession_status === 'Approved') && (
                            <button
                              onClick={() => {
                                setEditingScholId(sc.id);
                                setScholForm({
                                  student_id: sc.student_id || '',
                                  student_fee_id: sc.student_fee_id ? String(sc.student_fee_id) : '',
                                  name: sc.name || '',
                                  discount_type: sc.discount_type || 'Fixed',
                                  amount_or_percent: sc.amount_or_percent ?? '',
                                  status: sc.status || 'Pending Approval',
                                });
                                setScholModal(true);
                              }}
                              title="Edit scholarship"
                              className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700 inline-flex align-middle"
                            ><Edit2 className="w-3.5 h-3.5" /></button>
                          )}
                          {!(sc.status === 'Active' && sc.concession_status === 'Approved') && (
                            <button onClick={() => setDeleteTarget({ kind: 'scholarship', item: sc })} title="Delete scholarship" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'approvals' && canManage && (
            <div className="p-4 space-y-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h4 className="font-bold text-sm text-[#0F294A]">Fee Concession & Waiver Approvals</h4>
                  {canRequestAdjustments && (
                    <div className="flex gap-2">
                      <button onClick={() => { setEditingConId(null); setConForm({ student_fee_id: '', concession_type: 'Merit Waiver', amount: '', reason: '' }); setConModal(true); }} className="px-3 py-1.5 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">+ Request Concession</button>
                      <button onClick={() => { setEditingRefId(null); setRefForm({ payment_id: '', amount: '', reason: '' }); setRefModal(true); }} className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-semibold">+ Request Refund</button>
                    </div>
                  )}
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-2.5">Student</th><th className="p-2.5">Type & Reason</th><th className="p-2.5">Amount</th><th className="p-2.5">Status</th><th className="p-2.5 text-right">Action</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {concessions.map((c) => {
                      const canEditDeleteCon = canRequestAdjustments && (user?.role === 'Admin' || c.requested_by === user?.id);
                      return (
                        <tr key={c.id}>
                          <td className="p-2.5 font-semibold">{c.full_name} ({c.register_number})</td>
                          <td className="p-2.5"><strong>{c.concession_type}</strong> — {c.reason}{c.rejection_reason && <div className="text-[11px] text-rose-600">Rejected: {c.rejection_reason}</div>}</td>
                          <td className="p-2.5 font-bold">₹{Number(c.amount).toLocaleString('en-IN')}</td>
                          <td className="p-2.5"><StatusBadge status={c.status} /></td>
                          <td className="p-2.5 text-right space-x-1 whitespace-nowrap">
                            {c.status === 'Pending Approval' && canEditDeleteCon && (
                              <button
                                onClick={() => {
                                  setEditingConId(c.id);
                                  setConForm({ student_fee_id: c.student_fee_id, concession_type: c.concession_type, amount: c.amount, reason: c.reason });
                                  setConModal(true);
                                }}
                                title="Edit concession request"
                                className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700 inline-flex align-middle"
                              ><Edit2 className="w-3.5 h-3.5" /></button>
                            )}
                            {c.status === 'Pending Approval' && canAuthorizeConcession && (
                              <>
                                <button onClick={() => decideConcession(c.id, 'Approved')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Approve</button>
                                <button onClick={() => decideConcession(c.id, 'Rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold">Reject</button>
                              </>
                            )}
                            {c.status !== 'Approved' && canEditDeleteCon && (
                              <button onClick={() => setDeleteTarget({ kind: 'concession', item: c })} title="Delete concession request" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div>
                <h4 className="font-bold text-sm text-[#0F294A] mb-2">Fee Refund Requests</h4>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-2.5">Receipt</th><th className="p-2.5">Student</th><th className="p-2.5">Reason</th><th className="p-2.5">Refund Amt</th><th className="p-2.5">Status</th><th className="p-2.5 text-right">Action</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {refunds.length === 0 ? <tr><td colSpan="6" className="p-3 text-slate-400 text-center">No refund requests logged yet.</td></tr> : refunds.map((rf) => {
                      const canEditDeleteRef = canRequestAdjustments && (user?.role === 'Admin' || rf.requested_by === user?.id);
                      return (
                        <tr key={rf.id}>
                          <td className="p-2.5 font-mono">{rf.receipt_number}</td>
                          <td className="p-2.5 font-semibold">{rf.full_name}</td>
                          <td className="p-2.5">{rf.reason}{rf.rejection_reason && <div className="text-[11px] text-rose-600">Rejected: {rf.rejection_reason}</div>}</td>
                          <td className="p-2.5 font-bold">₹{Number(rf.amount).toLocaleString('en-IN')}</td>
                          <td className="p-2.5"><StatusBadge status={rf.status} /></td>
                          <td className="p-2.5 text-right space-x-1 whitespace-nowrap">
                            {rf.status === 'Pending Approval' && canEditDeleteRef && (
                              <button
                                onClick={() => {
                                  setEditingRefId(rf.id);
                                  setRefForm({ payment_id: rf.payment_id, amount: rf.amount, reason: rf.reason });
                                  setRefModal(true);
                                }}
                                title="Edit refund request"
                                className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700 inline-flex align-middle"
                              ><Edit2 className="w-3.5 h-3.5" /></button>
                            )}
                            {rf.status === 'Pending Approval' && canAuthorizeConcession && (
                              <>
                                <button onClick={() => decideRefund(rf.id, 'Approved')} className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold">Approve</button>
                                <button onClick={() => decideRefund(rf.id, 'Rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold">Reject</button>
                              </>
                            )}
                            {rf.status === 'Approved' && canAuthorizeConcession && (
                              <button onClick={() => decideRefund(rf.id, 'Processed')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Process Refund</button>
                            )}
                            {!['Approved', 'Processed'].includes(rf.status) && canEditDeleteRef && (
                              <button onClick={() => setDeleteTarget({ kind: 'refund', item: rf })} title="Delete refund request" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Department Fee Configuration Tab ───────────────────────────────── */}
      {tab === 'deptconfig' && canManage && (
        <div className="p-5 space-y-5">
          <div className="flex items-start gap-3 p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
            <span className="font-bold mt-0.5">ℹ</span>
            <span>
              These fee amounts are <strong>automatically applied</strong> when a new student is added or a hostel bed is allocated.
              Changing an amount here does <strong>not</strong> retroactively update existing student fee ledgers — only new students/allocations are affected.
            </span>
          </div>
          <table className="w-full text-xs text-left border border-slate-200 rounded-xl overflow-hidden">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="p-3">Fee Category</th>
                <th className="p-3">Type</th>
                <th className="p-3">Description</th>
                <th className="p-3 w-40">Amount (₹)</th>
                <th className="p-3 w-24 text-center">Active</th>
                <th className="p-3 w-24 text-right">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deptConfigs.length === 0 ? (
                <tr><td colSpan="6" className="p-4 text-slate-400 text-center">No fee configs loaded. Check backend migration 011.</td></tr>
              ) : deptConfigs.map((cfg) => (
                <DeptFeeConfigRow
                  key={cfg.config_key}
                  cfg={cfg}
                  saving={savingConfig === cfg.config_key}
                  onSave={async (key, patch) => {
                    setSavingConfig(key);
                    try {
                      const res = await apiFetch(`/fees/dept-configs/${key}`, { method: 'PUT', body: patch });
                      setDeptConfigs((prev) => prev.map((c) => c.config_key === key ? res.config : c));
                      toast.success(`${patch.label || key} updated`);
                    } catch (err) { toast.error(err.message); }
                    finally { setSavingConfig(null); }
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!payModal} onClose={() => setPayModal(null)} title="Record Fee Payment" maxWidth="max-w-md">
        {payModal && (
          <form onSubmit={recordPayment} className="space-y-3 text-xs">
            {payModal.isPicker ? (
              <div>
                <label className="font-semibold">Student Fee Ledger *</label>
                <select
                  required
                  value={payForm.student_fee_id}
                  onChange={(e) => {
                    const chosen = fees.find((f) => String(f.id) === String(e.target.value));
                    setPayForm({ ...payForm, student_fee_id: e.target.value, amount: chosen ? chosen.balance : '' });
                  }}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"
                >
                  <option value="">Select Fee Account...</option>
                  {fees.filter((f) => Number(f.balance) > 0).map((f) => (
                    <option key={f.id} value={f.id}>{f.register_number} — {f.full_name} ({f.title}: Bal ₹{f.balance})</option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50"><strong>{payModal.full_name}</strong> • Balance Due: <strong>₹{Number(payModal.balance).toLocaleString('en-IN')}</strong></div>
            )}
            <div>
              <label className="font-semibold">Amount (INR) *</label>
              <input
                type="number"
                max={payModal.isPicker ? (fees.find((f) => String(f.id) === String(payForm.student_fee_id))?.balance || undefined) : payModal.balance}
                min="1"
                required
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="font-semibold">Payment Method</label><select value={payForm.payment_method} onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Online</option><option>UPI</option><option>NetBanking</option><option>Card</option><option>Cash</option></select></div>
              <div><label className="font-semibold">Transaction Ref</label><input placeholder="Optional UTR / Ref" value={payForm.transaction_ref} onChange={(e) => setPayForm({ ...payForm, transaction_ref: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            </div>
            <div><label className="font-semibold">Remarks</label><input value={payForm.remarks} onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">Confirm Payment & Generate Receipt</button>
          </form>
        )}
      </Modal>

      <Modal open={!!editPayModal} onClose={() => setEditPayModal(null)} title={editPayModal ? `Edit Confirmed Payment (${editPayModal.receipt_number})` : 'Edit Payment'} maxWidth="max-w-md">
        {editPayModal && (
          <form onSubmit={saveEditedPayment} className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50"><strong>{editPayModal.full_name}</strong> • Receipt: <strong>{editPayModal.receipt_number}</strong></div>
            <div><label className="font-semibold">Amount (INR) *</label><input type="number" min="1" required value={editPayModal.amount} onChange={(e) => setEditPayModal({ ...editPayModal, amount: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="font-semibold">Payment Method</label><select value={editPayModal.payment_method} onChange={(e) => setEditPayModal({ ...editPayModal, payment_method: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Online</option><option>UPI</option><option>NetBanking</option><option>Card</option><option>Cash</option></select></div>
              <div><label className="font-semibold">Transaction Ref</label><input value={editPayModal.transaction_ref} onChange={(e) => setEditPayModal({ ...editPayModal, transaction_ref: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            </div>
            <div><label className="font-semibold">Remarks</label><input value={editPayModal.remarks} onChange={(e) => setEditPayModal({ ...editPayModal, remarks: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">Save Payment Changes</button>
          </form>
        )}
      </Modal>

      <Modal open={structModal} onClose={() => { setStructModal(false); setEditingStructId(null); }} title={editingStructId ? 'Edit Fee Structure' : 'Create Fee Structure'} maxWidth="max-w-md">
        <form onSubmit={saveStructure} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold">Course *</label>
            <select required value={structForm.course_id} onChange={(e) => setStructForm({ ...structForm, course_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Semester</label><input type="number" min="1" max="8" value={structForm.semester_number} onChange={(e) => setStructForm({ ...structForm, semester_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Amount (INR)</label><input type="number" required value={structForm.amount} onChange={(e) => setStructForm({ ...structForm, amount: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div><label className="font-semibold">Fee Type</label><input required value={structForm.fee_type} onChange={(e) => setStructForm({ ...structForm, fee_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Due Date</label><input type="date" required value={structForm.due_date} onChange={(e) => setStructForm({ ...structForm, due_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          {!editingStructId && (
            <label className="flex items-center gap-2"><input type="checkbox" checked={structForm.apply_to_students} onChange={(e) => setStructForm({ ...structForm, apply_to_students: e.target.checked })} /> Apply immediately to enrolled students</label>
          )}
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">{editingStructId ? 'Save Fee Structure' : 'Create Fee Structure'}</button>
        </form>
      </Modal>

      <Modal open={assignFeeModal} onClose={() => { setAssignFeeModal(false); setEditingFeeId(null); setAssignFeeForm((p) => ({ ...p, student_id: '' })); }} title={editingFeeId ? 'Edit Student Fee Entry' : 'Assign Fee to Student'} maxWidth="max-w-md">
        <form onSubmit={saveStudentFee} className="space-y-3 text-xs">
          {!editingFeeId && (
            <div>
              <label className="font-semibold">Search & Select Student *</label>
              <div className="mt-1">
                <StudentSearchPicker
                  required
                  students={students}
                  value={assignFeeForm.student_id}
                  onChange={(val) => setAssignFeeForm({ ...assignFeeForm, student_id: val })}
                />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold">Fee Type *</label>
              <select value={assignFeeForm.fee_type} onChange={(e) => setAssignFeeForm({ ...assignFeeForm, fee_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option>Tuition Fee</option>
                <option>Exam Fee</option>
                <option>Hostel Fee</option>
                <option>Transport Fee</option>
                <option>Lab / Library Fine</option>
              </select>
            </div>
            <div><label className="font-semibold">Due Date *</label><input type="date" required value={assignFeeForm.due_date} onChange={(e) => setAssignFeeForm({ ...assignFeeForm, due_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div><label className="font-semibold">Fee Title *</label><input required placeholder="e.g. Semester 3 Lab Fee" value={assignFeeForm.title} onChange={(e) => setAssignFeeForm({ ...assignFeeForm, title: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-1 gap-2">
            <div><label className="font-semibold">Amount (INR) *</label><input type="number" min="1" required value={assignFeeForm.total_amount} onChange={(e) => setAssignFeeForm({ ...assignFeeForm, total_amount: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <p className="text-[11px] text-slate-500">Fee concessions/waivers must be submitted under Concessions & Refunds for Treasurer/Principal approval.</p>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold">{editingFeeId ? 'Save Fee Changes' : 'Assign Student Fee'}</button>
        </form>
      </Modal>

      <Modal open={conModal} onClose={() => { setConModal(false); setEditingConId(null); }} title={editingConId ? 'Edit Fee Concession Request' : 'Submit Fee Concession Request'} maxWidth="max-w-md">
        <form onSubmit={saveConcession} className="space-y-3 text-xs">
          {!editingConId && (
            <div>
              <label className="font-semibold">Student Fee Ledger *</label>
              <select required value={conForm.student_fee_id} onChange={(e) => setConForm({ ...conForm, student_fee_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option value="">Select Fee Account...</option>
                {fees.filter((f) => f.balance > 0).map((f) => <option key={f.id} value={f.id}>{f.register_number} — {f.full_name} ({f.title}: Bal ₹{f.balance})</option>)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold">Concession Type *</label>
              <select value={conForm.concession_type} onChange={(e) => setConForm({ ...conForm, concession_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option>Merit Waiver</option>
                <option>Sibling Discount</option>
                <option>Sports Quota</option>
                <option>Financial Hardship</option>
                {conForm.concession_type && !['Merit Waiver', 'Sibling Discount', 'Sports Quota', 'Financial Hardship'].includes(conForm.concession_type) && (
                  <option value={conForm.concession_type}>{conForm.concession_type}</option>
                )}
              </select>
            </div>
            <div><label className="font-semibold">Amount (INR) *</label><input type="number" min="1" required value={conForm.amount} onChange={(e) => setConForm({ ...conForm, amount: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div><label className="font-semibold">Justification *</label><textarea required rows="2" value={conForm.reason} onChange={(e) => setConForm({ ...conForm, reason: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">{editingConId ? 'Save Concession Changes' : 'Submit Concession Request'}</button>
        </form>
      </Modal>

      <Modal open={refModal} onClose={() => { setRefModal(false); setEditingRefId(null); }} title={editingRefId ? 'Edit Fee Refund Request' : 'Submit Fee Refund Request'} maxWidth="max-w-md">
        <form onSubmit={saveRefund} className="space-y-3 text-xs">
          {!editingRefId && (
            <div>
              <label className="font-semibold">Payment Receipt *</label>
              <select required value={refForm.payment_id} onChange={(e) => setRefForm({ ...refForm, payment_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option value="">Select Receipt...</option>
                {payments.map((p) => <option key={p.id} value={p.id}>{p.receipt_number} — {p.full_name} (₹{p.amount})</option>)}
              </select>
            </div>
          )}
          <div><label className="font-semibold">Refund Amount (INR) *</label><input type="number" min="1" required value={refForm.amount} onChange={(e) => setRefForm({ ...refForm, amount: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Reason *</label><textarea required rows="2" value={refForm.reason} onChange={(e) => setRefForm({ ...refForm, reason: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-600 text-white font-semibold">{editingRefId ? 'Save Refund Changes' : 'Submit Refund Request'}</button>
        </form>
      </Modal>

      <Modal open={scholModal} onClose={() => { setScholModal(false); setEditingScholId(null); }} title={editingScholId ? 'Edit Scholarship Award' : 'Award Student Scholarship'} maxWidth="max-w-md">
        <form onSubmit={saveScholarship} className="space-y-3 text-xs">
          {!editingScholId && (
            <>
              <div>
                <label className="font-semibold">Student *</label>
                <div className="mt-1">
                  <StudentSearchPicker
                    required
                    students={students}
                    value={scholForm.student_id}
                    onChange={onScholarshipStudentChange}
                  />
                </div>
              </div>
              {scholStudentFees.length > 0 && (
                <div>
                  <label className="font-semibold">Apply Reduction To Fee Account</label>
                  <select
                    value={scholForm.student_fee_id}
                    onChange={(e) => setScholForm({ ...scholForm, student_fee_id: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"
                  >
                    {scholStudentFees.map((f) => (
                      <option key={f.id} value={f.id}>{f.title} (Total ₹{f.total_amount}, Bal ₹{f.balance})</option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}
          <div><label className="font-semibold">Scholarship Name *</label><input required placeholder="e.g. TKCET Merit Scholarship" value={scholForm.name} onChange={(e) => setScholForm({ ...scholForm, name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold">Benefit Type *</label>
              <select value={scholForm.discount_type} onChange={(e) => setScholForm({ ...scholForm, discount_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option value="Fixed">Fixed (INR)</option>
                <option value="Percentage">Percentage (%)</option>
              </select>
            </div>
            <div>
              <label className="font-semibold">{scholForm.discount_type === 'Percentage' ? 'Percent (1-100) *' : 'Amount (INR) *'}</label>
              <input type="number" min="1" max={scholForm.discount_type === 'Percentage' ? 100 : undefined} required value={scholForm.amount_or_percent} onChange={(e) => setScholForm({ ...scholForm, amount_or_percent: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
          </div>
          {editingScholId ? (
            <div>
              <label className="font-semibold">Status</label>
              <select value={scholForm.status} onChange={(e) => setScholForm({ ...scholForm, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option value="Pending Approval">Pending Approval</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">Submitted automatically to <strong>Fee Concession & Waiver Approvals</strong> and deducted from the student&apos;s main fee upon approval.</p>
          )}
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">{editingScholId ? 'Save Scholarship Changes' : 'Submit Scholarship'}</button>
        </form>
      </Modal>

      <Modal open={!!revokeModal} onClose={() => { setRevokeModal(null); setRevokeReason(''); }} title="Revoke Scholarship Award" maxWidth="max-w-md">
        {revokeModal && (
          <form onSubmit={submitRevokeScholarship} className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
              Revoking <strong>{revokeModal.name}</strong> for <strong>{revokeModal.full_name}</strong> will cancel any pending waiver or reverse an approved fee deduction back onto the student&apos;s fee balance.
            </div>
            <div>
              <label className="font-semibold">Revocation Reason *</label>
              <textarea required rows="2" placeholder="e.g. Attendance below criteria / Administrative review" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-rose-600 text-white font-semibold">Confirm Revoke Scholarship</button>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={
          deleteTarget?.kind === 'structure'
            ? 'Delete Fee Structure'
            : deleteTarget?.kind === 'scholarship'
            ? 'Delete Scholarship Record'
            : deleteTarget?.kind === 'concession'
            ? 'Delete Concession Request'
            : deleteTarget?.kind === 'refund'
            ? 'Delete Refund Request'
            : deleteTarget?.kind === 'payment'
            ? 'Delete Confirmed Payment'
            : 'Delete Student Fee Entry'
        }
        message={
          deleteTarget
            ? `Permanently delete this ${
                deleteTarget.kind === 'structure'
                  ? deleteTarget.item.fee_type
                  : deleteTarget.kind === 'scholarship'
                  ? deleteTarget.item.name
                  : deleteTarget.kind === 'concession'
                  ? `${deleteTarget.item.concession_type} request`
                  : deleteTarget.kind === 'refund'
                  ? `refund request (${deleteTarget.item.receipt_number})`
                  : deleteTarget.kind === 'payment'
                  ? `payment ${deleteTarget.item.receipt_number} (₹${deleteTarget.item.amount}) and restore student fee balance`
                  : deleteTarget.item.title
              }?`
            : ''
        }
        loading={deleting}
      />
    </div>
  );
}

function DeptFeeConfigRow({ cfg, saving, onSave }) {
  const [amount, setAmount] = useState(String(cfg.amount));
  const [label, setLabel] = useState(cfg.label);
  const [desc, setDesc] = useState(cfg.description || '');
  const [active, setActive] = useState(Boolean(cfg.is_active));
  const dirty = amount !== String(cfg.amount) || label !== cfg.label || desc !== (cfg.description || '') || active !== Boolean(cfg.is_active);

  const feeTypeColor = {
    Tuition: 'bg-blue-100 text-blue-800',
    Hostel: 'bg-purple-100 text-purple-800',
    Miscellaneous: 'bg-amber-100 text-amber-800',
  }[cfg.fee_type] || 'bg-slate-100 text-slate-700';

  return (
    <tr className={saving ? 'opacity-60' : ''}>
      <td className="p-3">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs"
        />
        <span className="text-slate-400 text-[10px] mt-0.5 block">{cfg.config_key}</span>
      </td>
      <td className="p-3">
        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${feeTypeColor}`}>{cfg.fee_type}</span>
      </td>
      <td className="p-3">
        <input
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs"
        />
      </td>
      <td className="p-3">
        <input
          type="number"
          min="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs font-mono"
        />
      </td>
      <td className="p-3 text-center">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
          className="w-4 h-4 accent-[#0F294A]"
        />
      </td>
      <td className="p-3 text-right">
        <button
          onClick={() => onSave(cfg.config_key, { label, amount: Number(amount), description: desc, is_active: active ? 1 : 0 })}
          disabled={saving || !dirty}
          className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-[11px] font-semibold disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </td>
    </tr>
  );
}
