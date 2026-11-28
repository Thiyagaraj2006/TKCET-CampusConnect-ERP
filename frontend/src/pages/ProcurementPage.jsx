import React, { useEffect, useState } from 'react';
import { PackageCheck, Plus, CheckCircle, XCircle, Building2, FileSpreadsheet, Edit2, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useDepartmentScope, useToast } from '../context/hooks';
import { currentFiscalYear, localDateOffset } from '../utils/dates';
import { LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge } from '../components/UI';

const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
const emptyVendor = { name: '', category: 'Lab Equipment', gstin: '', contact_person: '', email: '', phone: '' };
const emptyAsset = { name: '', category: 'Computing Hardware', department_id: '', location: '', purchase_cost: '', condition_status: 'Good' };

export default function ProcurementPage() {
  const { user } = useAuth();
  const toast = useToast();
  const { departments } = useDepartmentScope();
  const [tab, setTab] = useState('prs');
  const [data, setData] = useState({ vendors: [], budgets: [], purchaseRequests: [], purchaseOrders: [], invoices: [], assets: [], capabilities: {} });
  const [loading, setLoading] = useState(true);

  const [prModal, setPrModal] = useState(false);
  const [prForm, setPrForm] = useState({ department_id: '', title: '', item_details: '', quantity: 1, estimated_amount: '', justification: '' });
  const [poModal, setPoModal] = useState(null);
  const [poForm, setPoForm] = useState({ vendor_id: '', quotation_ref: '', quoted_amount: '', expected_delivery_date: localDateOffset(14) });
  const [invModal, setInvModal] = useState(false);
  const [invForm, setInvForm] = useState({ invoice_number: '', po_id: '', invoice_amount: '', invoice_date: localDateOffset(0) });
  const [budgetModal, setBudgetModal] = useState(false);
  const [budgetForm, setBudgetForm] = useState({ department_id: '', fiscal_year: currentFiscalYear(), category: 'Lab Capex', allocated_amount: '' });
  const [vendorModal, setVendorModal] = useState(false);
  const [editingVendorId, setEditingVendorId] = useState(null);
  const [vendorForm, setVendorForm] = useState(emptyVendor);
  const [assetModal, setAssetModal] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState(null);
  const [assetForm, setAssetForm] = useState(emptyAsset);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/procurement/overview');
      setData(res);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const cap = data.capabilities || {};

  const decidePR = async (id, decision) => {
    let rejection_reason = '';
    if (decision === 'Rejected') {
      rejection_reason = window.prompt('Enter mandatory rejection reason:') || '';
      if (!rejection_reason.trim()) return;
    }
    try {
      await apiFetch(`/procurement/purchase-requests/${id}/decide`, { method: 'PATCH', body: { decision, rejection_reason } });
      toast.success(`Purchase Request ${decision}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const decideBudget = async (id, status) => {
    let rejection_reason = '';
    if (status === 'Rejected') {
      rejection_reason = window.prompt('Enter rejection reason:') || '';
      if (!rejection_reason.trim()) return;
    }
    try {
      await apiFetch(`/procurement/budgets/${id}`, { method: 'PATCH', body: { status, rejection_reason } });
      toast.success(`Budget ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const submitForm = async (url, body, closeFn, msg, method = 'POST') => {
    try {
      await apiFetch(url, { method, body });
      toast.success(msg);
      closeFn(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const rejectInvoice = async (id) => {
    const rejection_reason = window.prompt('Enter mandatory invoice rejection reason:') || '';
    if (!rejection_reason.trim()) return;
    try {
      await apiFetch(`/procurement/invoices/${id}/advance`, { method: 'PATCH', body: { action: 'reject', rejection_reason: rejection_reason.trim() } });
      toast.success('Invoice rejected');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const deleteItem = async (url, msg) => {
    if (!window.confirm('Confirm removal of this record?')) return;
    try {
      await apiFetch(url, { method: 'DELETE' });
      toast.success(msg);
      load();
    } catch (err) { toast.error(err.message); }
  };

  if (loading) return <LoadingSpinner label="Loading Procurement, Budgets & Asset Ledger..." />;

  const totalBudget = data.budgets.reduce((s, b) => s + (b.status === 'Approved' ? b.allocated_amount : 0), 0);
  const pendingPRs = data.purchaseRequests.filter((p) => p.status.startsWith('Pending')).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Procurement, Vendor POs, Budgets & Fixed Assets"
        subtitle="Tiered PR approvals, 3-way PO/Invoice matching, department budgets, and campus asset register"
        actions={
          <div className="flex flex-wrap gap-2">
            {cap.canCreatePR && (
              <button onClick={() => setPrModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                <Plus className="w-4 h-4" /> New Purchase Request
              </button>
            )}
            {(cap.canCreatePR || cap.canManageProcurement || cap.canFinanceReview || cap.canFinalApprove) && (
              <button onClick={() => setBudgetModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
                <FileSpreadsheet className="w-4 h-4" /> Propose Budget
              </button>
            )}
            {cap.canManageProcurement && (
              <>
                <button onClick={() => { setEditingVendorId(null); setVendorForm(emptyVendor); setVendorModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
                  <Building2 className="w-4 h-4" /> Add Vendor
                </button>
                <button onClick={() => setInvModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                  <Plus className="w-4 h-4" /> Log Invoice
                </button>
              </>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Pending PR Approvals" value={pendingPRs} subtitle={`${data.purchaseRequests.length} total PRs`} icon={PackageCheck} accent="amber" />
        <StatCard title="Approved Capex Budget" value={inr(totalBudget)} subtitle={`${data.budgets.length} department proposals`} accent="blue" />
        <StatCard title="Purchase Orders" value={data.purchaseOrders.length} subtitle={`${data.vendors.length} approved vendors`} accent="indigo" />
        <StatCard title="Tracked Campus Assets" value={data.assets.length} subtitle={`${data.invoices.length} vendor invoices`} accent="emerald" />
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          ['prs', 'Purchase Requests'],
          ['pos', 'Purchase Orders'],
          ['invoices', 'Vendor Invoices (3-Way Match)'],
          ['budgets', 'Department Budgets'],
          ['vendors', 'Vendor Master'],
          ['assets', 'Fixed Assets'],
        ].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === k ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'prs' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">PR No</th><th className="p-3">Dept</th><th className="p-3">Item & Justification</th><th className="p-3">Est. Amount</th><th className="p-3">Status</th><th className="p-3 text-right">Workflow</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.purchaseRequests.map((pr) => (
                <tr key={pr.id}>
                  <td className="p-3 font-bold text-[#0F294A]">{pr.pr_number}</td>
                  <td className="p-3">{pr.department_code || 'Central'}</td>
                  <td className="p-3"><strong>{pr.title}</strong> (Qty {pr.quantity})<div className="text-[11px] text-slate-500">{pr.justification}</div>{pr.rejection_reason && <div className="text-[11px] text-rose-600">Rejected: {pr.rejection_reason}</div>}</td>
                  <td className="p-3 font-bold">{inr(pr.estimated_amount)}</td>
                  <td className="p-3"><StatusBadge status={pr.status} /></td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    {((pr.status === 'Pending Finance' && cap.canFinanceReview) || (pr.status === 'Pending Treasurer' && cap.canFinalApprove)) && (
                      <>
                        <button onClick={() => decidePR(pr.id, 'Approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"><CheckCircle className="w-3 h-3" />Approve</button>
                        <button onClick={() => decidePR(pr.id, 'Rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold"><XCircle className="w-3 h-3" />Reject</button>
                      </>
                    )}
                    {pr.status === 'Approved' && cap.canManageProcurement && (
                      <button onClick={() => { setPoModal(pr); setPoForm({ vendor_id: data.vendors[0]?.id || '', quotation_ref: '', quoted_amount: pr.estimated_amount, expected_delivery_date: localDateOffset(14) }); }} className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold">Issue PO</button>
                    )}
                    {pr.status === 'Pending Finance' && (pr.requested_by === user?.id || user?.role === 'Admin') && (
                      <button onClick={() => deleteItem(`/procurement/purchase-requests/${pr.id}`, 'Purchase request withdrawn')} title="Withdraw PR" className="p-1 rounded text-rose-600 hover:bg-rose-50 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'pos' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">PO No</th><th className="p-3">PR</th><th className="p-3">Vendor</th><th className="p-3">Quote Ref</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.purchaseOrders.map((po) => (
                <tr key={po.id}>
                  <td className="p-3 font-bold text-[#0F294A]">{po.po_number}</td>
                  <td className="p-3">{po.pr_number} — {po.pr_title}</td>
                  <td className="p-3">{po.vendor_name}</td>
                  <td className="p-3">{po.quotation_ref || '—'}</td>
                  <td className="p-3 font-bold">{inr(po.quoted_amount)}</td>
                  <td className="p-3"><StatusBadge status={po.status} /></td>
                  <td className="p-3 text-right">
                    {po.status === 'Issued' && (cap.canManageProcurement || user?.is_hod) && (
                      <button onClick={() => apiFetch(`/procurement/purchase-orders/${po.id}/receive`, { method: 'PATCH' }).then(() => { toast.success('Goods receipt recorded'); load(); }).catch((e) => toast.error(e.message))} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Confirm Goods Receipt</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'invoices' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Invoice No</th><th className="p-3">PO No</th><th className="p-3">Vendor</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3 text-right">3-Way Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="p-3 font-bold text-[#0F294A]">{inv.invoice_number}</td>
                  <td className="p-3">{inv.po_number} ({inv.po_status}){inv.rejection_reason && <div className="text-[11px] text-rose-600">Rejected: {inv.rejection_reason}</div>}</td>
                  <td className="p-3">{inv.vendor_name}</td>
                  <td className="p-3 font-bold">{inr(inv.invoice_amount)}</td>
                  <td className="p-3"><StatusBadge status={inv.payment_status} /></td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    {((inv.payment_status === 'Pending Verification' && cap.canFinanceReview) ||
                      (inv.payment_status === 'Verified' && cap.canFinalApprove) ||
                      (inv.payment_status === 'Authorized' && cap.canManageProcurement)) && (
                      <button onClick={() => apiFetch(`/procurement/invoices/${inv.id}/advance`, { method: 'PATCH', body: { action: 'next' } }).then(() => { toast.success('Invoice workflow advanced'); load(); }).catch((e) => toast.error(e.message))} className="px-2.5 py-1 rounded-lg bg-[#0F294A] text-white font-semibold">
                        {inv.payment_status === 'Pending Verification' ? 'Verify 3-Way Match' : inv.payment_status === 'Verified' ? 'Authorize Payment' : 'Disburse'}
                      </button>
                    )}
                    {['Pending Verification', 'Verified', 'Authorized'].includes(inv.payment_status) && (cap.canManageProcurement || cap.canFinalApprove) && (
                      <button onClick={() => rejectInvoice(inv.id)} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold">Reject</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'budgets' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Fiscal Year</th><th className="p-3">Department</th><th className="p-3">Category</th><th className="p-3">Allocated</th><th className="p-3">Spent</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.budgets.map((b) => (
                <tr key={b.id}>
                  <td className="p-3 font-semibold">{b.fiscal_year}</td>
                  <td className="p-3">{b.department_code || 'Central'}</td>
                  <td className="p-3">{b.category}</td>
                  <td className="p-3 font-bold">{inr(b.allocated_amount)}</td>
                  <td className="p-3">{inr(b.spent_amount)}</td>
                  <td className="p-3"><StatusBadge status={b.status} /></td>
                  <td className="p-3 text-right space-x-1">
                    {b.status === 'Pending Approval' && (cap.canFinalApprove || cap.canFinanceReview) && (
                      <>
                        <button onClick={() => decideBudget(b.id, 'Approved')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Approve</button>
                        <button onClick={() => decideBudget(b.id, 'Rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold">Reject</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'vendors' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Code</th><th className="p-3">Vendor</th><th className="p-3">Category</th><th className="p-3">GSTIN</th><th className="p-3">Contact</th><th className="p-3">Status</th>{cap.canManageProcurement && <th className="p-3 text-right">Actions</th>}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.vendors.map((v) => (
                <tr key={v.id}>
                  <td className="p-3 font-bold">{v.vendor_code}</td>
                  <td className="p-3 font-semibold">{v.name}</td>
                  <td className="p-3">{v.category}</td>
                  <td className="p-3 font-mono">{v.gstin || '—'}</td>
                  <td className="p-3">{v.contact_person} ({v.phone})</td>
                  <td className="p-3"><StatusBadge status={v.status} /></td>
                  {cap.canManageProcurement && (
                    <td className="p-3 text-right space-x-1 whitespace-nowrap">
                      <button onClick={() => { setEditingVendorId(v.id); setVendorForm({ name: v.name || '', category: v.category || 'General Supplies', gstin: v.gstin || '', contact_person: v.contact_person || '', email: v.email || '', phone: v.phone || '' }); setVendorModal(true); }} className="p-1 text-blue-700 hover:bg-blue-50 rounded"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => deleteItem(`/procurement/vendors/${v.id}`, 'Vendor deleted')} className="p-1 text-rose-600 hover:bg-rose-50 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'assets' && (
        <div className="space-y-3">
          {cap.canManageProcurement && (
            <div className="flex justify-end">
              <button onClick={() => { setEditingAssetId(null); setAssetForm(emptyAsset); setAssetModal(true); }} className="px-3.5 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">+ Register Fixed Asset</button>
            </div>
          )}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr><th className="p-3">Asset Tag</th><th className="p-3">Asset Name</th><th className="p-3">Category</th><th className="p-3">Dept / Location</th><th className="p-3">Cost</th><th className="p-3">Condition</th>{cap.canManageProcurement && <th className="p-3 text-right">Actions</th>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.assets.map((a) => (
                  <tr key={a.id}>
                    <td className="p-3 font-bold text-[#0F294A]">{a.asset_tag}</td>
                    <td className="p-3 font-semibold">{a.name}</td>
                    <td className="p-3">{a.category}</td>
                    <td className="p-3">{a.department_code || 'Central'} • {a.location || 'Campus'}</td>
                    <td className="p-3">{inr(a.purchase_cost)}</td>
                    <td className="p-3"><StatusBadge status={a.condition_status} /></td>
                    {cap.canManageProcurement && (
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        <button onClick={() => { setEditingAssetId(a.id); setAssetForm({ name: a.name || '', category: a.category || 'Computing Hardware', department_id: a.department_id || '', location: a.location || '', purchase_cost: a.purchase_cost || 0, condition_status: a.condition_status || 'Good' }); setAssetModal(true); }} className="p-1 text-blue-700 hover:bg-blue-50 rounded"><Edit2 className="w-3.5 h-3.5" /></button>
                        <button onClick={() => deleteItem(`/procurement/assets/${a.id}`, 'Asset deleted')} className="p-1 text-rose-600 hover:bg-rose-50 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={prModal} onClose={() => setPrModal(false)} title="Create Purchase Request">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/procurement/purchase-requests', prForm, setPrModal, 'Purchase request submitted'); }} className="space-y-3 text-xs">
          <select value={prForm.department_id} onChange={(e) => setPrForm({ ...prForm, department_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            <option value="">Central Administration</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
          </select>
          <input required placeholder="Title *" value={prForm.title} onChange={(e) => setPrForm({ ...prForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input required placeholder="Item Details *" value={prForm.item_details} onChange={(e) => setPrForm({ ...prForm, item_details: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="grid grid-cols-2 gap-3">
            <input type="number" min="1" required placeholder="Quantity" value={prForm.quantity} onChange={(e) => setPrForm({ ...prForm, quantity: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
            <input type="number" min="1" required placeholder="Estimated INR *" value={prForm.estimated_amount} onChange={(e) => setPrForm({ ...prForm, estimated_amount: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <textarea required placeholder="Justification *" value={prForm.justification} onChange={(e) => setPrForm({ ...prForm, justification: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" rows="2" />
          <div className="flex justify-end"><button className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Submit PR</button></div>
        </form>
      </Modal>

      <Modal open={!!poModal} onClose={() => setPoModal(null)} title={`Issue PO for ${poModal?.pr_number || ''}`}>
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/procurement/purchase-orders', { pr_id: poModal.id, ...poForm }, () => setPoModal(null), 'Purchase order issued'); }} className="space-y-3 text-xs">
          <select required value={poForm.vendor_id} onChange={(e) => setPoForm({ ...poForm, vendor_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            {data.vendors.map((v) => <option key={v.id} value={v.id}>{v.vendor_code} — {v.name}</option>)}
          </select>
          <input placeholder="Vendor Quotation Ref" value={poForm.quotation_ref} onChange={(e) => setPoForm({ ...poForm, quotation_ref: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="number" required placeholder="Quoted Amount (INR)" value={poForm.quoted_amount} onChange={(e) => setPoForm({ ...poForm, quoted_amount: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="date" value={poForm.expected_delivery_date} onChange={(e) => setPoForm({ ...poForm, expected_delivery_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="flex justify-end"><button className="px-4 py-2 rounded-xl bg-blue-600 text-white font-semibold">Issue PO</button></div>
        </form>
      </Modal>

      <Modal open={invModal} onClose={() => setInvModal(false)} title="Submit Vendor Invoice">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/procurement/invoices', invForm, setInvModal, 'Invoice logged for 3-way match'); }} className="space-y-3 text-xs">
          <select required value={invForm.po_id} onChange={(e) => setInvForm({ ...invForm, po_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            <option value="">Select Purchase Order...</option>
            {data.purchaseOrders.map((po) => <option key={po.id} value={po.id}>{po.po_number} — {po.vendor_name} ({inr(po.quoted_amount)})</option>)}
          </select>
          <input required placeholder="Invoice Number *" value={invForm.invoice_number} onChange={(e) => setInvForm({ ...invForm, invoice_number: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="number" required placeholder="Invoice Amount *" value={invForm.invoice_amount} onChange={(e) => setInvForm({ ...invForm, invoice_amount: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="date" required value={invForm.invoice_date} onChange={(e) => setInvForm({ ...invForm, invoice_date: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="flex justify-end"><button className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold">Submit Invoice</button></div>
        </form>
      </Modal>

      <Modal open={budgetModal} onClose={() => setBudgetModal(false)} title="Propose Department Budget">
        <form onSubmit={(e) => { e.preventDefault(); submitForm('/procurement/budgets', budgetForm, setBudgetModal, 'Budget proposed'); }} className="space-y-3 text-xs">
          <select value={budgetForm.department_id} onChange={(e) => setBudgetForm({ ...budgetForm, department_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            <option value="">Central Administration</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
          </select>
          <input required placeholder="Category" value={budgetForm.category} onChange={(e) => setBudgetForm({ ...budgetForm, category: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="number" required placeholder="Allocated INR *" value={budgetForm.allocated_amount} onChange={(e) => setBudgetForm({ ...budgetForm, allocated_amount: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="flex justify-end"><button className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Submit Proposal</button></div>
        </form>
      </Modal>

      <Modal open={vendorModal} onClose={() => { setVendorModal(false); setEditingVendorId(null); }} title={editingVendorId ? 'Edit Approved Vendor' : 'Add Approved Vendor'}>
        <form onSubmit={(e) => { e.preventDefault(); submitForm(editingVendorId ? `/procurement/vendors/${editingVendorId}` : '/procurement/vendors', vendorForm, () => { setVendorModal(false); setEditingVendorId(null); }, editingVendorId ? 'Vendor updated' : 'Vendor added', editingVendorId ? 'PUT' : 'POST'); }} className="space-y-3 text-xs">
          <input required placeholder="Vendor Company Name *" value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input placeholder="Category" value={vendorForm.category} onChange={(e) => setVendorForm({ ...vendorForm, category: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input placeholder="GSTIN" value={vendorForm.gstin} onChange={(e) => setVendorForm({ ...vendorForm, gstin: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Contact Person" value={vendorForm.contact_person} onChange={(e) => setVendorForm({ ...vendorForm, contact_person: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
            <input placeholder="Phone" value={vendorForm.phone} onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div className="flex justify-end"><button className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingVendorId ? 'Save Changes' : 'Save Vendor'}</button></div>
        </form>
      </Modal>

      <Modal open={assetModal} onClose={() => { setAssetModal(false); setEditingAssetId(null); }} title={editingAssetId ? 'Edit Campus Asset' : 'Register Campus Asset'}>
        <form onSubmit={(e) => { e.preventDefault(); submitForm(editingAssetId ? `/procurement/assets/${editingAssetId}` : '/procurement/assets', assetForm, () => { setAssetModal(false); setEditingAssetId(null); }, editingAssetId ? 'Asset updated' : 'Asset registered', editingAssetId ? 'PUT' : 'POST'); }} className="space-y-3 text-xs">
          <input required placeholder="Asset Name *" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input placeholder="Category" value={assetForm.category} onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input placeholder="Location (e.g. LAB-CS1)" value={assetForm.location} onChange={(e) => setAssetForm({ ...assetForm, location: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="number" placeholder="Cost (INR)" value={assetForm.purchase_cost} onChange={(e) => setAssetForm({ ...assetForm, purchase_cost: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="flex justify-end"><button className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingAssetId ? 'Save Changes' : 'Register Asset'}</button></div>
        </form>
      </Modal>
    </div>
  );
}
