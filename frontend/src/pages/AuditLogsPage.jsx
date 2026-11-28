import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, Search } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useToast } from '../context/hooks';
import { LoadingSpinner, PageHeader, Pagination } from '../components/UI';

export default function AuditLogsPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [modules, setModules] = useState([]);
  const [moduleFilter, setModuleFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [chainStatus, setChainStatus] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page,
        limit: 25,
        ...(moduleFilter ? { module: moduleFilter } : {}),
        ...(search ? { search } : {}),
      }).toString();
      const res = await apiFetch(`/audit-logs?${qs}`);
      setRows(res.data || []);
      setModules(res.modules || []);
      setTotal(res.total || 0);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [moduleFilter, search, page]);

  const verifyIntegrity = async () => {
    try {
      const res = await apiFetch('/audit-logs/verify-chain');
      setChainStatus(res);
      if (res.valid) toast.success(`Hash chain intact across ${res.verifiedCount} records`);
      else toast.error(`Tampering detected at log ID #${res.brokenId}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Security Audit Logs & Integrity Ledger"
        subtitle="Filterable audit trail across authentication, finance, approvals, and system changes"
        actions={
          <button onClick={verifyIntegrity} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
            <ShieldCheck className="w-4 h-4" /> Verify SHA-256 Chain
          </button>
        }
      />

      {chainStatus && (
        <div className={`rounded-2xl border p-4 text-xs flex items-center gap-3 ${chainStatus.valid ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
          {chainStatus.valid ? <ShieldCheck className="w-5 h-5 text-emerald-600" /> : <ShieldAlert className="w-5 h-5 text-rose-600" />}
          <span>
            {chainStatus.valid
              ? `Cryptographic audit integrity verified cleanly across ${chainStatus.verifiedCount} chained event(s).`
              : `Integrity alert: hash mismatch detected at audit row #${chainStatus.brokenId}.`}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-3 bg-white p-4 rounded-2xl border border-slate-200">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search username, action, details, or entity..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50"
          />
        </div>
        <select value={moduleFilter} onChange={(e) => { setModuleFilter(e.target.value); setPage(1); }} className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white">
          <option value="">All Modules</option>
          {modules.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">ID</th><th className="p-3">Timestamp</th><th className="p-3">Actor</th><th className="p-3">Module</th><th className="p-3">Action</th><th className="p-3">Details</th><th className="p-3">Hash</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 text-slate-400">#{r.id}</td>
                  <td className="p-3 text-slate-500 whitespace-nowrap">{r.created_at}</td>
                  <td className="p-3 font-semibold">{r.username || 'system'}</td>
                  <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-100 font-medium">{r.module}</span></td>
                  <td className="p-3 font-bold text-[#0F294A]">{r.action}</td>
                  <td className="p-3">{r.details}</td>
                  <td className="p-3 font-mono text-[10px] text-slate-400">{r.row_hash ? `${r.row_hash.slice(0, 10)}…` : 'legacy'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={page} total={total} limit={25} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
