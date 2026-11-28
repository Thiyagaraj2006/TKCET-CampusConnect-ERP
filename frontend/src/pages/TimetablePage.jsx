import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Printer, Edit2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { LoadingSpinner, Modal, PageHeader } from '../components/UI';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function TimetablePage() {
  const { user } = useAuth();
  const toast = useToast();
  const canManage = user?.role === 'Admin' || user?.is_hod;

  const [slots, setSlots] = useState([]);
  const [meta, setMeta] = useState({ sections: [], classrooms: [] });
  const [subjects, setSubjects] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [sectionFilter, setSectionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    department_id: 1, course_id: 1, semester_number: 3, section_id: 1,
    day_of_week: 'Monday', period_number: 1, start_time: '09:00', end_time: '09:55',
    is_break: false, subject_id: '', staff_id: '', classroom_id: '',
  });

  const loadMeta = async () => {
    const [m, s, f] = await Promise.all([
      apiFetch('/academics/metadata'),
      apiFetch('/academics/subjects'),
      apiFetch('/staff?category=Faculty'),
    ]);
    setMeta(m);
    setSubjects(s.data || []);
    setFaculty(f.data || []);
    if ((m.sections || []).length > 0) {
      const first = m.sections[0];
      setSectionFilter(String(first.id));
      setForm((p) => ({ ...p, section_id: first.id, course_id: first.course_id, department_id: first.department_id, semester_number: first.semester_number }));
    }
  };

  const loadSlots = async () => {
    setLoading(true);
    try {
      const qs = canManage && sectionFilter ? `?section_id=${sectionFilter}` : '';
      const res = await apiFetch(`/timetable${qs}`);
      setSlots(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadMeta(); }, []);
  useEffect(() => { loadSlots(); }, [sectionFilter]);

  const openAdd = () => {
    setEditingId(null);
    const sec = meta.sections.find((x) => String(x.id) === String(sectionFilter)) || meta.sections[0];
    setForm({
      department_id: sec?.department_id || user?.department_id || 1,
      course_id: sec?.course_id || 1,
      semester_number: sec?.semester_number || 3,
      section_id: sec?.id || 1,
      day_of_week: 'Monday', period_number: 1, start_time: '09:00', end_time: '09:55',
      is_break: false, subject_id: subjects[0]?.id || '', staff_id: faculty[0]?.id || '', classroom_id: meta.classrooms[0]?.id || '',
    });
    setModalOpen(true);
  };

  const openEdit = (slot) => {
    setEditingId(slot.id);
    setForm({
      department_id: slot.department_id,
      course_id: slot.course_id,
      semester_number: slot.semester_number,
      section_id: slot.section_id,
      day_of_week: slot.day_of_week,
      period_number: slot.period_number,
      start_time: slot.start_time,
      end_time: slot.end_time,
      is_break: Boolean(slot.is_break),
      subject_id: slot.subject_id || '',
      staff_id: slot.staff_id || '',
      classroom_id: slot.classroom_id || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/timetable/${editingId}`, { method: 'PUT', body: form });
        toast.success('Timetable slot updated');
      } else {
        await apiFetch('/timetable', { method: 'POST', body: form });
        toast.success('Timetable slot scheduled');
      }
      setModalOpen(false);
      loadSlots();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDelete = async (id) => {
    await apiFetch(`/timetable/${id}`, { method: 'DELETE' });
    toast.success('Slot removed');
    loadSlots();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Timetable Management"
        subtitle={user?.is_hod ? `Conflict-checked scheduling for ${user.department_code} Department` : 'Conflict-checked class, laboratory, and faculty scheduling'}
        actions={
          <div className="flex gap-2 no-print">
            <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
              <Printer className="w-4 h-4" /> Print
            </button>
            {canManage && (
              <button onClick={openAdd} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                <Plus className="w-4 h-4" /> Add Slot
              </button>
            )}
          </div>
        }
      />

      {canManage && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3 no-print">
          <span className="text-xs font-semibold text-slate-600">Section:</span>
          <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
            <option value="">All Accessible Sections</option>
            {meta.sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.course_name} - Sem {sec.semester_number} (Sec {sec.name})</option>)}
          </select>
        </div>
      )}

      {loading ? <LoadingSpinner /> : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {DAYS.map((day) => {
            const daySlots = slots.filter((s) => s.day_of_week === day);
            return (
              <div key={day} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                <h3 className="font-bold text-sm text-[#0F294A] pb-2 border-b border-slate-100">{day}</h3>
                <div className="mt-3 space-y-2">
                  {daySlots.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 text-center">No classes scheduled</p>
                  ) : daySlots.map((slot) => (
                    <div key={slot.id} className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${slot.is_break ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
                      <div>
                        <div className="font-bold text-slate-900">
                          P{slot.period_number} ({slot.start_time} - {slot.end_time})
                        </div>
                        {slot.is_break ? (
                          <div className="text-amber-800 font-semibold mt-0.5">Break / Recess</div>
                        ) : (
                          <>
                            <div className="font-semibold text-blue-800 mt-0.5">{slot.subject_code} • {slot.subject_name}</div>
                            <div className="text-slate-600 mt-0.5">{slot.faculty_name} • Room {slot.room_number}</div>
                          </>
                        )}
                      </div>
                      {canManage && (
                        <div className="flex gap-1 no-print">
                          <button onClick={() => openEdit(slot)} className="p-1 text-blue-700 hover:bg-blue-50 rounded" title="Edit slot"><Edit2 className="w-3.5 h-3.5" /></button>
                          <button onClick={() => handleDelete(slot.id)} className="p-1 text-rose-600 hover:bg-rose-50 rounded" title="Delete slot"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editingId ? 'Update Timetable Slot (Conflict Checked)' : 'Schedule Timetable Slot (Conflict Checked)'}>
        <form onSubmit={handleSave} className="grid grid-cols-2 gap-3 text-xs">
          <div><label className="font-semibold">Section</label><select value={form.section_id} onChange={(e) => {
            const sec = meta.sections.find((x) => x.id === Number(e.target.value));
            setForm({ ...form, section_id: Number(e.target.value), course_id: sec?.course_id || 1, department_id: sec?.department_id || 1, semester_number: sec?.semester_number || 1 });
          }} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{meta.sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.course_name} Sem {sec.semester_number} ({sec.name})</option>)}</select></div>
          <div><label className="font-semibold">Day</label><select value={form.day_of_week} onChange={(e) => setForm({ ...form, day_of_week: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{DAYS.map((d) => <option key={d}>{d}</option>)}</select></div>
          <div><label className="font-semibold">Period #</label><input type="number" min="1" max="8" value={form.period_number} onChange={(e) => setForm({ ...form, period_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="flex items-end pb-2"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={form.is_break} onChange={(e) => setForm({ ...form, is_break: e.target.checked })} /> Break Slot</label></div>
          <div><label className="font-semibold">Start Time</label><input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">End Time</label><input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          {!form.is_break && (
            <>
              <div><label className="font-semibold">Subject</label><select required value={form.subject_id} onChange={(e) => setForm({ ...form, subject_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Subject</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}</select></div>
              <div><label className="font-semibold">Faculty</label><select required value={form.staff_id} onChange={(e) => setForm({ ...form, staff_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Faculty</option>{faculty.map((f) => <option key={f.id} value={f.id}>{f.full_name}</option>)}</select></div>
              <div className="col-span-2"><label className="font-semibold">Classroom / Lab</label><select required value={form.classroom_id} onChange={(e) => setForm({ ...form, classroom_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Room</option>{meta.classrooms.map((r) => <option key={r.id} value={r.id}>{r.room_number} ({r.building} - {r.room_type})</option>)}</select></div>
            </>
          )}
          <div className="col-span-2 flex justify-end pt-2"><button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingId ? 'Update Slot' : 'Check Conflicts & Schedule'}</button></div>
        </form>
      </Modal>
    </div>
  );
}
