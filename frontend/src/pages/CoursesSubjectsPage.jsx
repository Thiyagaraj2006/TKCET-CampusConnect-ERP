import React, { useEffect, useState } from 'react';
import { Edit2, Plus, Trash2, UserCheck } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useDepartmentScope, useToast } from '../context/hooks';
import { isPrincipalUser } from '../utils/roles';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader } from '../components/UI';

const BASE_FACULTY_RANKS = ['Professor', 'Associate Professor', 'Assistant Professor', 'Lecturer'];

export default function CoursesSubjectsPage() {
  const { user } = useAuth();
  const { selectedDeptId } = useDepartmentScope();
  const toast = useToast();
  const isAdmin = user?.role === 'Admin';
  const isPrincipal = isPrincipalUser(user);
  const canCreateCourse = isAdmin || isPrincipal;
  const canManageDept = isAdmin || user?.is_hod;

  const [tab, setTab] = useState('courses');
  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [meta, setMeta] = useState({ sections: [], allocations: [], classrooms: [] });
  const [faculty, setFaculty] = useState([]);
  const [loading, setLoading] = useState(true);

  const [courseModal, setCourseModal] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState(null);
  const [courseForm, setCourseForm] = useState({ department_id: '', code: '', name: '', degree_type: 'UG', duration_years: 4, total_semesters: 8, intake_capacity: 60 });
  const [subModal, setSubModal] = useState(false);
  const [editingSubId, setEditingSubId] = useState(null);
  const [subForm, setSubForm] = useState({ department_id: '', course_id: '', semester_number: 1, code: '', name: '', credits: 4, subject_type: 'Theory', max_internal: 40, max_external: 60 });
  const [allocModal, setAllocModal] = useState(false);
  const [allocForm, setAllocForm] = useState({ subject_id: '', staff_id: '', section_id: '' });
  const [desigModal, setDesigModal] = useState(false);
  const [desigForm, setDesigForm] = useState({ staff_id: '', designation: '', department_id: '' });
  const [secModal, setSecModal] = useState(false);
  const [editingSecId, setEditingSecId] = useState(null);
  const [secForm, setSecForm] = useState({ course_id: '', semester_number: 3, name: 'B', room_number: 'LH-101', capacity: 60 });
  const [roomModal, setRoomModal] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState(null);
  const [roomForm, setRoomForm] = useState({ room_number: '', building: 'Block A', room_type: 'Lecture Hall', capacity: 60 });
  const [deleteCourseTarget, setDeleteCourseTarget] = useState(null);
  const [deletingCourse, setDeletingCourse] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const qs = selectedDeptId ? `?department_id=${selectedDeptId}` : '';
      const [d, c, s, m, f] = await Promise.all([
        apiFetch('/academics/departments'),
        apiFetch(`/academics/courses${qs}`),
        apiFetch(`/academics/subjects${qs}`),
        apiFetch(`/academics/metadata${qs}`),
        apiFetch(isPrincipal ? '/staff' : '/staff?category=Faculty'),
      ]);
      setDepartments(d.data || []);
      setCourses(c.data || []);
      setSubjects(s.data || []);
      setMeta(m);
      setFaculty(f.data || []);
      if ((c.data || []).length) {
        setSecForm((p) => ({ ...p, course_id: c.data[0].id }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [selectedDeptId]);

  const saveCourse = async (e) => {
    e.preventDefault();
    try {
      const payload = isPrincipal ? { ...courseForm, department_id: undefined } : courseForm;
      if (editingCourseId) {
        await apiFetch(`/academics/courses/${editingCourseId}`, { method: 'PUT', body: payload });
        toast.success('Course updated');
      } else {
        await apiFetch('/academics/courses', { method: 'POST', body: payload });
        toast.success('Course created');
      }
      setEditingCourseId(null);
      setCourseModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDeleteCourse = async () => {
    if (!deleteCourseTarget) return;
    setDeletingCourse(true);
    try {
      await apiFetch(`/academics/courses/${deleteCourseTarget.id}`, { method: 'DELETE' });
      toast.success('Course deleted');
      setDeleteCourseTarget(null);
      load();
    } catch (err) { toast.error(err.message); } finally {
      setDeletingCourse(false);
    }
  };

  const allocateDesignation = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/staff/${desigForm.staff_id}/designation`, {
        method: 'PATCH',
        body: { designation: desigForm.designation, department_id: desigForm.department_id },
      });
      toast.success('Staff designation allocated');
      setDesigModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveSubject = async (e) => {
    e.preventDefault();
    try {
      if (editingSubId) {
        await apiFetch(`/academics/subjects/${editingSubId}`, { method: 'PUT', body: subForm });
        toast.success('Subject updated');
      } else {
        await apiFetch('/academics/subjects', { method: 'POST', body: subForm });
        toast.success('Subject created');
      }
      setEditingSubId(null);
      setSubModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const allocate = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/academics/allocations', { method: 'POST', body: allocForm });
      toast.success('Subject allocated to faculty');
      setAllocModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveSection = async (e) => {
    e.preventDefault();
    try {
      if (editingSecId) {
        await apiFetch(`/academics/sections/${editingSecId}`, { method: 'PUT', body: secForm });
        toast.success('Section updated');
      } else {
        await apiFetch('/academics/sections', { method: 'POST', body: secForm });
        toast.success('Section added');
      }
      setEditingSecId(null);
      setSecModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveClassroom = async (e) => {
    e.preventDefault();
    try {
      if (editingRoomId) {
        await apiFetch(`/academics/classrooms/${editingRoomId}`, { method: 'PUT', body: roomForm });
        toast.success('Classroom updated');
      } else {
        await apiFetch('/academics/classrooms', { method: 'POST', body: roomForm });
        toast.success('Classroom added');
      }
      setEditingRoomId(null);
      setRoomModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Courses, Subjects & Curriculum"
        subtitle="Manage degree programs, semester subjects, sections, classrooms, and faculty allocations"
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreateCourse && (
              <button onClick={() => { setEditingCourseId(null); setCourseForm({ department_id: departments[0]?.id || 1, code: '', name: '', degree_type: 'UG', duration_years: 4, total_semesters: 8, intake_capacity: 60 }); setCourseModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"><Plus className="w-4 h-4" />Course</button>
            )}
            {isAdmin && (
              <button onClick={() => { setEditingSubId(null); setSubForm({ department_id: departments[0]?.id || 1, course_id: courses[0]?.id || 1, semester_number: 1, code: '', name: '', credits: 4, subject_type: 'Theory', max_internal: 40, max_external: 60 }); setSubModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold"><Plus className="w-4 h-4" />Subject</button>
            )}
            {isPrincipal ? (
              <button
                onClick={() => {
                  const first = faculty[0];
                  setDesigForm({ staff_id: first?.id || '', designation: first?.designation || 'Professor', department_id: first?.department_id || '' });
                  setDesigModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
              >
                <UserCheck className="w-3.5 h-3.5 text-blue-700" /> Allocate Staff Designation
              </button>
            ) : canManageDept ? (
              <button onClick={() => setAllocModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">Allocate Faculty</button>
            ) : null}
            {(canManageDept || isPrincipal) && (
              <>
                <button onClick={() => { setEditingSecId(null); setSecForm({ course_id: courses[0]?.id || '', semester_number: 3, name: 'B', room_number: 'LH-101', capacity: 60 }); setSecModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"><Plus className="w-3.5 h-3.5" />Section</button>
                <button onClick={() => { setEditingRoomId(null); setRoomForm({ room_number: '', building: 'Block A', room_type: 'Lecture Hall', capacity: 60 }); setRoomModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"><Plus className="w-3.5 h-3.5" />Classroom</button>
              </>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        {[['courses', 'Courses'], ['subjects', 'Subjects'], ['allocations', 'Faculty Allocations'], ['rooms', 'Sections & Classrooms']].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === k ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>{l}</button>
        ))}
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          {tab === 'courses' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Code</th><th className="p-3">Course Name</th><th className="p-3">Department</th><th className="p-3">Degree</th><th className="p-3">Duration</th><th className="p-3">Intake / Active</th>{canCreateCourse && <th className="p-3 text-right">Actions</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {courses.map((c) => (
                  <tr key={c.id}>
                    <td className="p-3 font-bold text-[#0F294A]">{c.code}</td>
                    <td className="p-3 font-semibold">{c.name}</td>
                    <td className="p-3">{c.department_name}</td>
                    <td className="p-3">{c.degree_type}</td>
                    <td className="p-3">{c.duration_years} Yrs ({c.total_semesters} Sems)</td>
                    <td className="p-3">{c.student_count} / {c.intake_capacity}</td>
                    {canCreateCourse && (
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setEditingCourseId(c.id);
                            setCourseForm({
                              department_id: c.department_id || 1, code: c.code || '', name: c.name || '',
                              degree_type: c.degree_type || 'UG', duration_years: c.duration_years || 4,
                              total_semesters: c.total_semesters || 8, intake_capacity: c.intake_capacity || 60,
                            });
                            setCourseModal(true);
                          }}
                          className="p-1 text-blue-700 hover:bg-blue-50 rounded"
                        ><Edit2 className="w-4 h-4" /></button>
                        {isAdmin && (
                          <button onClick={() => setDeleteCourseTarget(c)} className="p-1 text-rose-600 hover:bg-rose-50 rounded"><Trash2 className="w-4 h-4" /></button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'subjects' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Code</th><th className="p-3">Subject</th><th className="p-3">Course</th><th className="p-3">Sem</th><th className="p-3">Type</th><th className="p-3">Credits</th><th className="p-3">Max Marks</th>{isAdmin && <th className="p-3 text-right">Action</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {subjects.map((s) => (
                  <tr key={s.id}>
                    <td className="p-3 font-bold text-[#0F294A]">{s.code}</td>
                    <td className="p-3 font-semibold">{s.name}</td>
                    <td className="p-3">{s.course_name}</td>
                    <td className="p-3">Sem {s.semester_number}</td>
                    <td className="p-3">{s.subject_type}</td>
                    <td className="p-3">{s.credits}</td>
                    <td className="p-3">{s.max_internal} Int + {s.max_external} Ext</td>
                    {isAdmin && (
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setEditingSubId(s.id);
                            setSubForm({
                              department_id: s.department_id || 1, course_id: s.course_id || 1,
                              semester_number: s.semester_number || 1, code: s.code || '', name: s.name || '',
                              credits: s.credits || 4, subject_type: s.subject_type || 'Theory',
                              max_internal: s.max_internal ?? 40, max_external: s.max_external ?? 60,
                            });
                            setSubModal(true);
                          }}
                          className="p-1 text-blue-700 hover:bg-blue-50 rounded"
                        ><Edit2 className="w-4 h-4" /></button>
                        <button onClick={async () => { await apiFetch(`/academics/subjects/${s.id}`, { method: 'DELETE' }); toast.success('Subject deleted'); load(); }} className="p-1 text-rose-600"><Trash2 className="w-4 h-4" /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'allocations' && (
            isPrincipal ? (
              <div>
                <div className="p-3.5 border-b border-slate-100 text-xs text-slate-600 bg-slate-50">
                  <strong>Principal Faculty & Staff Designation Allocation:</strong> Assign or update academic and administrative designations across departments.
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr><th className="p-3">Employee ID</th><th className="p-3">Staff / Faculty Name</th><th className="p-3">Category</th><th className="p-3">Department</th><th className="p-3">Current Designation</th><th className="p-3 text-right">Action</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {faculty.map((st) => (
                      <tr key={st.id}>
                        <td className="p-3 font-bold text-[#0F294A]">{st.employee_id}</td>
                        <td className="p-3 font-semibold">{st.full_name}</td>
                        <td className="p-3">{st.staff_category}</td>
                        <td className="p-3">{st.department_code || 'Central Admin'}</td>
                        <td className="p-3 font-semibold text-blue-800">{st.designation}</td>
                        <td className="p-3 text-right">
                          <button
                            onClick={() => {
                              setDesigForm({ staff_id: st.id, designation: st.designation, department_id: st.department_id || '' });
                              setDesigModal(true);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white font-semibold text-[11px]"
                          >
                            Allocate Designation
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Subject</th><th className="p-3">Faculty</th><th className="p-3">Course / Section</th>{canManageDept && <th className="p-3 text-right">Action</th>}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {meta.allocations.map((a) => (
                    <tr key={a.id}>
                      <td className="p-3 font-semibold">{a.subject_code} - {a.subject_name}</td>
                      <td className="p-3">{a.faculty_name}</td>
                      <td className="p-3">{a.course_name} • Sem {a.semester_number} (Sec {a.section_name})</td>
                      {canManageDept && (
                        <td className="p-3 text-right">
                          <button onClick={async () => { try { await apiFetch(`/academics/allocations/${a.id}`, { method: 'DELETE' }); toast.success('Allocation removed'); load(); } catch (err) { toast.error(err.message); } }} className="p-1 text-rose-600"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {tab === 'rooms' && (
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div>
                <h4 className="font-bold text-slate-800 mb-2">Sections</h4>
                <div className="space-y-2">
                  {meta.sections.map((sec) => (
                    <div key={sec.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                      <span><strong>{sec.course_name}</strong> — Sem {sec.semester_number} Sec {sec.name} (Room: {sec.room_number || '-'})</span>
                      {canManageDept && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingSecId(sec.id);
                              setSecForm({
                                course_id: sec.course_id || '', semester_number: sec.semester_number || 3,
                                name: sec.name || 'A', room_number: sec.room_number || 'LH-101', capacity: sec.capacity || 60,
                              });
                              setSecModal(true);
                            }}
                            className="p-1 text-blue-700"
                          ><Edit2 className="w-3.5 h-3.5" /></button>
                          <button onClick={async () => { try { await apiFetch(`/academics/sections/${sec.id}`, { method: 'DELETE' }); toast.success('Section deleted'); load(); } catch (err) { toast.error(err.message); } }} className="p-1 text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="font-bold text-slate-800 mb-2">Classrooms & Labs</h4>
                <div className="space-y-2">
                  {meta.classrooms.map((rm) => (
                    <div key={rm.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                      <span><strong>{rm.room_number}</strong> ({rm.building}) — {rm.room_type} • Cap {rm.capacity}</span>
                      {canManageDept && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingRoomId(rm.id);
                              setRoomForm({
                                room_number: rm.room_number || '', building: rm.building || 'Block A',
                                room_type: rm.room_type || 'Lecture Hall', capacity: rm.capacity || 60,
                              });
                              setRoomModal(true);
                            }}
                            className="p-1 text-blue-700"
                          ><Edit2 className="w-3.5 h-3.5" /></button>
                          <button onClick={async () => { try { await apiFetch(`/academics/classrooms/${rm.id}`, { method: 'DELETE' }); toast.success('Classroom deleted'); load(); } catch (err) { toast.error(err.message); } }} className="p-1 text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal open={courseModal} onClose={() => { setCourseModal(false); setEditingCourseId(null); }} title={editingCourseId ? 'Edit Course' : 'Create Course'}>
        <form onSubmit={saveCourse} className="grid grid-cols-2 gap-3 text-xs">
          {!isPrincipal && (
            <div><label className="font-semibold">Department</label><select value={courseForm.department_id} onChange={(e) => setCourseForm({ ...courseForm, department_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          )}
          <div className={isPrincipal ? 'col-span-2' : ''}><label className="font-semibold">Code *</label><input required value={courseForm.code} onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="col-span-2"><label className="font-semibold">Course Name *</label><input required value={courseForm.name} onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Degree Type</label><select value={courseForm.degree_type} onChange={(e) => setCourseForm({ ...courseForm, degree_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>UG</option><option>PG</option><option>Diploma</option></select></div>
          <div><label className="font-semibold">Total Semesters</label><input type="number" value={courseForm.total_semesters} onChange={(e) => setCourseForm({ ...courseForm, total_semesters: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="col-span-2 flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Course</button></div>
        </form>
      </Modal>

      <Modal open={desigModal} onClose={() => setDesigModal(false)} title="Allocate Staff Designation (Principal)" maxWidth="max-w-md">
        <form onSubmit={allocateDesignation} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold">Staff / Faculty Member</label>
            <select
              required
              value={desigForm.staff_id}
              onChange={(e) => {
                const picked = faculty.find((x) => String(x.id) === String(e.target.value));
                setDesigForm({
                  staff_id: e.target.value,
                  designation: picked?.designation || '',
                  department_id: picked?.department_id || '',
                });
              }}
              className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"
            >
              <option value="">Select Employee</option>
              {faculty.map((f) => <option key={f.id} value={f.id}>{f.employee_id} - {f.full_name} ({f.designation})</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold">Designation *</label>
            <input
              list="tkcet-designation-list"
              required
              value={desigForm.designation}
              onChange={(e) => setDesigForm({ ...desigForm, designation: e.target.value })}
              placeholder="e.g. Associate Professor, HOD, Dean"
              className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <datalist id="tkcet-designation-list">
              {Array.from(new Set([
                ...BASE_FACULTY_RANKS,
                ...departments.map((d) => `HOD – ${d.name}`),
                ...faculty.map((f) => f.designation).filter(Boolean),
              ])).map((opt) => <option key={opt} value={opt} />)}
            </datalist>
          </div>
          <div>
            <label className="font-semibold">Department</label>
            <select value={desigForm.department_id} onChange={(e) => setDesigForm({ ...desigForm, department_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              <option value="">Central Administration</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
            </select>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Allocate Designation</button>
        </form>
      </Modal>

      <Modal open={subModal} onClose={() => { setSubModal(false); setEditingSubId(null); }} title={editingSubId ? 'Edit Subject' : 'Create Subject'}>
        <form onSubmit={saveSubject} className="grid grid-cols-2 gap-3 text-xs">
          <div><label className="font-semibold">Department</label><select value={subForm.department_id} onChange={(e) => setSubForm({ ...subForm, department_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div><label className="font-semibold">Course</label><select value={subForm.course_id} onChange={(e) => setSubForm({ ...subForm, course_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label className="font-semibold">Subject Code *</label><input required value={subForm.code} onChange={(e) => setSubForm({ ...subForm, code: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Subject Name *</label><input required value={subForm.name} onChange={(e) => setSubForm({ ...subForm, name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Semester</label><input type="number" min="1" max="8" value={subForm.semester_number} onChange={(e) => setSubForm({ ...subForm, semester_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Credits</label><input type="number" min="1" max="6" value={subForm.credits} onChange={(e) => setSubForm({ ...subForm, credits: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="col-span-2 flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Subject</button></div>
        </form>
      </Modal>

      <Modal open={allocModal} onClose={() => setAllocModal(false)} title="Allocate Subject to Faculty" maxWidth="max-w-md">
        <form onSubmit={allocate} className="space-y-3 text-xs">
          <div><label className="font-semibold">Subject</label><select required value={allocForm.subject_id} onChange={(e) => setAllocForm({ ...allocForm, subject_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Subject</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}</select></div>
          <div><label className="font-semibold">Faculty</label><select required value={allocForm.staff_id} onChange={(e) => setAllocForm({ ...allocForm, staff_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Faculty</option>{faculty.map((f) => <option key={f.id} value={f.id}>{f.full_name}</option>)}</select></div>
          <div><label className="font-semibold">Section</label><select required value={allocForm.section_id} onChange={(e) => setAllocForm({ ...allocForm, section_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Section</option>{meta.sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.course_name} - Sem {sec.semester_number} ({sec.name})</option>)}</select></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Assign Subject</button>
        </form>
      </Modal>

      <Modal open={secModal} onClose={() => { setSecModal(false); setEditingSecId(null); }} title={editingSecId ? 'Edit Class Section' : 'Create Class Section'} maxWidth="max-w-md">
        <form onSubmit={saveSection} className="space-y-3 text-xs">
          <div><label className="font-semibold">Course *</label><select required value={secForm.course_id} onChange={(e) => setSecForm({ ...secForm, course_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Semester</label><input type="number" min="1" max="8" value={secForm.semester_number} onChange={(e) => setSecForm({ ...secForm, semester_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Section Name *</label><input required value={secForm.name} onChange={(e) => setSecForm({ ...secForm, name: e.target.value })} placeholder="B" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Room</label><input value={secForm.room_number} onChange={(e) => setSecForm({ ...secForm, room_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Capacity</label><input type="number" value={secForm.capacity} onChange={(e) => setSecForm({ ...secForm, capacity: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Create Section</button>
        </form>
      </Modal>

      <Modal open={roomModal} onClose={() => { setRoomModal(false); setEditingRoomId(null); }} title={editingRoomId ? 'Edit Classroom / Laboratory' : 'Add Classroom / Laboratory'} maxWidth="max-w-md">
        <form onSubmit={saveClassroom} className="space-y-3 text-xs">
          <div><label className="font-semibold">Room Number *</label><input required value={roomForm.room_number} onChange={(e) => setRoomForm({ ...roomForm, room_number: e.target.value })} placeholder="LH-105" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Building *</label><input required value={roomForm.building} onChange={(e) => setRoomForm({ ...roomForm, building: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Room Type</label><select value={roomForm.room_type} onChange={(e) => setRoomForm({ ...roomForm, room_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Lecture Hall</option><option>Laboratory</option><option>Seminar Hall</option></select></div>
            <div><label className="font-semibold">Capacity</label><input type="number" value={roomForm.capacity} onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Classroom</button>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteCourseTarget}
        onClose={() => setDeleteCourseTarget(null)}
        onConfirm={confirmDeleteCourse}
        title="Delete Course"
        message={deleteCourseTarget ? `Remove course ${deleteCourseTarget.code} — ${deleteCourseTarget.name}?` : ''}
        loading={deletingCourse}
      />
    </div>
  );
}
