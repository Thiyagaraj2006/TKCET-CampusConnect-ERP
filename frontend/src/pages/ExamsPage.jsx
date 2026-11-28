import React, { useEffect, useState } from 'react';
import { Plus, Edit2, Award, FileText, CheckCircle, Lock, Trash2 } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { localDateOffset } from '../utils/dates';
import { LoadingSpinner, Modal, PageHeader, StatusBadge } from '../components/UI';

export default function ExamsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'Admin';
  const isCoe = Boolean(
    user?.is_coe ||
    (user?.role === 'Staff' && /controller\s*of\s*examinations|\bcoe\b/i.test(user?.staff_designation || ''))
  );
  const canManageExams = isAdmin || isCoe;
  const canEnterMarks = canManageExams || user?.role === 'Faculty';

  const [exams, setExams] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [assignedSubjects, setAssignedSubjects] = useState([]);
  const [canViewAllDeptSubjects, setCanViewAllDeptSubjects] = useState(false);
  const [selectedExam, setSelectedExam] = useState('');
  const [marks, setMarks] = useState([]);
  const [results, setResults] = useState([]);
  const [deptSubjectReports, setDeptSubjectReports] = useState([]);
  const [assignedSubjectReports, setAssignedSubjectReports] = useState([]);
  const [classWiseReports, setClassWiseReports] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [courses, setCourses] = useState([]);
  const [tab, setTab] = useState('schedules');
  const [loading, setLoading] = useState(true);

  const [examModal, setExamModal] = useState(false);
  const [editingExamId, setEditingExamId] = useState(null);
  const emptyScheduleRow = () => ({ subject_code: '', subject_name: '', exam_date: localDateOffset(7), session: 'FN', semester_number: 3, hall_name: 'Main Exam Hall' });
  const [examForm, setExamForm] = useState({
    name: '', exam_type: 'Internal', course_id: '', semester_number: 3, start_date: localDateOffset(7), end_date: localDateOffset(14),
    schedules: [emptyScheduleRow()],
  });
  const [marksSubId, setMarksSubId] = useState('');
  const [markEntries, setMarkEntries] = useState([]);

  const load = async () => {
    setLoading(true);
    try {
      const [eRes, sRes, cRes] = await Promise.all([
        apiFetch('/exams'),
        apiFetch('/academics/subjects'),
        apiFetch('/academics/courses'),
      ]);
      const examList = eRes.exams || [];
      setExams(examList);
      setSchedules(eRes.schedules || []);
      setAssignedSubjects(eRes.assignedSubjects || []);
      setCanViewAllDeptSubjects(Boolean(eRes.canViewAllDeptSubjects));
      setSubjects(sRes.data || []);
      setCourses(cRes.data || []);

      if (examList.length > 0) {
        setSelectedExam((prev) => {
          const exists = examList.some((x) => String(x.id) === String(prev));
          return exists ? prev : String(examList[0].id);
        });
      }

      if (user?.role === 'Faculty' && eRes.assignedSubjects?.length) {
        setMarksSubId(String(eRes.assignedSubjects[0].id));
      } else if (sRes.data?.length) {
        setMarksSubId(String(sRes.data[0].id));
      }
    } finally {
      setLoading(false);
    }
  };

  const loadAssignedSubjectStudents = async (exId, subId) => {
    if (!canEnterMarks || !exId || !subId) {
      setMarkEntries([]);
      return;
    }
    try {
      const res = await apiFetch(`/exams/${exId}/subject-students?subject_id=${subId}`);
      const list = res.students || [];
      setMarkEntries(list.map((st) => ({
        student_id: st.student_id,
        register_number: st.register_number,
        full_name: st.full_name,
        department_code: st.department_code,
        semester_number: st.semester_number,
        internal_marks: st.internal_marks ?? 0,
        external_marks: st.external_marks ?? 0,
        practical_marks: st.practical_marks ?? 0,
        assignment_marks: st.assignment_marks ?? 0,
      })));
    } catch {
      setMarkEntries([]);
    }
  };

  const loadExamData = async (exId) => {
    if (!exId) return;
    const [mRes, rRes] = await Promise.all([
      apiFetch(`/exams/${exId}/marks`),
      apiFetch(`/exams/${exId}/results`),
    ]);
    setMarks(mRes.data || []);
    setResults(rRes.data || []);

    if (canEnterMarks) {
      const sr = await apiFetch(`/exams/${exId}/subject-reports`);
      setCanViewAllDeptSubjects(Boolean(sr.canViewAllDeptSubjects));
      setDeptSubjectReports(sr.departmentSubjects || []);
      setAssignedSubjectReports(sr.assignedSubjects || []);
      setClassWiseReports(sr.classWiseReports || []);
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { if (selectedExam) loadExamData(selectedExam); }, [selectedExam]);
  useEffect(() => {
    if (canEnterMarks && selectedExam && marksSubId) {
      loadAssignedSubjectStudents(selectedExam, marksSubId);
    }
  }, [canEnterMarks, selectedExam, marksSubId]);

  const saveExam = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...examForm,
        schedules: (examForm.schedules || []).filter((r) => r.subject_code && r.exam_date),
      };
      if (editingExamId) {
        await apiFetch(`/exams/${editingExamId}`, { method: 'PUT', body: payload });
        toast.success('Examination updated');
      } else {
        await apiFetch('/exams', { method: 'POST', body: payload });
        toast.success('Examination created');
      }
      setExamModal(false);
      setEditingExamId(null);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openCreateModal = () => {
    setEditingExamId(null);
    setExamForm({
      name: '', exam_type: isCoe ? 'Semester' : 'Internal', course_id: courses[0]?.id || '', semester_number: 3, start_date: localDateOffset(7), end_date: localDateOffset(14),
      schedules: [emptyScheduleRow()],
    });
    setExamModal(true);
  };

  const openEditModal = () => {
    if (!currentExam) return;
    setEditingExamId(currentExam.id);
    const existingRows = schedules
      .filter((s) => String(s.exam_id) === String(currentExam.id))
      .map((s) => ({
        subject_code: s.subject_code,
        subject_name: s.subject_name,
        exam_date: s.exam_date,
        session: s.session || 'FN',
        semester_number: s.semester_number || currentExam.semester_number,
        hall_name: s.hall_name || 'Main Exam Hall',
      }));
    setExamForm({
      name: currentExam.name,
      exam_type: currentExam.exam_type,
      course_id: currentExam.course_id,
      semester_number: currentExam.semester_number,
      start_date: currentExam.start_date,
      end_date: currentExam.end_date,
      schedules: existingRows.length ? existingRows : [{ ...emptyScheduleRow(), semester_number: currentExam.semester_number }],
    });
    setExamModal(true);
  };

  const saveMarks = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/exams/${selectedExam}/marks`, {
        method: 'POST',
        body: { subject_id: Number(marksSubId), entries: markEntries },
      });
      toast.success('Marks saved and grades auto-calculated');
      loadExamData(selectedExam);
      loadAssignedSubjectStudents(selectedExam, marksSubId);
    } catch (err) { toast.error(err.message); }
  };

  const publishResults = async () => {
    try {
      await apiFetch(`/exams/${selectedExam}/publish`, { method: 'POST' });
      toast.success('Results published with GPA & CGPA');
      load();
      loadExamData(selectedExam);
    } catch (err) { toast.error(err.message); }
  };

  const deleteCurrentExam = async () => {
    if (!currentExam) return;
    if (!window.confirm(`Delete unpublished examination "${currentExam.name}" and its schedules?`)) return;
    try {
      await apiFetch(`/exams/${currentExam.id}`, { method: 'DELETE' });
      toast.success('Draft exam deleted');
      setSelectedExam('');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const deleteSchedule = async (schedId) => {
    try {
      await apiFetch(`/exams/${selectedExam}/schedules/${schedId}`, { method: 'DELETE' });
      toast.success('Exam schedule row removed');
      loadExamData(selectedExam);
    } catch (err) { toast.error(err.message); }
  };

  const currentExam = exams.find((x) => String(x.id) === String(selectedExam));
  const isSemesterExam = currentExam?.exam_type === 'Semester';
  const canModifyCurrentExam = canManageExams && (!isSemesterExam || isCoe);
  const canModifyCurrentMarks = canEnterMarks && (!isSemesterExam || isCoe);
  const markableSubjects = user?.role === 'Faculty' ? assignedSubjects : subjects;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Examination & Result Management"
        subtitle="Department & interdisciplinary subject reports, class-wise analytics, assigned-subject marks entry & PDF marksheets"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManageExams && isSemesterExam && !isCoe && (
              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium">
                <Lock className="w-3.5 h-3.5" /> End Semester (Semester): COE Only
              </span>
            )}
            {canModifyCurrentExam && currentExam && (
              <>
                <button onClick={openEditModal} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold">
                  <Edit2 className="w-3.5 h-3.5" /> Edit Exam
                </button>
                {!currentExam.is_published && (
                  <button onClick={deleteCurrentExam} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">
                    <Trash2 className="w-3.5 h-3.5" /> Delete Draft
                  </button>
                )}
                <button onClick={publishResults} disabled={!selectedExam} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50">
                  <CheckCircle className="w-4 h-4" /> Publish Results
                </button>
              </>
            )}
            {canManageExams && (
              <button onClick={openCreateModal} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                <Plus className="w-4 h-4" /> Create Exam
              </button>
            )}
          </div>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-semibold text-slate-600">Select Exam:</span>
          <select value={selectedExam} onChange={(e) => setSelectedExam(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 font-semibold">
            {exams.length === 0 ? (
              <option value="">No examinations found</option>
            ) : exams.map((ex) => (
              <option key={ex.id} value={String(ex.id)}>{ex.name} ({ex.exam_type})</option>
            ))}
          </select>
          {currentExam && <StatusBadge status={currentExam.is_published ? 'Published' : 'Pending'} />}
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            ['schedules', 'Exam Timetable'],
            ['marks', 'Subject Marks'],
            ['results', 'GPA / Results'],
            ...(canViewAllDeptSubjects ? [
              ['dept-report', 'Dept Subject Reports'],
              ['class-report', 'Class-wise Report'],
            ] : []),
            ...(canEnterMarks ? [
              ['assigned-report', 'My Assigned Subject & Class Report'],
              ['enter-marks', 'Enter Marks (Assigned)'],
            ] : []),
          ].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${tab === k ? 'bg-[#0F294A] text-white' : 'bg-slate-100 text-slate-700'}`}>{l}</button>
          ))}
        </div>
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          {tab === 'schedules' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Date</th><th className="p-3">Session & Time</th><th className="p-3">Sem</th><th className="p-3">Subject Code & Name</th><th className="p-3">Hall</th><th className="p-3">Max Marks</th>{canModifyCurrentExam && !currentExam?.is_published && <th className="p-3 text-right">Action</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.filter((s) => String(s.exam_id) === String(selectedExam)).map((s) => (
                  <tr key={s.id}>
                    <td className="p-3 font-semibold">{s.exam_date}</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 font-bold mr-1.5">{s.session || 'FN'}</span>{s.start_time} - {s.end_time}</td>
                    <td className="p-3">Sem {s.semester_number || currentExam?.semester_number}</td>
                    <td className="p-3 font-semibold">{s.subject_code} - {s.subject_name}</td>
                    <td className="p-3">{s.hall_name}</td>
                    <td className="p-3">{s.max_marks}</td>
                    {canModifyCurrentExam && !currentExam?.is_published && (
                      <td className="p-3 text-right">
                        <button onClick={() => deleteSchedule(s.id)} title="Remove schedule" className="p-1 text-rose-600 hover:bg-rose-50 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'marks' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Student</th><th className="p-3">Subject</th><th className="p-3">Internal</th><th className="p-3">External</th><th className="p-3">Total</th><th className="p-3">Grade</th><th className="p-3">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {marks.map((m) => (
                  <tr key={m.id}>
                    <td className="p-3"><strong>{m.full_name}</strong> ({m.register_number})</td>
                    <td className="p-3">{m.subject_code} - {m.subject_name}</td>
                    <td className="p-3">{m.internal_marks}</td>
                    <td className="p-3">{m.external_marks}</td>
                    <td className="p-3 font-bold">{m.total_marks} / {m.max_marks}</td>
                    <td className="p-3 font-bold text-blue-700">{m.grade}</td>
                    <td className="p-3"><StatusBadge status={m.pass_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'results' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Register No</th><th className="p-3">Student</th><th className="p-3">Score</th><th className="p-3">%</th><th className="p-3">GPA / CGPA</th><th className="p-3">Result</th><th className="p-3 text-right">Marksheet</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3 font-bold">{r.register_number}</td>
                    <td className="p-3">{r.full_name}</td>
                    <td className="p-3">{r.total_obtained} / {r.total_max}</td>
                    <td className="p-3">{r.percentage}%</td>
                    <td className="p-3 font-bold text-[#0F294A] flex items-center gap-1"><Award className="w-3.5 h-3.5 text-amber-500" />{r.gpa}</td>
                    <td className="p-3"><StatusBadge status={r.result_status} /></td>
                    <td className="p-3 text-right">
                      <button onClick={() => downloadWithAuth(`/exams/${selectedExam}/marksheet/${r.student_id}`, `marksheet-${r.register_number}.pdf`, { openInNewTab: true }).catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-semibold">
                        <FileText className="w-3.5 h-3.5" /> PDF Marksheet
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'dept-report' && canViewAllDeptSubjects && (
            <div>
              <div className="p-3.5 border-b border-slate-100 text-xs text-slate-600 bg-slate-50">
                Showing <strong>all subjects studied by department students</strong> (including interdisciplinary / cross-department subjects).
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr><th className="p-3">Code</th><th className="p-3">Subject</th><th className="p-3">Offering Dept</th><th className="p-3">Appeared</th><th className="p-3">Pass / Fail</th><th className="p-3">Pass %</th><th className="p-3">Avg Marks</th><th className="p-3">Highest</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {deptSubjectReports.map((r) => (
                    <tr key={r.subject_id}>
                      <td className="p-3 font-bold text-[#0F294A]">{r.subject_code}</td>
                      <td className="p-3 font-semibold">{r.subject_name} {r.is_assigned_to_me ? <span className="ml-1 px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px]">Assigned</span> : null}</td>
                      <td className="p-3">{r.subject_department_code}</td>
                      <td className="p-3">{r.appeared_count}</td>
                      <td className="p-3"><span className="text-emerald-700 font-semibold">{r.pass_count}</span> / <span className="text-rose-600">{r.fail_count}</span></td>
                      <td className="p-3 font-bold">{r.pass_percentage}%</td>
                      <td className="p-3">{r.avg_marks}</td>
                      <td className="p-3 font-semibold">{r.highest_marks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'class-report' && canViewAllDeptSubjects && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr><th className="p-3">Class / Section</th><th className="p-3">Subject</th><th className="p-3">Appeared</th><th className="p-3">Passed</th><th className="p-3">Pass %</th><th className="p-3">Avg Marks</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classWiseReports.map((r, i) => (
                  <tr key={i}>
                    <td className="p-3 font-semibold">{r.course_name} • Sem {r.semester_number} (Sec {r.section_name})</td>
                    <td className="p-3">{r.subject_code} - {r.subject_name}</td>
                    <td className="p-3">{r.appeared_count}</td>
                    <td className="p-3 text-emerald-700 font-semibold">{r.pass_count}</td>
                    <td className="p-3 font-bold">{r.pass_percentage}%</td>
                    <td className="p-3">{r.avg_marks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'assigned-report' && (
            <div className="space-y-4">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr><th className="p-3">Code</th><th className="p-3">Assigned Subject</th><th className="p-3">Appeared</th><th className="p-3">Pass / Fail</th><th className="p-3">Pass %</th><th className="p-3">Avg Marks</th><th className="p-3">Highest</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assignedSubjectReports.map((r) => (
                    <tr key={r.subject_id}>
                      <td className="p-3 font-bold text-[#0F294A]">{r.subject_code}</td>
                      <td className="p-3 font-semibold">{r.subject_name}</td>
                      <td className="p-3">{r.appeared_count}</td>
                      <td className="p-3"><span className="text-emerald-700 font-semibold">{r.pass_count}</span> / <span className="text-rose-600">{r.fail_count}</span></td>
                      <td className="p-3 font-bold">{r.pass_percentage}%</td>
                      <td className="p-3">{r.avg_marks}</td>
                      <td className="p-3 font-semibold">{r.highest_marks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {!canViewAllDeptSubjects && classWiseReports.length > 0 && (
                <div className="border-t border-slate-200 pt-3">
                  <div className="px-3 pb-2 text-xs font-bold text-slate-700">Assigned Class-wise Performance</div>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr><th className="p-3">Class / Section</th><th className="p-3">Subject</th><th className="p-3">Appeared</th><th className="p-3">Pass %</th><th className="p-3">Avg Marks</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {classWiseReports.map((r, i) => (
                        <tr key={i}>
                          <td className="p-3 font-semibold">{r.course_name} • Sem {r.semester_number} (Sec {r.section_name})</td>
                          <td className="p-3">{r.subject_code} - {r.subject_name}</td>
                          <td className="p-3">{r.appeared_count}</td>
                          <td className="p-3 font-bold">{r.pass_percentage}%</td>
                          <td className="p-3">{r.avg_marks}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'enter-marks' && (
            <form onSubmit={saveMarks} className="p-5 space-y-4 text-xs">
              {!canModifyCurrentMarks && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2 font-medium">
                  <Lock className="w-4 h-4 shrink-0" />
                  End Semester (Semester) examinations and marks can only be updated by the Controller of Examinations (COE).
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-700">Assigned Subject:</span>
                  <select value={marksSubId} onChange={(e) => setMarksSubId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 font-semibold">
                    {markableSubjects.length === 0 ? (
                      <option value="">No assigned subjects</option>
                    ) : markableSubjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.code} - {s.name}</option>
                    ))}
                  </select>
                </div>
                <button disabled={!marksSubId || !selectedExam || !canModifyCurrentMarks} type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold disabled:opacity-50">
                  Save & Auto-Calculate Grades
                </button>
              </div>
              <table className="w-full text-left border border-slate-200 rounded-xl overflow-hidden">
                <thead className="bg-slate-50"><tr><th className="p-2.5">Register No</th><th className="p-2.5">Student</th><th className="p-2.5">Internal (40)</th><th className="p-2.5">External (60)</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {markEntries.map((row, idx) => (
                    <tr key={row.student_id}>
                      <td className="p-2.5 font-bold">{row.register_number}</td>
                      <td className="p-2.5">{row.full_name}</td>
                      <td className="p-2.5"><input type="number" min="0" max="50" value={row.internal_marks} onChange={(e) => { const n = [...markEntries]; n[idx].internal_marks = e.target.value; setMarkEntries(n); }} className="w-20 px-2 py-1 border rounded" /></td>
                      <td className="p-2.5"><input type="number" min="0" max="60" value={row.external_marks} onChange={(e) => { const n = [...markEntries]; n[idx].external_marks = e.target.value; setMarkEntries(n); }} className="w-20 px-2 py-1 border rounded" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </form>
          )}
        </div>
      )}

      <Modal open={examModal} onClose={() => { setExamModal(false); setEditingExamId(null); }} title={editingExamId ? 'Update Examination' : 'Create Examination'} maxWidth="max-w-3xl">
        <form onSubmit={saveExam} className="space-y-3 text-xs">
          <div><label className="font-semibold">Exam Name *</label><input required value={examForm.name} onChange={(e) => setExamForm({ ...examForm, name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div>
            <label className="font-semibold">Course / Department</label>
            <select value={examForm.course_id} onChange={(e) => setExamForm({ ...examForm, course_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="font-semibold">Type</label>
              <select value={examForm.exam_type} onChange={(e) => setExamForm({ ...examForm, exam_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
                <option value="Internal">Internal</option>
                {isCoe && <option value="Semester">Semester</option>}
                <option value="Practical">Practical</option>
              </select>
            </div>
            <div><label className="font-semibold">Sem</label><input type="number" min="1" max="8" value={examForm.semester_number} onChange={(e) => setExamForm({ ...examForm, semester_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Start Date</label><input type="date" value={examForm.start_date} onChange={(e) => setExamForm({ ...examForm, start_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">End Date</label><input type="date" value={examForm.end_date} onChange={(e) => setExamForm({ ...examForm, end_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#0F294A]">Exam Subject Schedules (Subject Code, Subject Name, Exam Date, Session, Sem)</span>
                <button
                  type="button"
                  onClick={() => setExamForm({ ...examForm, schedules: [...(examForm.schedules || []), { ...emptyScheduleRow(), semester_number: examForm.semester_number }] })}
                  className="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-semibold"
                >
                  + Add Subject
                </button>
              </div>
              <datalist id="coe-subjects-datalist">
                {subjects.map((sub) => <option key={sub.id} value={sub.code}>{sub.code} - {sub.name}</option>)}
              </datalist>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {(examForm.schedules || []).map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-xl border border-slate-200">
                    <input
                      list="coe-subjects-datalist"
                      required
                      placeholder="Subject Code"
                      value={row.subject_code}
                      onChange={(e) => {
                        const codeVal = e.target.value;
                        const matched = subjects.find((s) => s.code.toLowerCase() === codeVal.trim().toLowerCase());
                        const next = [...examForm.schedules];
                        next[idx] = {
                          ...row,
                          subject_code: codeVal,
                          subject_name: matched ? matched.name : row.subject_name,
                          semester_number: matched ? matched.semester_number : row.semester_number,
                        };
                        setExamForm({ ...examForm, schedules: next });
                      }}
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    />
                    <input
                      required
                      placeholder="Subject Name"
                      value={row.subject_name}
                      onChange={(e) => {
                        const next = [...examForm.schedules];
                        next[idx] = { ...row, subject_name: e.target.value };
                        setExamForm({ ...examForm, schedules: next });
                      }}
                      className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="date"
                      required
                      value={row.exam_date}
                      onChange={(e) => {
                        const next = [...examForm.schedules];
                        next[idx] = { ...row, exam_date: e.target.value };
                        setExamForm({ ...examForm, schedules: next });
                      }}
                      className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <select
                      value={row.session}
                      onChange={(e) => {
                        const next = [...examForm.schedules];
                        next[idx] = { ...row, session: e.target.value };
                        setExamForm({ ...examForm, schedules: next });
                      }}
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="FN">FN (09:30)</option>
                      <option value="AN">AN (13:30)</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      max="8"
                      title="Semester"
                      value={row.semester_number}
                      onChange={(e) => {
                        const next = [...examForm.schedules];
                        next[idx] = { ...row, semester_number: e.target.value };
                        setExamForm({ ...examForm, schedules: next });
                      }}
                      className="col-span-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <button
                      type="button"
                      disabled={examForm.schedules.length === 1}
                      onClick={() => {
                        const next = examForm.schedules.filter((_, i) => i !== idx);
                        setExamForm({ ...examForm, schedules: next });
                      }}
                      className="col-span-1 text-rose-600 font-bold disabled:opacity-30"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>

          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">
            {editingExamId ? 'Update Exam' : 'Create Exam'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
