import React, { useEffect, useState } from 'react';
import { Wallet, FileText, CheckCircle, XCircle, ShieldCheck, Download } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { currentYearMonth } from '../utils/dates';
import { LoadingSpinner, PageHeader, StatCard, StatusBadge } from '../components/UI';

export default function PayrollPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState('payslips');
  const [rows, setRows] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [canApprove, setCanApprove] = useState(false);
  const [canViewDeptReport, setCanViewDeptReport] = useState(false);
  const [deptReport, setDeptReport] = useState({ summary: {}, data: [] });
  const [payMonth, setPayMonth] = useState(() => currentYearMonth());
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/payroll');
      setRows(res.data || []);
      setCanManage(!!res.canManage);
      setCanApprove(!!res.canApprove);
      setCanViewDeptReport(!!res.canViewDeptReport);
      if (res.canViewDeptReport) {
        const dr = await apiFetch('/payroll/dept-report');
        setDeptReport(dr);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const generateMonthly = async () => {
    try {
      const res = await apiFetch('/payroll/generate', { method: 'POST', body: { pay_month: payMonth, default_bonus: 2000 } });
      toast.success(res.message);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const approvePayroll = async (id, decision) => {
    let rejection_reason = '';
    if (decision === 'Rejected') {
      rejection_reason = window.prompt('Enter mandatory payroll rejection reason:') || '';
      if (!rejection_reason.trim()) return;
    }
    try {
      await apiFetch(`/payroll/${id}/approve`, { method: 'PATCH', body: { decision, rejection_reason } });
      toast.success(`Payroll ${decision}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const markPaid = async (id) => {
    try {
      await apiFetch(`/payroll/${id}/pay`, { method: 'PATCH' });
      toast.success('Salary disbursed');
      load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payroll & Payslip Management"
        subtitle="Salary calculations, leave deductions, PDF payslips, and department payroll reports"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canViewDeptReport && (
              <button onClick={() => downloadWithAuth('/reports/payroll/export?format=xlsx', 'campusconnect-payroll.xlsx').catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
                <Download className="w-4 h-4" /> Export Excel
              </button>
            )}
            {canManage && (
              <>
                <input type="month" value={payMonth} onChange={(e) => setPayMonth(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs" />
                <button onClick={generateMonthly} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                  <Wallet className="w-4 h-4" /> Run Monthly Payroll
                </button>
              </>
            )}
          </div>
        }
      />

      {canViewDeptReport && (
        <div className="flex gap-2">
          <button onClick={() => setTab('payslips')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'payslips' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>
            {canManage ? 'All Payroll Records' : 'My Payslips'}
          </button>
          <button onClick={() => setTab('dept-report')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'dept-report' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>
            Department Payroll Report {user?.department_code ? `(${user.department_code})` : ''}
          </button>
        </div>
      )}

      {loading ? <LoadingSpinner /> : tab === 'dept-report' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <StatCard title="Records" value={deptReport.summary?.records_count || 0} subtitle={`${deptReport.summary?.paid_count || 0} Paid`} accent="blue" />
            <StatCard title="Total Gross" value={`₹${Number(deptReport.summary?.total_gross || 0).toLocaleString('en-IN')}`} accent="sky" />
            <StatCard title="Deductions & Tax" value={`₹${Number(deptReport.summary?.total_deductions || 0).toLocaleString('en-IN')}`} accent="amber" />
            <StatCard title="Total Net Disbursed" value={`₹${Number(deptReport.summary?.total_net || 0).toLocaleString('en-IN')}`} accent="emerald" />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr><th className="p-3">Payslip No</th><th className="p-3">Month</th><th className="p-3">Employee</th><th className="p-3">Dept</th><th className="p-3">Gross</th><th className="p-3">Deductions</th><th className="p-3">Net Salary</th><th className="p-3">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deptReport.data?.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 font-bold text-[#0F294A]">{p.payslip_number}</td>
                    <td className="p-3">{p.pay_month}</td>
                    <td className="p-3"><strong>{p.full_name}</strong> ({p.employee_id})</td>
                    <td className="p-3">{p.department_code || 'Admin'}</td>
                    <td className="p-3">₹{Number(p.gross_salary).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-rose-700">-₹{Number(p.deductions + p.tax_amount + p.leave_deduction).toLocaleString('en-IN')}</td>
                    <td className="p-3 font-bold text-emerald-700">₹{Number(p.net_salary).toLocaleString('en-IN')}</td>
                    <td className="p-3"><StatusBadge status={p.payment_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Payslip No</th><th className="p-3">Month</th><th className="p-3">Employee</th><th className="p-3">Gross</th><th className="p-3">Deductions & Tax</th><th className="p-3">Net Salary</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-bold text-[#0F294A]">{p.payslip_number}</td>
                  <td className="p-3">{p.pay_month}</td>
                  <td className="p-3"><strong>{p.full_name}</strong> ({p.employee_id})<div className="text-[11px] text-slate-500">{p.designation}</div></td>
                  <td className="p-3">₹{Number(p.gross_salary).toLocaleString('en-IN')}</td>
                  <td className="p-3 text-rose-700">-₹{Number(p.deductions + p.tax_amount + p.leave_deduction).toLocaleString('en-IN')}</td>
                  <td className="p-3 font-bold text-emerald-700">₹{Number(p.net_salary).toLocaleString('en-IN')}</td>
                  <td className="p-3"><StatusBadge status={p.payment_status === 'Paid' ? 'Paid' : (p.approval_status || p.payment_status)} />{p.rejection_reason && <div className="text-[10px] text-rose-600 mt-0.5">{p.rejection_reason}</div>}</td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    {canApprove && p.payment_status !== 'Paid' && (p.approval_status || 'Pending Finance') === 'Pending Finance' && (
                      <>
                        <button onClick={() => approvePayroll(p.id, 'Approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold"><ShieldCheck className="w-3 h-3" />Approve</button>
                        <button onClick={() => approvePayroll(p.id, 'Rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold"><XCircle className="w-3 h-3" />Reject</button>
                      </>
                    )}
                    {canManage && p.payment_status === 'Pending' && p.approval_status === 'Approved' && (
                      <button onClick={() => markPaid(p.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"><CheckCircle className="w-3 h-3" />Disburse</button>
                    )}
                    <button onClick={() => downloadWithAuth(`/payroll/${p.id}/payslip`, `${p.payslip_number}.pdf`, { openInNewTab: true }).catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-semibold">
                      <FileText className="w-3.5 h-3.5" /> PDF Payslip
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
