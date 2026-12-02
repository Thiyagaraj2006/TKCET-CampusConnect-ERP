import React, { useEffect, useState } from 'react';
import { Plus, Upload, CheckCircle2, Eye, Edit2, Trash2 } from 'lucide-react';
import { apiFetch, downloadWithAuth, uploadFile } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { localDateTimeOffset } from '../utils/dates';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../components/UI';

export default function AssignmentsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user?.role === 'Student';
  const canCreate = user?.role === 'Admin' || user?.role === 'Faculty';

  const [assignments, setAssignments] = useState([]);
  const [assignedAllocations, setAssignedAllocations] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ title: '', subject_id: '', section_id: '', description: '', deadline: localDateTimeOffset(7), max_marks: 20, attachment_url: '' });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [submitModal, setSubmitModal] = useState(null);
  const [subForm, setSubForm] = useState({ submission_text: '', file_url: '' });
  const [evalModal, setEvalModal] = useState(null);
  const [submissions, setSubmissions] = useState([]);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/assignments');
      setAssignments(res.data || []);
      const allocs = res.assigned_allocations || [];
      setAssignedAllocations(allocs);
      if (canCreate) {
        if (user?.role === 'Admin') {
          const [s, m] = await Promise.all([apiFetch('/academics/subjects'), apiFetch('/academics/metadata')]);
          setSubjects(s.data || []);
          setSections(m.sections || []);
          setForm((p) => ({ ...p, subject_id: s.data?.[0]?.id || '', section_id: m.sections?.[0]?.id || '' }));
        } else if (allocs.length > 0) {
          setForm((p) => ({ ...p, subject_id: allocs[0].subject_id, section_id: allocs[0].section_id }));
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/assignments/${editingId}`, {
          method: 'PUT',
          body: { title: form.title, description: form.description, deadline: form.deadline, max_marks: form.max_marks, attachment_url: form.attachment_url },
        });
        toast.success('Assignment updated');
      } else {
        await apiFetch('/assignments', { method: 'POST', body: form });
        toast.success('Assignment published to section');
      }
      setEditingId(null);
      setCreateOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/assignments/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Assignment deleted');
      setDeleteTarget(null);
      load();
    } catch (err) { toast.error(err.message); } finally {
      setDeleting(false);
    }
  };

  const handleUpload = async (e, target) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File size must be 10 MB or less');
      return;
    }
    try {
      const up = await uploadFile('assignments', file);
      if (target === 'assignment') setForm((p) => ({ ...p, attachment_url: up.url }));
      else setSubForm((p) => ({ ...p, file_url: up.url }));
      toast.success('File attached');
    } catch (err) {
      toast.error(err.message || 'File upload failed');
    }
  };

  const handleSubmitWork = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch(`/assignments/${submitModal.id}/submit`, { method: 'POST', body: subForm });
      toast.success(res.message);
      setSubmitModal(null);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openSubmissions = async (assignment) => {
    const res = await apiFetch(`/assignments/${assignment.id}/submissions`);
    setSubmissions(res.data || []);
    setEvalModal(assignment);
  };

  const evaluateSub = async (submissionId, marks_obtained, feedback, status) => {
    await apiFetch(`/assignments/submissions/${submissionId}/evaluate`, {
      method: 'PATCH',
      body: { marks_obtained, feedback, status },
    });
    toast.success('Evaluation saved');
    openSubmissions(evalModal);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Assignments & Academic Activities"
        subtitle="Create coursework, collect student file submissions, and publish marks & feedback"
        actions={canCreate && (
          <button onClick={() => { setEditingId(null); setForm((p) => ({ ...p, title: '', description: '', attachment_url: '' })); setCreateOpen(true); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
            <Plus className="w-4 h-4" /> Create Assignment
          </button>
        )}
      />

      {loading ? <LoadingSpinner /> : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {assignments.map((a) => (
            <div key={a.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold text-blue-700">{a.subject_code} • {a.subject_name}</span>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{a.title}</h3>
                  </div>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">{a.max_marks} Marks</span>
                </div>
                <p className="text-xs text-slate-600 mt-2">{a.description}</p>
                <div className="mt-3 text-[11px] text-slate-500 flex flex-wrap gap-3">
                  <span>Faculty: <strong>{a.faculty_name}</strong></span>
                  <span>Section: <strong>{a.course_name} ({a.section_name})</strong></span>
                  <span>Deadline: <strong className="text-rose-700">{a.deadline}</strong></span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                {isStudent ? (
                  <>
                    <div>
                      {a.my_submission ? (
                        <div className="flex items-center gap-2">
                          <StatusBadge status={a.my_submission.status} />
                          {a.my_submission.marks_obtained !== null && (
                            <span className="font-bold text-emerald-700">Score: {a.my_submission.marks_obtained}/{a.max_marks}</span>
                          )}
                        </div>
                      ) : <span className="text-amber-700 font-semibold">Not Submitted</span>}
                    </div>
                    <button onClick={() => { setSubmitModal(a); setSubForm({ submission_text: a.my_submission?.submission_text || '', file_url: a.my_submission?.file_url || '' }); }} className="px-3 py-1.5 rounded-xl bg-[#0F294A] text-white font-semibold">
                      {a.my_submission ? 'Update Submission' : 'Submit Work'}
                    </button>
                  </>
                ) : (
                  <>
                    <span className="text-slate-600 font-semibold">{a.submission_count} Submissions</span>
                    <div className="flex items-center gap-1.5">
                      {canCreate && (user?.role === 'Admin' || user?.is_hod || a.faculty_staff_id === user?.staff_id) && (
                        <>
                          <button
                            onClick={() => {
                              setEditingId(a.id);
                              setForm({
                                title: a.title || '', subject_id: a.subject_id || '', section_id: a.section_id || '',
                                description: a.description || '', deadline: (a.deadline || localDateTimeOffset(7)).slice(0, 16),
                                max_marks: a.max_marks ?? 20, attachment_url: a.attachment_url || '',
                              });
                              setCreateOpen(true);
                            }}
                            title="Edit assignment"
                            className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button onClick={() => setDeleteTarget(a)} title="Delete assignment" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      <button onClick={() => openSubmissions(a)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 text-white font-semibold">
                        <Eye className="w-3.5 h-3.5" /> Review Submissions
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => { setCreateOpen(false); setEditingId(null); }} title={editingId ? 'Edit Assignment' : 'Create New Assignment (Assigned Subjects)'}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div><label className="font-semibold">Title *</label><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          {!editingId && (user?.role === 'Admin' ? (
            <div className="grid grid-cols-2 gap-3">
              <div><label className="font-semibold">Subject</label><select value={form.subject_id} onChange={(e) => setForm({ ...form, subject_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{subjects.map((s) => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}</select></div>
              <div><label className="font-semibold">Section</label><select value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{sections.map((s) => <option key={s.id} value={s.id}>{s.course_name} ({s.name})</option>)}</select></div>
            </div>
          ) : (
            <div>
              <label className="font-semibold">Assigned Subject & Section *</label>
              <select
                required
                value={`${form.subject_id}:${form.section_id}`}
                onChange={(e) => {
                  const [subId, secId] = e.target.value.split(':');
                  setForm({ ...form, subject_id: Number(subId), section_id: Number(secId) });
                }}
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"
              >
                {assignedAllocations.length === 0 ? (
                  <option value=":">No subjects assigned to your profile</option>
                ) : assignedAllocations.map((a) => (
                  <option key={`${a.subject_id}-${a.section_id}`} value={`${a.subject_id}:${a.section_id}`}>
                    {a.subject_code} - {a.subject_name} ({a.course_name} • Sem {a.semester_number} Sec {a.section_name})
                  </option>
                ))}
              </select>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-3">
            <div><label className="font-semibold">Deadline *</label><input type="datetime-local" required value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Max Marks</label><input type="number" value={form.max_marks} onChange={(e) => setForm({ ...form, max_marks: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div><label className="font-semibold">Instructions *</label><textarea required rows="3" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 cursor-pointer"><Upload className="w-4 h-4 text-blue-700" /><span>{form.attachment_url ? 'Attachment ready' : 'Attach Reference File (optional)'}</span><input type="file" accept=".pdf,.doc,.docx,.zip" onChange={(e) => handleUpload(e, 'assignment')} className="hidden" /></label>
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingId ? 'Save Changes' : 'Publish Assignment'}</button></div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Assignment"
        message={deleteTarget ? `Delete assignment "${deleteTarget.title}" and its submission records?` : ''}
        loading={deleting}
      />

      <Modal open={!!submitModal} onClose={() => setSubmitModal(null)} title={`Submit: ${submitModal?.title || ''}`} maxWidth="max-w-lg">
        <form onSubmit={handleSubmitWork} className="space-y-3 text-xs">
          <div><label className="font-semibold">Submission Notes / Solution Summary</label><textarea rows="4" value={subForm.submission_text} onChange={(e) => setSubForm({ ...subForm, submission_text: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 cursor-pointer"><Upload className="w-4 h-4 text-blue-700" /><span>{subForm.file_url ? 'File Attached' : 'Upload Assignment File (PDF/DOC/ZIP)'}</span><input type="file" accept=".pdf,.doc,.docx,.zip" onChange={(e) => handleUpload(e, 'submission')} className="hidden" /></label>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Submit Assignment</button>
        </form>
      </Modal>

      <Modal open={!!evalModal} onClose={() => setEvalModal(null)} title={`Submissions: ${evalModal?.title || ''}`} maxWidth="max-w-3xl">
        <div className="space-y-3 text-xs">
          {submissions.length === 0 ? <p className="text-slate-500 text-center py-6">No submissions yet.</p> : submissions.map((s) => (
            <SubmissionRow key={s.id} sub={s} maxMarks={evalModal?.max_marks || 20} onEvaluate={evaluateSub} />
          ))}
        </div>
      </Modal>
    </div>
  );
}

function SubmissionRow({ sub, maxMarks, onEvaluate }) {
  const [marks, setMarks] = useState(sub.marks_obtained ?? '');
  const [feedback, setFeedback] = useState(sub.feedback ?? '');
  return (
    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
      <div className="flex items-center justify-between">
        <div><strong>{sub.full_name}</strong> ({sub.register_number}) {sub.is_late ? <span className="text-rose-600 font-bold">• LATE</span> : null}</div>
        <StatusBadge status={sub.status} />
      </div>
      <p className="text-slate-700">{sub.submission_text}</p>
      {sub.file_url && (
        <button
          type="button"
          onClick={() => downloadWithAuth(sub.file_url, undefined, { openInNewTab: true }).catch(() => {})}
          className="text-blue-700 font-semibold underline"
        >
          Download Attached File
        </button>
      )}
      <div className="flex flex-wrap gap-2 items-center pt-2">
        <input type="number" max={maxMarks} placeholder={`Marks / ${maxMarks}`} value={marks} onChange={(e) => setMarks(e.target.value)} className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white" />
        <input placeholder="Feedback comment..." value={feedback} onChange={(e) => setFeedback(e.target.value)} className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white" />
        <button onClick={() => onEvaluate(sub.id, marks, feedback, 'Evaluated')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"><CheckCircle2 className="w-3.5 h-3.5" />Grade</button>
        <button onClick={() => onEvaluate(sub.id, marks, feedback, 'Resubmit Requested')} className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800 font-semibold">Resubmit</button>
      </div>
    </div>
  );
}
