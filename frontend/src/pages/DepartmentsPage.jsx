import React, { useEffect, useState } from 'react';
import { Plus, Building2, Edit2, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { isAdminOrCaoUser } from '../utils/roles';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader } from '../components/UI';

export default function DepartmentsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = isAdminOrCaoUser(user);
  const [departments, setDepartments] = useState([]);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', description: '', hod_staff_id: '', building: '', email: '', phone: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [dRes, sRes] = await Promise.all([apiFetch('/academics/departments'), apiFetch('/staff?category=Faculty')]);
      setDepartments(dRes.data || []);
      setStaff(sRes.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/academics/departments/${editing}`, { method: 'PUT', body: form });
        toast.success('Department updated');
      } else {
        await apiFetch('/academics/departments', { method: 'POST', body: form });
        toast.success('Department created');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/academics/departments/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Department deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Departments & Heads of Department"
        subtitle="Academic hierarchy: College → Department → Course → Academic Year → Semester → Section → Subject"
        actions={isAdmin && (
          <button onClick={() => { setEditing(null); setForm({ code: '', name: '', description: '', hod_staff_id: '', building: '', email: '', phone: '' }); setModalOpen(true); }} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> Add Department
          </button>
        )}
      />

      {loading ? <LoadingSpinner /> : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {departments.map((d) => (
            <div key={d.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center"><Building2 className="w-5 h-5" /></div>
                    <div>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">{d.code}</span>
                      <h3 className="text-base font-bold text-slate-900 mt-1">{d.name}</h3>
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex gap-1">
                      <button onClick={() => { setEditing(d.id); setForm(d); setModalOpen(true); }} className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700"><Edit2 className="w-4 h-4" /></button>
                      <button onClick={() => setDeleteTarget(d)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-3">{d.description}</p>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs text-slate-600">
                <div>HOD: <strong className="text-slate-900">{d.hod_name || 'Unassigned'}</strong></div>
                <div>Building: <strong className="text-slate-900">{d.building || '-'}</strong></div>
                <div>Courses: <strong>{d.course_count}</strong> • Faculty: <strong>{d.staff_count}</strong></div>
                <div>Active Students: <strong>{d.student_count}</strong></div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Department' : 'Create Department'}>
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div><label className="font-semibold">Code *</label><input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Name *</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Head of Department</label><select value={form.hod_staff_id || ''} onChange={(e) => setForm({ ...form, hod_staff_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Faculty</option>{staff.map((f) => <option key={f.id} value={f.id}>{f.full_name}</option>)}</select></div>
          <div><label className="font-semibold">Building</label><input value={form.building || ''} onChange={(e) => setForm({ ...form, building: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Email</label><input value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Phone</label><input value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="sm:col-span-2"><label className="font-semibold">Description</label><textarea rows="2" value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2"><button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Department</button></div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Department"
        message={deleteTarget ? `Delete department ${deleteTarget.code} — ${deleteTarget.name}? This will fail if active students or courses are linked.` : ''}
        loading={deleting}
      />
    </div>
  );
}
