import React, { useEffect, useState } from 'react';
import { UserCheck, Plus, CheckCircle, XCircle, CreditCard, Edit2, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useToast } from '../context/hooks';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge } from '../components/UI';

const emptyApp = {
  full_name: '', dob: '', gender: 'Female', email: '', phone: '',
  address: '', parent_name: '', parent_phone: '', previous_qualification: '',
  previous_institution: '', marks_percentage: '', department_id: '', course_id: '',
};

export default function AdmissionsPage({ publicMode = false }) {
  const toast = useToast();
  const [applications, setApplications] = useState([]);
  const [stats, setStats] = useState({});
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(!publicMode);
  const [modalOpen, setModalOpen] = useState(publicMode);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyApp);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [submittedApp, setSubmittedApp] = useState(null);
  const [options, setOptions] = useState({ departments: [], courses: [], college: {}, academicYear: {} });

  useEffect(() => {
    apiFetch('/admissions/options')
      .then((res) => {
        const deps = res.departments || [];
        const crs = res.courses || [];
        setOptions({ departments: deps, courses: crs, college: res.college || {}, academicYear: res.academicYear || {} });
        setForm((prev) => ({
          ...prev,
          department_id: prev.department_id || deps[0]?.id || '',
          course_id: prev.course_id || crs[0]?.id || '',
        }));
      })
      .catch(() => {});
  }, []);

  const load = async () => {
    if (publicMode) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ status: statusFilter, search }).toString();
      const res = await apiFetch(`/admissions?${qs}`);
      setApplications(res.data || []);
      setStats(res.stats || {});
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [statusFilter, search]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/admissions/${editingId}`, { method: 'PUT', body: form });
        toast.success('Application updated');
        setEditingId(null);
        setModalOpen(false);
        setForm(emptyApp);
        load();
      } else {
        const res = await apiFetch('/admissions', { method: 'POST', body: form });
        toast.success(`Application ${res.admission.application_number} submitted!`);
        if (publicMode) {
          setSubmittedApp(res.admission);
        } else {
          setModalOpen(false);
          setForm(emptyApp);
          load();
        }
      }
    } catch (err) {
      toast.error(err.message);
    }
  };

  const openEdit = (a) => {
    setEditingId(a.id);
    setForm({
      full_name: a.full_name || '',
      dob: a.dob || '2007-05-10',
      gender: a.gender || 'Female',
      email: a.email || '',
      phone: a.phone || '',
      address: a.address || '',
      parent_name: a.parent_name || '',
      parent_phone: a.parent_phone || '',
      previous_qualification: a.previous_qualification || '12th CBSE',
      previous_institution: a.previous_institution || '',
      marks_percentage: a.marks_percentage ?? 85,
      department_id: a.department_id || 1,
      course_id: a.course_id || 1,
    });
    setModalOpen(true);
  };

  const rejectApplication = async (id) => {
    const reason = window.prompt('Enter mandatory rejection reason:') || '';
    if (!reason.trim()) return;
    await updateWorkflow(id, { status: 'Rejected', review_notes: reason.trim() });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/admissions/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Application deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const updateWorkflow = async (id, patch) => {
    try {
      await apiFetch(`/admissions/${id}/workflow`, { method: 'PATCH', body: patch });
      toast.success('Application workflow updated');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const admitStudent = async (id) => {
    try {
      const res = await apiFetch(`/admissions/${id}/admit`, { method: 'POST' });
      toast.success(`Admitted! Register No: ${res.student.register_number} (Login: ${res.login.username})`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (publicMode) {
    return (
      <div className="min-h-screen bg-slate-100 py-10 px-4">
        <div className="max-w-3xl mx-auto bg-white rounded-3xl shadow-lg border border-slate-200 p-8">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <img src="/tkcet-logo.jpg" alt="TKCET Logo" className="w-14 h-14 rounded-full object-cover border border-amber-300" />
              <div>
                <h1 className="text-xl font-bold text-[#0F294A]">{options.college?.college_name || 'CampusConnect Digital ERP'}</h1>
                <p className="text-xs text-amber-700 font-semibold italic">
                  {options.college?.tagline ? `"${options.college.tagline}" — ` : ''}Online Admission {options.academicYear?.label || ''}
                </p>
              </div>
            </div>
            <a href="/login" className="text-xs font-semibold text-blue-700 hover:underline">Back to Login</a>
          </div>
          {submittedApp ? (
            <div className="p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
              <h2 className="text-lg font-bold text-emerald-900">Application Received!</h2>
              <p className="text-sm text-emerald-800">Application Number: <strong>{submittedApp.application_number}</strong></p>
              <p className="text-xs text-emerald-700">Our Admissions Office will verify your documents and notify you via email.</p>
              <button onClick={() => { setSubmittedApp(null); setForm(emptyApp); }} className="mt-3 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                Submit Another Application
              </button>
            </div>
          ) : (
            <AdmissionForm form={form} setForm={setForm} onSubmit={handleSubmit} options={options} />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admission Management"
        subtitle="Review applications, verify eligibility, collect admission fees, and convert to student records"
        actions={
          <button onClick={() => { setEditingId(null); setForm(emptyApp); setModalOpen(true); }} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> New Application
          </button>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <StatCard title="Total" value={stats.total || 0} />
        <StatCard title="Applied" value={stats.applied || 0} accent="sky" />
        <StatCard title="Under Review" value={stats.under_review || 0} accent="amber" />
        <StatCard title="Approved" value={stats.approved || 0} accent="blue" />
        <StatCard title="Fee Paid" value={stats.fee_paid || 0} accent="indigo" />
        <StatCard title="Admitted" value={stats.admitted || 0} accent="emerald" />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search applicant or app number..." className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs" />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">All Workflow Stages</option>
          {['Applied', 'Under Review', 'Approved', 'Fee Paid', 'Admitted', 'Rejected'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">App No</th>
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Course / Dept</th>
                <th className="px-4 py-3">Qualification</th>
                <th className="px-4 py-3">Checks</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Workflow Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {applications.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 font-bold text-[#0F294A]">{a.application_number}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{a.full_name}</div>
                    <div className="text-[11px] text-slate-500">{a.email} • {a.phone}</div>
                  </td>
                  <td className="px-4 py-3">{a.department_code} • {a.course_name}</td>
                  <td className="px-4 py-3">{a.previous_qualification} ({a.marks_percentage}%)</td>
                  <td className="px-4 py-3 space-y-1">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={!!a.certificates_verified} onChange={(e) => updateWorkflow(a.id, { certificates_verified: e.target.checked })} />
                      <span>Certs Verified</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={!!a.eligibility_verified} onChange={(e) => updateWorkflow(a.id, { eligibility_verified: e.target.checked })} />
                      <span>Eligible</span>
                    </label>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={a.status} />
                    {a.review_notes && <div className="text-[11px] text-rose-600 mt-1">{a.review_notes}</div>}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                    {!a.converted_student_id && (
                      <button onClick={() => openEdit(a)} title="Edit application" className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700 inline-flex align-middle"><Edit2 className="w-3.5 h-3.5" /></button>
                    )}
                    {a.status === 'Applied' && (
                      <button onClick={() => updateWorkflow(a.id, { status: 'Under Review' })} className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-semibold">Review</button>
                    )}
                    {['Applied', 'Under Review'].includes(a.status) && (
                      <>
                        <button onClick={() => updateWorkflow(a.id, { status: 'Approved', certificates_verified: true, eligibility_verified: true })} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 font-semibold"><CheckCircle className="w-3 h-3" />Approve</button>
                        <button onClick={() => rejectApplication(a.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-semibold"><XCircle className="w-3 h-3" />Reject</button>
                      </>
                    )}
                    {a.status === 'Approved' && (
                      <button onClick={() => updateWorkflow(a.id, { status: 'Fee Paid', fee_paid: true })} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-800 font-semibold"><CreditCard className="w-3 h-3" />Mark Fee Paid</button>
                    )}
                    {a.status === 'Fee Paid' && !a.converted_student_id && (
                      <button onClick={() => admitStudent(a.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"><UserCheck className="w-3 h-3" />Admit & Create Student</button>
                    )}
                    {!a.converted_student_id && (
                      <button onClick={() => setDeleteTarget(a)} title="Delete application" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 inline-flex align-middle"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => { setModalOpen(false); setEditingId(null); }} title={editingId ? 'Edit Admission Application' : 'New Admission Application'}>
        <AdmissionForm form={form} setForm={setForm} onSubmit={handleSubmit} options={options} submitLabel={editingId ? 'Save Changes' : 'Submit Application'} />
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Admission Application"
        message={deleteTarget ? `Remove application ${deleteTarget.application_number} (${deleteTarget.full_name})?` : ''}
        loading={deleting}
      />
    </div>
  );
}

function AdmissionForm({ form, setForm, onSubmit, options = { departments: [], courses: [] }, submitLabel = 'Submit Application' }) {
  const depts = options.departments || [];
  const allCourses = options.courses || [];
  const deptCourses = allCourses.filter((c) => Number(c.department_id) === Number(form.department_id));
  const visibleCourses = deptCourses.length ? deptCourses : allCourses;
  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
      <div><label className="font-semibold">Full Name *</label><input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Email *</label><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Date of Birth *</label><input type="date" required value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Gender *</label><select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Female</option><option>Male</option><option>Other</option></select></div>
      <div><label className="font-semibold">Phone *</label><input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Parent Name *</label><input required value={form.parent_name} onChange={(e) => setForm({ ...form, parent_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Parent Phone *</label><input required value={form.parent_phone} onChange={(e) => setForm({ ...form, parent_phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Previous Qualification *</label><input required value={form.previous_qualification} onChange={(e) => setForm({ ...form, previous_qualification: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Previous Institution *</label><input required value={form.previous_institution} onChange={(e) => setForm({ ...form, previous_institution: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div><label className="font-semibold">Marks Percentage (%) *</label><input type="number" step="0.1" required value={form.marks_percentage} onChange={(e) => setForm({ ...form, marks_percentage: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div>
        <label className="font-semibold">Department *</label>
        <select
          value={form.department_id}
          onChange={(e) => {
            const nextDeptId = Number(e.target.value);
            const firstCourse = allCourses.find((c) => Number(c.department_id) === nextDeptId);
            setForm({ ...form, department_id: nextDeptId, course_id: firstCourse ? firstCourse.id : form.course_id });
          }}
          className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"
        >
          {depts.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
        </select>
      </div>
      <div>
        <label className="font-semibold">Course *</label>
        <select value={form.course_id} onChange={(e) => setForm({ ...form, course_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
          {visibleCourses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="sm:col-span-2"><label className="font-semibold">Address *</label><textarea required rows="2" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
      <div className="sm:col-span-2 flex justify-end pt-2"><button type="submit" className="px-5 py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">{submitLabel}</button></div>
    </form>
  );
}
