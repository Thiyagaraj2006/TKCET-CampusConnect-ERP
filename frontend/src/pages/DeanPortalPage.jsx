import React, { useEffect, useState } from 'react';
import { Award, BookOpen, FlaskConical, Plus, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useDepartmentScope, useToast } from '../context/hooks';
import { LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge } from '../components/UI';

const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

export default function DeanPortalPage() {
  const { user } = useAuth();
  const toast = useToast();
  const { departments } = useDepartmentScope();

  const isFullLeader = user?.role === 'Admin' || user?.role === 'Management' || user?.is_principal;
  const visibleTabs = isFullLeader
    ? [['academics', 'Dean – Academics / VP Overview'], ['research', 'Dean – Research & Innovation'], ['grievances', 'Dean – Student Affairs']]
    : user?.dean_scope === 'research'
    ? [['research', 'Dean – Research & Innovation']]
    : user?.dean_scope === 'student_affairs' || user?.role === 'Student'
    ? [['grievances', user?.role === 'Student' ? 'My Grievances & Support' : 'Dean – Student Affairs']]
    : [['academics', 'Dean – Academics / VP Overview']];

  const defaultTab = visibleTabs[0][0];

  const [tab, setTab] = useState(defaultTab);
  const [data, setData] = useState({ research: [], grievances: [], academicSummary: [], capabilities: {} });
  const [loading, setLoading] = useState(true);
  const [resModal, setResModal] = useState(false);
  const [resForm, setResForm] = useState({ title: '', project_type: 'Sponsored Grant', department_id: '', funding_agency: '', grant_amount: '' });
  const [grvModal, setGrvModal] = useState(false);
  const [grvForm, setGrvForm] = useState({ student_id: 1, category: 'Academic', subject: '', description: '', severity: 'Normal' });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/deans/overview');
      setData(res);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const cap = data.capabilities || {};

  const decideResearch = async (id, status) => {
    let dean_remarks = '';
    if (status === 'Rejected') {
      dean_remarks = window.prompt('Enter rejection remarks:') || '';
      if (!dean_remarks.trim()) return;
    }
    try {
      await apiFetch(`/deans/research/${id}`, { method: 'PATCH', body: { status, dean_remarks } });
      toast.success(`Research updated: ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const updateGrievance = async (id, status) => {
    let resolution_notes = '';
    if (['Resolved', 'Dismissed'].includes(status)) {
      resolution_notes = window.prompt('Enter closure / resolution notes:') || '';
      if (!resolution_notes.trim()) return;
    }
    try {
      await apiFetch(`/deans/grievances/${id}`, { method: 'PATCH', body: { status, resolution_notes } });
      toast.success(`Ticket updated: ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  if (loading) return <LoadingSpinner label="Loading Scoped Dean Portfolio..." />;

  const totalGrants = data.research.reduce((s, r) => s + (r.status === 'Sanctioned' ? r.grant_amount : 0), 0);
  const openTickets = data.grievances.filter((g) => ['Open', 'In Review', 'Escalated'].includes(g.status)).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Dean & Executive Governance — ${user?.staff_designation || 'Academic Leadership'}`}
        subtitle="Scoped oversight for Academics & Curriculum, Research Grants/Patents, and Student Affairs"
        actions={
          <div className="flex flex-wrap gap-2">
            {(isFullLeader || user?.dean_scope === 'research') && (
              <button onClick={() => setResModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                <Plus className="w-4 h-4" /> Log Research Proposal
              </button>
            )}
            {(isFullLeader || user?.dean_scope === 'student_affairs' || user?.role === 'Student') && (
              <button onClick={() => setGrvModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
                <Plus className="w-4 h-4" /> {user?.role === 'Student' ? 'Submit Grievance' : 'Log Student Grievance'}
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Engineering Departments" value={data.academicSummary.length} subtitle="Curriculum & Timetable Active" icon={BookOpen} accent="blue" />
        <StatCard title="Sanctioned R&D Grants" value={inr(totalGrants)} subtitle={`${data.research.length} total submissions`} icon={FlaskConical} accent="emerald" />
        <StatCard title="Open Student Cases" value={openTickets} subtitle={`${data.grievances.length} total tickets`} icon={ShieldAlert} accent="amber" />
      </div>

      {visibleTabs.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {visibleTabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === k ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
              {l}
            </button>
          ))}
        </div>
      )}

      {tab === 'academics' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Dept Code</th><th className="p-3">Department Name</th><th className="p-3">Active Students</th><th className="p-3">Faculty Strength</th><th className="p-3">Ratio</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.academicSummary.map((d) => (
                <tr key={d.id}>
                  <td className="p-3 font-bold text-[#0F294A]">{d.code}</td>
                  <td className="p-3 font-semibold">{d.name}</td>
                  <td className="p-3">{d.student_count}</td>
                  <td className="p-3">{d.faculty_count}</td>
                  <td className="p-3">{d.faculty_count ? `${(d.student_count / d.faculty_count).toFixed(1)} : 1` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'research' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Code</th><th className="p-3">Title & Agency</th><th className="p-3">Type</th><th className="p-3">Dept / PI</th><th className="p-3">Grant</th><th className="p-3">Status</th><th className="p-3 text-right">Dean Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.research.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-bold text-[#0F294A]">{r.project_code}</td>
                  <td className="p-3"><strong>{r.title}</strong><div className="text-[11px] text-slate-500">{r.funding_agency || 'Internal R&D'}</div></td>
                  <td className="p-3">{r.project_type}</td>
                  <td className="p-3">{r.department_code || 'TKCET'} • {r.pi_name || 'Faculty'}</td>
                  <td className="p-3 font-bold">{inr(r.grant_amount)}</td>
                  <td className="p-3"><StatusBadge status={r.status} /></td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    {cap.canManageResearch && ['Submitted', 'Under Review'].includes(r.status) && (
                      <>
                        <button onClick={() => decideResearch(r.id, r.project_type === 'Journal Publication' ? 'Published' : 'Sanctioned')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Approve</button>
                        <button onClick={() => decideResearch(r.id, 'Rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold">Reject</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'grievances' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Ticket</th><th className="p-3">Student</th><th className="p-3">Category & Issue</th><th className="p-3">Severity</th><th className="p-3">Status</th><th className="p-3 text-right">Student Affairs Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.grievances.map((g) => (
                <tr key={g.id}>
                  <td className="p-3 font-bold text-[#0F294A]">{g.ticket_number}</td>
                  <td className="p-3">{g.student_name || `Student #${g.student_id}`} ({g.department_code || 'Dept'})</td>
                  <td className="p-3"><strong>{g.category}: {g.subject}</strong><div className="text-[11px] text-slate-500">{g.description}</div>{g.resolution_notes && <div className="text-[11px] text-emerald-700">Note: {g.resolution_notes}</div>}</td>
                  <td className="p-3">{g.severity}</td>
                  <td className="p-3"><StatusBadge status={g.status} /></td>
                  <td className="p-3 text-right space-x-1 whitespace-nowrap">
                    {cap.canManageGrievances && ['Open', 'In Review', 'Escalated'].includes(g.status) && (
                      <>
                        <button onClick={() => updateGrievance(g.id, 'Resolved')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Resolve</button>
                        <button onClick={() => updateGrievance(g.id, 'Escalated')} className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold">Escalate</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={resModal} onClose={() => setResModal(false)} title="Submit R&D Proposal / Publication" maxWidth="max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); apiFetch('/deans/research', { method: 'POST', body: resForm }).then(() => { toast.success('Submitted to Dean – Research'); setResModal(false); load(); }).catch((err) => toast.error(err.message)); }} className="space-y-3 text-xs">
          <input required placeholder="Title *" value={resForm.title} onChange={(e) => setResForm({ ...resForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <select value={resForm.project_type} onChange={(e) => setResForm({ ...resForm, project_type: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            <option>Sponsored Grant</option><option>Journal Publication</option><option>Patent</option><option>Consultancy</option>
          </select>
          <select value={resForm.department_id} onChange={(e) => setResForm({ ...resForm, department_id: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            <option value="">Department</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
          </select>
          <input placeholder="Funding Agency / Journal" value={resForm.funding_agency} onChange={(e) => setResForm({ ...resForm, funding_agency: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input type="number" min="0" placeholder="Grant Amount (INR)" value={resForm.grant_amount} onChange={(e) => setResForm({ ...resForm, grant_amount: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <button className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold"><Award className="inline w-3.5 h-3.5 mr-1" />Submit Record</button>
        </form>
      </Modal>

      <Modal open={grvModal} onClose={() => setGrvModal(false)} title="Submit Student Affairs Grievance" maxWidth="max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); apiFetch('/deans/grievances', { method: 'POST', body: grvForm }).then(() => { toast.success('Grievance submitted'); setGrvModal(false); load(); }).catch((err) => toast.error(err.message)); }} className="space-y-3 text-xs">
          <select value={grvForm.category} onChange={(e) => setGrvForm({ ...grvForm, category: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300">
            <option>Academic</option><option>Hostel & Mess</option><option>Anti-Ragging</option><option>Disciplinary</option><option>Scholarship & Welfare</option><option>Campus Facilities</option>
          </select>
          <input required placeholder="Subject *" value={grvForm.subject} onChange={(e) => setGrvForm({ ...grvForm, subject: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <textarea required rows="3" placeholder="Details *" value={grvForm.description} onChange={(e) => setGrvForm({ ...grvForm, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <button className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Submit Ticket</button>
        </form>
      </Modal>
    </div>
  );
}
