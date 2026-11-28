import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, Edit2, Trash2, Eye, Upload } from 'lucide-react';
import { apiFetch, uploadFile } from '../services/api';
import { useAuth, useDepartmentScope, useToast } from '../context/hooks';
import { isAdminOrCaoUser } from '../utils/roles';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../components/UI';

const initialForm = {
  full_name: '', dob: '2006-05-15', gender: 'Male', phone: '', email: '',
  address: '', parent_name: '', parent_phone: '', department_id: '', course_id: '',
  semester_number: 1, section_id: '', status: 'Active', photo_url: '',
};

export default function StudentsPage() {
  const { user } = useAuth();
  const { selectedDeptId, setSelectedDeptId, isGlobalScope } = useDepartmentScope();
  const toast = useToast();
  const isAdmin = isAdminOrCaoUser(user);

  const [searchParams] = useSearchParams();
  const [students, setStudents] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState('');
  const deptFilter = selectedDeptId || '';
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setSearch(q);
  }, [searchParams]);

  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [sections, setSections] = useState([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(initialForm);
  const [detailData, setDetailData] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadMeta = async () => {
    const [d, c, m] = await Promise.all([
      apiFetch('/academics/departments'),
      apiFetch('/academics/courses'),
      apiFetch('/academics/metadata'),
    ]);
    setDepartments(d.data || []);
    setCourses(c.data || []);
    setSections(m.sections || []);
  };

  const loadStudents = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page, limit: 12, search, department_id: deptFilter, status: statusFilter,
      }).toString();
      const res = await apiFetch(`/students?${qs}`);
      setStudents(res.data || []);
      setTotal(res.total || 0);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadMeta(); }, []);
  useEffect(() => { loadStudents(); }, [page, search, deptFilter, statusFilter]);

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...initialForm, department_id: departments[0]?.id || '', course_id: courses[0]?.id || '', section_id: sections[0]?.id || '' });
    setModalOpen(true);
  };

  const openEdit = (s) => {
    setEditingId(s.id);
    setForm({
      full_name: s.full_name, dob: s.dob, gender: s.gender, phone: s.phone, email: s.email,
      address: s.address, parent_name: s.parent_name, parent_phone: s.parent_phone,
      department_id: s.department_id, course_id: s.course_id, semester_number: s.semester_number,
      section_id: s.section_id || '', status: s.status, photo_url: s.photo_url || '',
    });
    setModalOpen(true);
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const up = await uploadFile('photos', file);
      setForm((p) => ({ ...p, photo_url: up.url }));
      toast.success('Photo uploaded');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = {
      ...form,
      department_id: form.department_id || departments[0]?.id || '',
      course_id: form.course_id || courses[0]?.id || '',
    };
    try {
      if (editingId) {
        await apiFetch(`/students/${editingId}`, { method: 'PUT', body: payload });
        toast.success('Student record updated');
      } else {
        await apiFetch('/students', { method: 'POST', body: payload });
        toast.success('Student added with auto-generated ID & login');
      }
      setModalOpen(false);
      loadStudents();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/students/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Student deleted');
      setDeleteTarget(null);
      loadStudents();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const openDetail = async (id) => {
    try {
      const res = await apiFetch(`/students/${id}`);
      setDetailData(res);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 12));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Student Management"
        subtitle={`Managing ${total} enrolled student records across departments`}
        actions={isAdmin && (
          <button onClick={openAdd} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F294A] hover:bg-[#1E3A8A] text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> Add Student
          </button>
        )}
      />

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => { setPage(1); setSearch(e.target.value); }}
            placeholder="Search name, register no, student ID..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-blue-600"
          />
        </div>
        <select
          value={deptFilter}
          disabled={!isGlobalScope}
          onChange={(e) => { setPage(1); setSelectedDeptId(e.target.value); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs disabled:bg-slate-100 disabled:text-slate-600"
        >
          {isGlobalScope && <option value="">All Departments</option>}
          {departments.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => { setPage(1); setStatusFilter(e.target.value); }} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <option value="">All Statuses</option>
          {['Active', 'Graduated', 'Discontinued', 'Suspended'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Register No / ID</th>
                  <th className="px-4 py-3">Department & Course</th>
                  <th className="px-4 py-3">Sem / Sec</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {s.photo_url ? (
                          <img src={s.photo_url} alt={s.full_name} className="w-8 h-8 rounded-full object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-800 flex items-center justify-center font-bold">
                            {s.full_name?.[0]}
                          </div>
                        )}
                        <div>
                          <div className="font-semibold text-slate-900">{s.full_name}</div>
                          <div className="text-[11px] text-slate-500">{s.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{s.register_number}</div>
                      <div className="text-[11px] text-slate-500">{s.student_id}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{s.department_code}</div>
                      <div className="text-[11px] text-slate-500">{s.course_name}</div>
                    </td>
                    <td className="px-4 py-3">Sem {s.semester_number} {s.section_name ? `(${s.section_name})` : ''}</td>
                    <td className="px-4 py-3">
                      <div>{s.phone}</div>
                      <div className="text-[11px] text-slate-500">Parent: {s.parent_phone}</div>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button onClick={() => openDetail(s.id)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="View profile"><Eye className="w-4 h-4" /></button>
                        {isAdmin && (
                          <>
                            <button onClick={() => openEdit(s)} className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700" title="Edit"><Edit2 className="w-4 h-4" /></button>
                            <button onClick={() => setDeleteTarget(s)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete"><Trash2 className="w-4 h-4" /></button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Page {page} of {totalPages} ({total} students)</span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40">Previous</button>
              <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40">Next</button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editingId ? 'Edit Student Record' : 'Enroll New Student'}>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="font-semibold text-slate-700">Full Name *</label>
            <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold text-slate-700">Email *</label>
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold text-slate-700">Date of Birth *</label>
            <input type="date" required value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold text-slate-700">Gender *</label>
            <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              <option>Male</option><option>Female</option><option>Other</option>
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700">Phone *</label>
            <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold text-slate-700">Parent / Guardian Name *</label>
            <input required value={form.parent_name} onChange={(e) => setForm({ ...form, parent_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold text-slate-700">Parent Phone *</label>
            <input required value={form.parent_phone} onChange={(e) => setForm({ ...form, parent_phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold text-slate-700">Department *</label>
            <select required value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700">Course *</label>
            <select required value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700">Semester / Section</label>
            <div className="flex gap-2 mt-1">
              <input type="number" min="1" max="8" value={form.semester_number} onChange={(e) => setForm({ ...form, semester_number: e.target.value })} className="w-20 px-3 py-2 rounded-xl border border-slate-300" />
              <select value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })} className="flex-1 px-3 py-2 rounded-xl border border-slate-300">
                <option value="">No Section</option>
                {sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.course_name} - Sem {sec.semester_number} ({sec.name})</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="font-semibold text-slate-700">Status</label>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {['Active', 'Graduated', 'Discontinued', 'Suspended'].map((st) => <option key={st}>{st}</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700">Student Photo</label>
            <label className="mt-1 flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 cursor-pointer hover:bg-slate-50">
              <Upload className="w-4 h-4 text-blue-700" />
              <span>{form.photo_url ? 'Photo Uploaded' : 'Upload Photo'}</span>
              <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
            </label>
          </div>
          <div className="sm:col-span-2">
            <label className="font-semibold text-slate-700">Address *</label>
            <textarea required rows="2" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingId ? 'Save Changes' : 'Create Student'}</button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal */}
      <Modal open={!!detailData} onClose={() => setDetailData(null)} title="Student Profile & Academic History">
        {detailData && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div><span className="text-slate-500">Full Name:</span> <strong className="text-slate-900">{detailData.student.full_name}</strong></div>
              <div><span className="text-slate-500">Register No:</span> <strong>{detailData.student.register_number}</strong></div>
              <div><span className="text-slate-500">Student ID:</span> <strong>{detailData.student.student_id}</strong></div>
              <div><span className="text-slate-500">Department:</span> <strong>{detailData.student.department_name}</strong></div>
              <div><span className="text-slate-500">Course:</span> <strong>{detailData.student.course_name}</strong></div>
              <div><span className="text-slate-500">Parent:</span> <strong>{detailData.student.parent_name} ({detailData.student.parent_phone})</strong></div>
              <div className="col-span-2"><span className="text-slate-500">Address:</span> <strong>{detailData.student.address}</strong></div>
            </div>
            <div>
              <h4 className="font-bold text-slate-800 mb-2">Academic History</h4>
              {detailData.academic_history?.length ? (
                <table className="w-full text-left border border-slate-200 rounded-xl overflow-hidden">
                  <thead className="bg-slate-50"><tr><th className="p-2">Year</th><th className="p-2">Sem</th><th className="p-2">GPA</th><th className="p-2">CGPA</th><th className="p-2">Remarks</th></tr></thead>
                  <tbody>
                    {detailData.academic_history.map((h) => (
                      <tr key={h.id} className="border-t border-slate-100">
                        <td className="p-2">{h.academic_year}</td><td className="p-2">{h.semester_number}</td>
                        <td className="p-2">{h.gpa}</td><td className="p-2">{h.cgpa}</td><td className="p-2">{h.remarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="text-slate-500">No prior semester history recorded.</p>}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Student Record"
        message={deleteTarget ? `Permanently delete ${deleteTarget.full_name} (${deleteTarget.register_number})? This action cannot be undone.` : ''}
        loading={deleting}
      />
    </div>
  );
}
