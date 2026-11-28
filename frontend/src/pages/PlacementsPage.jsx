import React, { useEffect, useState } from 'react';
import { Award, Building, Download, Edit2, FileText, Plus, Trash2, Upload } from 'lucide-react';
import { apiFetch, downloadWithAuth, uploadFile } from '../services/api';
import { useAuth, useDepartmentScope, useToast } from '../context/hooks';
import { localDateOffset } from '../utils/dates';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge } from '../components/UI';

const emptyCompany = { name: '', industry: '', website: '', hr_name: '', hr_email: '', hr_phone: '', location: '' };
const emptyJob = {
  company_id: '', title: '', package_lpa: 8.5, min_cgpa: 7.0,
  eligible_departments: 'CSE,IT,AIDS', required_skills: '', drive_date: localDateOffset(14),
  deadline: localDateOffset(7), location: '', description: '', status: 'Open',
};

export default function PlacementsPage() {
  const { user } = useAuth();
  const { selectedDeptId } = useDepartmentScope();
  const toast = useToast();
  const isStudent = user?.role === 'Student';
  const canManage = user?.role === 'Admin' || user?.is_institution_leader || (user?.role === 'Staff' && /placement|tpo|\bhr\b/i.test(user?.staff_designation || ''));

  const [tab, setTab] = useState('drives');
  const [data, setData] = useState({ companies: [], jobs: [], applications: [], stats: {}, deptReport: null });
  const [loading, setLoading] = useState(true);

  const [compModal, setCompModal] = useState(false);
  const [editingCompId, setEditingCompId] = useState(null);
  const [compForm, setCompForm] = useState(emptyCompany);

  const [jobModal, setJobModal] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  const [jobForm, setJobForm] = useState(emptyJob);

  const [appModal, setAppModal] = useState(null);
  const [appForm, setAppForm] = useState({ status: 'Applied', interview_round: 'Applied', aptitude_score: '', offer_package_lpa: '', offer_letter_ref: '' });

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [resumeUrl, setResumeUrl] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const qs = selectedDeptId ? `?department_id=${selectedDeptId}` : '';
      setData(await apiFetch(`/placements/overview${qs}`));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [selectedDeptId]);

  const applyJob = async (jobId) => {
    try {
      await apiFetch('/placements/apply', { method: 'POST', body: { job_id: jobId, resume_url: resumeUrl } });
      toast.success('Application submitted to placement drive!');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const updateAppStatus = async (id, status) => {
    try {
      await apiFetch(`/placements/applications/${id}`, { method: 'PATCH', body: { status } });
      toast.success(`Updated status to ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openAppEdit = (a) => {
    setAppModal(a);
    setAppForm({
      status: a.status || 'Applied',
      interview_round: a.interview_round || 'Applied',
      aptitude_score: a.aptitude_score ?? '',
      offer_package_lpa: a.offer_package_lpa ?? '',
      offer_letter_ref: a.offer_letter_ref || '',
    });
  };

  const saveAppDetails = async (e) => {
    e.preventDefault();
    if (!appModal) return;
    try {
      await apiFetch(`/placements/applications/${appModal.id}`, { method: 'PATCH', body: appForm });
      toast.success('Application & offer details updated');
      setAppModal(null);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const handleResumeUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const up = await uploadFile('resumes', file);
      setResumeUrl(up.url);
      toast.success('Resume uploaded and ready for applications');
    } catch (err) { toast.error(err.message); }
  };

  const openCompCreate = () => {
    setEditingCompId(null);
    setCompForm(emptyCompany);
    setCompModal(true);
  };

  const openCompEdit = (c) => {
    setEditingCompId(c.id);
    setCompForm({
      name: c.name || '',
      industry: c.industry || '',
      website: c.website || '',
      hr_name: c.hr_name || '',
      hr_email: c.hr_email || '',
      hr_phone: c.hr_phone || '',
      location: c.location || '',
    });
    setCompModal(true);
  };

  const saveCompany = async (e) => {
    e.preventDefault();
    try {
      if (editingCompId) {
        await apiFetch(`/placements/companies/${editingCompId}`, { method: 'PUT', body: compForm });
        toast.success('Company updated');
      } else {
        await apiFetch('/placements/companies', { method: 'POST', body: compForm });
        toast.success('Company added');
      }
      setEditingCompId(null);
      setCompForm(emptyCompany);
      setCompModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openJobCreate = () => {
    setEditingJobId(null);
    setJobForm({ ...emptyJob, company_id: data.companies?.[0]?.id ? String(data.companies[0].id) : '' });
    setJobModal(true);
  };

  const openJobEdit = (j) => {
    setEditingJobId(j.id);
    setJobForm({
      company_id: String(j.company_id || ''),
      title: j.title || '',
      package_lpa: j.package_lpa ?? 8.5,
      min_cgpa: j.min_cgpa ?? 7.0,
      eligible_departments: j.eligible_departments || 'All',
      required_skills: j.required_skills || '',
      drive_date: j.drive_date || localDateOffset(14),
      deadline: j.deadline || localDateOffset(7),
      location: j.location || '',
      description: j.description || '',
      status: j.status || 'Open',
    });
    setJobModal(true);
  };

  const saveJob = async (e) => {
    e.preventDefault();
    try {
      if (editingJobId) {
        await apiFetch(`/placements/jobs/${editingJobId}`, { method: 'PUT', body: jobForm });
        toast.success('Placement drive updated');
      } else {
        await apiFetch('/placements/jobs', { method: 'POST', body: jobForm });
        toast.success('Job drive posted');
      }
      setEditingJobId(null);
      setJobForm(emptyJob);
      setJobModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const endpointMap = {
        company: `/placements/companies/${deleteTarget.id}`,
        job: `/placements/jobs/${deleteTarget.id}`,
        application: `/placements/applications/${deleteTarget.id}`,
      };
      await apiFetch(endpointMap[deleteTarget.type], { method: 'DELETE' });
      toast.success(`${deleteTarget.kind} deleted`);
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <LoadingSpinner />;

  const appliedJobIds = new Set((data.applications || []).map((a) => a.job_id));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Training & Placement Cell"
        subtitle="Company partners, campus job drives, student applications, offer tracking, and placement analytics"
        actions={
          <div className="flex flex-wrap gap-2">
            {isStudent && (
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold cursor-pointer">
                <Upload className="w-4 h-4 text-blue-700" /> {resumeUrl ? 'Resume Attached' : 'Upload Resume'}
                <input type="file" accept=".pdf,.doc,.docx" onChange={handleResumeUpload} className="hidden" />
              </label>
            )}
            {!isStudent && (
              <button
                onClick={() => downloadWithAuth(`/reports/placements/export?format=xlsx${selectedDeptId ? `&department_id=${selectedDeptId}` : ''}`, 'campusconnect-placements.xlsx').catch((err) => toast.error(err.message))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
              >
                <Download className="w-4 h-4" /> Export Dept Excel
              </button>
            )}
            {canManage && (
              <>
                <button onClick={openCompCreate} className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">Add Company</button>
                <button onClick={openJobCreate} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"><Plus className="w-4 h-4" />Post Drive</button>
              </>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Students Placed" value={data.stats?.total_placed || 0} icon={Award} accent="emerald" />
        <StatCard title="Highest Package" value={`${data.stats?.highest_package || 0} LPA`} icon={Award} accent="blue" />
        <StatCard title="Average Package" value={`${data.stats?.avg_package || 0} LPA`} icon={Building} accent="sky" />
      </div>

      {!isStudent && (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setTab('drives')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'drives' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Drives & Applications</button>
          <button onClick={() => setTab('companies')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'companies' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Recruiting Companies ({data.companies?.length || 0})</button>
          <button onClick={() => setTab('report')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'report' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Department Placement Report</button>
        </div>
      )}

      {tab === 'companies' && !isStudent ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-sm text-slate-900">Registered Recruiting Companies</h3>
            {canManage && (
              <button onClick={openCompCreate} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-semibold">
                <Plus className="w-3.5 h-3.5" /> Add Company
              </button>
            )}
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Company</th><th className="p-3">Industry</th><th className="p-3">HR Contact</th><th className="p-3">Location</th><th className="p-3">Drives</th>{canManage && <th className="p-3 text-right">Actions</th>}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data.companies || []).map((c) => {
                const driveCount = (data.jobs || []).filter((j) => j.company_id === c.id).length;
                return (
                  <tr key={c.id}>
                    <td className="p-3">
                      <div className="font-bold text-[#0F294A]">{c.name}</div>
                      {c.website && <div className="text-[11px] text-slate-500">{c.website}</div>}
                    </td>
                    <td className="p-3">{c.industry}</td>
                    <td className="p-3"><div>{c.hr_name}</div><div className="text-[11px] text-slate-500">{c.hr_email}{c.hr_phone ? ` • ${c.hr_phone}` : ''}</div></td>
                    <td className="p-3">{c.location || '-'}</td>
                    <td className="p-3 font-semibold tabular-nums">{driveCount}</td>
                    {canManage && (
                      <td className="p-3 text-right space-x-1">
                        <button onClick={() => openCompEdit(c)} className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700" title="Edit Company"><Edit2 className="w-4 h-4" /></button>
                        <button onClick={() => setDeleteTarget({ type: 'company', kind: 'Company', id: c.id, message: `Delete recruiting company "${c.name}" and its associated drives?` })} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete Company"><Trash2 className="w-4 h-4" /></button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : tab === 'report' && data.deptReport ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <StatCard title="Total Applications" value={data.deptReport.summary?.total_applications || 0} accent="blue" />
            <StatCard title="In Interview Process" value={data.deptReport.summary?.in_process || 0} accent="amber" />
            <StatCard title="Selected / Offers" value={data.deptReport.summary?.selected_count || 0} accent="emerald" />
            <StatCard title="Dept Highest LPA" value={`${data.deptReport.summary?.highest_lpa || 0} LPA`} subtitle={`Avg: ${data.deptReport.summary?.avg_lpa || 0} LPA`} accent="sky" />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
            <h3 className="font-bold text-sm text-slate-900 mb-3">Department-wise Placement Report</h3>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-3">Department</th>
                  <th className="p-3">Total Students</th>
                  <th className="p-3">Applicants</th>
                  <th className="p-3">In Process</th>
                  <th className="p-3">Placed</th>
                  <th className="p-3">Placement %</th>
                  <th className="p-3">Highest LPA</th>
                  <th className="p-3">Avg LPA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.deptReport.departmentWise?.map((dw) => (
                  <tr key={dw.department_id}>
                    <td className="p-3 font-bold text-[#0F294A]">{dw.department_code} - {dw.department_name}</td>
                    <td className="p-3 tabular-nums">{dw.total_students}</td>
                    <td className="p-3 tabular-nums">{dw.applicants}</td>
                    <td className="p-3 text-amber-700 font-semibold tabular-nums">{dw.in_process}</td>
                    <td className="p-3 text-emerald-700 font-bold tabular-nums">{dw.placed_students}</td>
                    <td className="p-3 font-bold tabular-nums">{dw.placement_percentage}%</td>
                    <td className="p-3 font-semibold tabular-nums">{dw.highest_lpa} LPA</td>
                    <td className="p-3 tabular-nums">{dw.avg_lpa} LPA</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
            <h3 className="font-bold text-sm text-slate-900 mb-3">Company-wise Placement Summary {user?.department_code && !user?.is_institution_leader ? `(${user.department_code})` : ''}</h3>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr><th className="p-3">Company</th><th className="p-3">Role</th><th className="p-3">Package (LPA)</th><th className="p-3">Applicants</th><th className="p-3">Selected</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.deptReport.companyWise?.map((cw, i) => (
                  <tr key={i}>
                    <td className="p-3 font-bold text-[#0F294A]">{cw.company_name}</td>
                    <td className="p-3">{cw.job_title}</td>
                    <td className="p-3 font-semibold tabular-nums">{cw.package_lpa} LPA</td>
                    <td className="p-3 tabular-nums">{cw.applicants}</td>
                    <td className="p-3 font-bold text-emerald-700 tabular-nums">{cw.selected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h3 className="font-bold text-sm text-slate-900">Placement Drives & Job Openings</h3>
            {data.jobs.map((j) => (
              <div key={j.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-[#0F294A]">{j.title}</div>
                    <div className="text-slate-600">{j.company_name}{j.location ? ` • ${j.location}` : ''}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-bold text-emerald-700 text-sm tabular-nums">{j.package_lpa} LPA</span>
                    {canManage && (
                      <>
                        <button onClick={() => openJobEdit(j)} className="p-1 rounded-lg hover:bg-blue-100 text-blue-700" title="Edit Drive"><Edit2 className="w-3.5 h-3.5" /></button>
                        <button onClick={() => setDeleteTarget({ type: 'job', kind: 'Placement drive', id: j.id, message: `Delete job drive "${j.title}" (${j.company_name})? Existing applications for this drive will also be removed.` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Delete Drive"><Trash2 className="w-3.5 h-3.5" /></button>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-slate-600">Min CGPA: <strong>{j.min_cgpa}</strong> • Depts: <strong>{j.eligible_departments}</strong>{j.required_skills ? ` • Skills: ${j.required_skills}` : ''}</div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200/60">
                  <span>Drive: {j.drive_date} (Due {j.deadline}) • {j.applicant_count} applicants</span>
                  {isStudent && j.status === 'Open' ? (
                    appliedJobIds.has(j.id) ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">Applied</span>
                    ) : (
                      <button onClick={() => applyJob(j.id)} className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white font-semibold">Apply Now</button>
                    )
                  ) : <StatusBadge status={j.status} />}
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-sm text-slate-900 mb-3">Applications & Selection Pipeline</h3>
            <div className="space-y-2.5 text-xs">
              {data.applications.map((a) => (
                <div key={a.id} className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">{a.full_name} ({a.register_number}) <span className="font-normal text-slate-500">• {a.department_code}</span></div>
                    <div className="text-slate-500">
                      {a.company_name} — {a.job_title} ({a.offer_package_lpa || a.package_lpa} LPA)
                      {a.interview_round ? ` • Round: ${a.interview_round}` : ''}
                      {a.aptitude_score !== null && a.aptitude_score !== undefined ? ` • Aptitude: ${a.aptitude_score}` : ''}
                    </div>
                    {a.offer_letter_ref && <div className="text-emerald-700 font-semibold">Offer Ref: {a.offer_letter_ref}</div>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {a.resume_url && (
                      <button onClick={() => downloadWithAuth(a.resume_url, `resume-${a.register_number}.pdf`, { openInNewTab: true }).catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium" title="View Resume">
                        <FileText className="w-3 h-3" /> Resume
                      </button>
                    )}
                    <StatusBadge status={a.status} />
                    {canManage && (
                      <>
                        <select value={a.status} onChange={(e) => updateAppStatus(a.id, e.target.value)} className="px-2 py-1 rounded-lg border border-slate-300">
                          {['Applied', 'Shortlisted', 'Interview', 'Selected', 'Offer Accepted', 'Rejected'].map((st) => <option key={st}>{st}</option>)}
                        </select>
                        <button onClick={() => openAppEdit(a)} className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700" title="Edit Round & Offer Details"><Edit2 className="w-3.5 h-3.5" /></button>
                        <button onClick={() => setDeleteTarget({ type: 'application', kind: 'Application', id: a.id, message: `Remove placement application from ${a.full_name} for ${a.company_name}?` })} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Remove Application"><Trash2 className="w-3.5 h-3.5" /></button>
                      </>
                    )}
                    {isStudent && a.status === 'Applied' && (
                      <button onClick={() => setDeleteTarget({ type: 'application', kind: 'Application', id: a.id, message: `Withdraw your application for ${a.job_title} at ${a.company_name}?` })} className="px-2 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 font-medium">
                        Withdraw
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal open={compModal} onClose={() => setCompModal(false)} title={editingCompId ? 'Edit Recruiting Company' : 'Register Recruiting Company'} maxWidth="max-w-md">
        <form onSubmit={saveCompany} className="space-y-3 text-xs">
          <input required placeholder="Company Name *" value={compForm.name} onChange={(e) => setCompForm({ ...compForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="Industry *" value={compForm.industry} onChange={(e) => setCompForm({ ...compForm, industry: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
            <input placeholder="Location (City)" value={compForm.location} onChange={(e) => setCompForm({ ...compForm, location: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="HR Contact Name *" value={compForm.hr_name} onChange={(e) => setCompForm({ ...compForm, hr_name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
            <input placeholder="HR Phone" value={compForm.hr_phone} onChange={(e) => setCompForm({ ...compForm, hr_phone: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <input type="email" required placeholder="HR Email *" value={compForm.hr_email} onChange={(e) => setCompForm({ ...compForm, hr_email: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <input placeholder="Company Website (https://...)" value={compForm.website} onChange={(e) => setCompForm({ ...compForm, website: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingCompId ? 'Save Company Changes' : 'Save Company'}</button>
        </form>
      </Modal>

      <Modal open={jobModal} onClose={() => setJobModal(false)} title={editingJobId ? 'Edit Placement Job Drive' : 'Post Placement Job Drive'} maxWidth="max-w-md">
        <form onSubmit={saveJob} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className={editingJobId ? '' : 'col-span-2'}>
              <label className="font-semibold">Company *</label>
              <select required value={jobForm.company_id} onChange={(e) => setJobForm({ ...jobForm, company_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option value="">Select Company</option>
                {data.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {editingJobId && (
              <div>
                <label className="font-semibold">Drive Status</label>
                <select value={jobForm.status} onChange={(e) => setJobForm({ ...jobForm, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                  <option>Open</option><option>Closed</option><option>Completed</option>
                </select>
              </div>
            )}
          </div>
          <input required placeholder="Job Title *" value={jobForm.title} onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Package (LPA)</label><input type="number" step="0.1" value={jobForm.package_lpa} onChange={(e) => setJobForm({ ...jobForm, package_lpa: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Min CGPA</label><input type="number" step="0.1" value={jobForm.min_cgpa} onChange={(e) => setJobForm({ ...jobForm, min_cgpa: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Eligible Departments</label><input value={jobForm.eligible_departments} onChange={(e) => setJobForm({ ...jobForm, eligible_departments: e.target.value })} placeholder="CSE,IT,AIDS" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Work Location</label><input value={jobForm.location} onChange={(e) => setJobForm({ ...jobForm, location: e.target.value })} placeholder="Chennai / Hybrid" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <input placeholder="Required Skills" value={jobForm.required_skills} onChange={(e) => setJobForm({ ...jobForm, required_skills: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Drive Date *</label><input type="date" required value={jobForm.drive_date} onChange={(e) => setJobForm({ ...jobForm, drive_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Deadline *</label><input type="date" required value={jobForm.deadline} onChange={(e) => setJobForm({ ...jobForm, deadline: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingJobId ? 'Save Drive Changes' : 'Publish Job Drive'}</button>
        </form>
      </Modal>

      <Modal open={!!appModal} onClose={() => setAppModal(null)} title={appModal ? `Update Application — ${appModal.full_name}` : 'Update Application'} maxWidth="max-w-md">
        <form onSubmit={saveAppDetails} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold">Selection Status</label>
              <select value={appForm.status} onChange={(e) => setAppForm({ ...appForm, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                {['Applied', 'Shortlisted', 'Interview', 'Selected', 'Offer Accepted', 'Rejected'].map((st) => <option key={st}>{st}</option>)}
              </select>
            </div>
            <div>
              <label className="font-semibold">Interview Round</label>
              <input value={appForm.interview_round} onChange={(e) => setAppForm({ ...appForm, interview_round: e.target.value })} placeholder="Technical Round 1 / HR Round" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div>
              <label className="font-semibold">Aptitude Score</label>
              <input type="number" step="0.5" min="0" max="100" value={appForm.aptitude_score} onChange={(e) => setAppForm({ ...appForm, aptitude_score: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
            <div>
              <label className="font-semibold">Offer Package (LPA)</label>
              <input type="number" step="0.1" min="0" value={appForm.offer_package_lpa} onChange={(e) => setAppForm({ ...appForm, offer_package_lpa: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
            </div>
          </div>
          <div>
            <label className="font-semibold">Offer Letter Reference</label>
            <input value={appForm.offer_letter_ref} onChange={(e) => setAppForm({ ...appForm, offer_letter_ref: e.target.value })} placeholder="TKCET-OFFER-2026-001" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Application Details</button>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={deleteTarget ? `Delete ${deleteTarget.kind}` : 'Confirm Deletion'}
        message={deleteTarget?.message || ''}
        loading={deleting}
      />
    </div>
  );
}
