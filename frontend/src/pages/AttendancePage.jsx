import React, { useEffect, useState } from 'react';
import { CalendarCheck, Download, AlertTriangle, Lock, Clock } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { isPrincipalUser } from '../utils/roles';
import { LoadingSpinner, PageHeader, Pagination, StatusBadge } from '../components/UI';

export default function AttendancePage() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user?.role === 'Student';
  const isPrincipal = isPrincipalUser(user);

  const nowDate = new Date();
  const fmtLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayStr = fmtLocal(nowDate);
  const yesterdayStr = fmtLocal(new Date(nowDate.getTime() - 86400000));

  const [tab, setTab] = useState(isStudent ? 'my' : 'mark');
  const [date, setDate] = useState(todayStr);
  const [sections, setSections] = useState([]);
  const [sectionId, setSectionId] = useState('1');
  const [timetableSlots, setTimetableSlots] = useState([]);
  const [dayOfWeek, setDayOfWeek] = useState('');
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [students, setStudents] = useState([]);
  const [statuses, setStatuses] = useState({});
  const [alreadySaved, setAlreadySaved] = useState(false);
  const [editReason, setEditReason] = useState('');
  const [classPeriodSummary, setClassPeriodSummary] = useState([]);
  const [periodPage, setPeriodPage] = useState(1);
  const [periodTotal, setPeriodTotal] = useState(0);
  const [report, setReport] = useState([]);
  const [threshold, setThreshold] = useState(75);
  const [studentAtt, setStudentAtt] = useState({ records: [], summaryBySubject: [], total: 0 });
  const [stuPage, setStuPage] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isStudent) {
      apiFetch(`/attendance?page=${stuPage}&limit=25`).then(setStudentAtt).finally(() => setLoading(false));
      return;
    }
    apiFetch('/academics/metadata')
      .then((m) => {
        const secs = m.sections || [];
        setSections(secs);
        if (secs.length) setSectionId(String(secs[0].id));
      })
      .finally(() => setLoading(false));
  }, [isStudent, stuPage]);

  // Automatically load timetable-assigned periods & subjects for selected Date + Class
  useEffect(() => {
    if (isStudent || tab !== 'mark' || !date || !sectionId) return;
    apiFetch(`/attendance/timetable-slots?date=${date}&section_id=${sectionId}`)
      .then((res) => {
        const slots = res.slots || [];
        setDayOfWeek(res.dayOfWeek || '');
        setTimetableSlots(slots);
        setSelectedSlot(slots[0] || null);
      })
      .catch(() => {
        setTimetableSlots([]);
        setSelectedSlot(null);
      });
  }, [date, sectionId, tab, isStudent]);

  const loadClassRoster = async () => {
    if (!sectionId || !selectedSlot) {
      setStudents([]);
      setAlreadySaved(false);
      return;
    }
    const res = await apiFetch(`/students?section_id=${sectionId}&limit=200`);
    const secStudents = res.data || [];
    setStudents(secStudents);

    const existing = await apiFetch(
      `/attendance?date=${date}&section_id=${sectionId}&subject_id=${selectedSlot.subject_id}&period_number=${selectedSlot.period_number}&limit=200`
    );
    const map = {};
    secStudents.forEach((st) => { map[st.id] = 'Present'; });
    (existing.records || []).forEach((r) => { map[r.student_id] = r.status; });
    setStatuses(map);
    setAlreadySaved(Boolean(existing.alreadySaved));
    setEditReason('');
  };

  const loadReport = async () => {
    const res = await apiFetch('/attendance/report');
    setReport(res.data || []);
    setThreshold(res.threshold || 75);
  };

  const loadClassPeriodSummary = async () => {
    const res = await apiFetch(`/attendance/class-period-summary?page=${periodPage}&limit=25`);
    setClassPeriodSummary(res.data || []);
    setPeriodTotal(res.total || 0);
  };

  useEffect(() => {
    if (!isStudent && tab === 'mark') loadClassRoster();
    if (!isStudent && tab === 'report') loadReport();
    if (!isStudent && tab === 'periods') loadClassPeriodSummary();
  }, [tab, sectionId, date, selectedSlot, isStudent, periodPage]);

  const submitAttendance = async () => {
    if (!selectedSlot) {
      toast.error('No timetable period scheduled for this class and date');
      return;
    }
    if (!isPrincipal && alreadySaved && !editReason.trim()) {
      toast.error('Attendance is already saved for this class & period. Enter a reason to update.');
      return;
    }
    try {
      const entries = students.map((st) => ({ student_id: st.id, status: statuses[st.id] || 'Present' }));
      const res = await apiFetch('/attendance/mark', {
        method: 'POST',
        body: {
          attendance_date: date,
          subject_id: Number(selectedSlot.subject_id),
          section_id: Number(sectionId),
          period_number: Number(selectedSlot.period_number),
          edit_reason: editReason.trim(),
          entries,
        },
      });
      toast.success(res.message);
      loadClassRoster();
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (loading) return <LoadingSpinner />;

  if (isStudent) {
    return (
      <div className="space-y-5">
        <PageHeader title="My Attendance" subtitle="Subject-wise attendance percentage and daily log" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {studentAtt.summaryBySubject?.map((s) => (
            <div key={s.code} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
              <div className="text-xs font-bold text-[#0F294A]">{s.code}</div>
              <div className="text-sm font-semibold text-slate-900">{s.name}</div>
              <div className="mt-3 flex items-end justify-between">
                <span className={`text-2xl font-bold ${s.percentage < 75 ? 'text-rose-600' : 'text-emerald-600'}`}>{s.percentage}%</span>
                <span className="text-xs text-slate-500">{s.attended} / {s.total_classes} classes</span>
              </div>
            </div>
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Date</th><th className="p-3">Subject</th><th className="p-3">Period</th><th className="p-3">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {studentAtt.records?.map((r) => (
                <tr key={r.id}><td className="p-3">{r.attendance_date}</td><td className="p-3">{r.subject_code} - {r.subject_name}</td><td className="p-3">P{r.period_number}</td><td className="p-3"><StatusBadge status={r.status} /></td></tr>
              ))}
            </tbody>
          </table>
          <Pagination page={stuPage} total={studentAtt.total || 0} limit={25} onPageChange={setStuPage} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Attendance Management"
        subtitle="Select Date and Class — Periods and Subjects are auto-allocated from the assigned Timetable"
        actions={
          <button onClick={() => downloadWithAuth('/reports/attendance/export?format=xlsx', 'campusconnect-attendance.xlsx').catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
            <Download className="w-4 h-4" /> Export Excel
          </button>
        }
      />

      <div className="flex flex-wrap gap-2">
        <button onClick={() => setTab('mark')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'mark' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Mark Class Attendance</button>
        <button onClick={() => setTab('periods')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'periods' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Class & Period Log</button>
        <button onClick={() => setTab('report')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'report' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Eligibility & Percentage Report</button>
      </div>

      {tab === 'mark' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <div className="flex flex-wrap gap-3 text-xs items-center">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {isPrincipal ? 'Date (All Dates Allowed)' : 'Date (Yesterday / Today only)'}
                </label>
                <input
                  type="date"
                  min={isPrincipal ? undefined : yesterdayStr}
                  max={isPrincipal ? undefined : todayStr}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Class / Section</label>
                <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-300 font-semibold">
                  {sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.course_name} • Sem {sec.semester_number} (Sec {sec.name})</option>)}
                </select>
              </div>
              <span className="text-[11px] text-slate-500 self-end pb-2">
                {isPrincipal ? 'Principal Mode: Unrestricted date & edit access' : `Allowed edit window: ${yesterdayStr} & ${todayStr}`}
              </span>
            </div>
            <button
              disabled={!selectedSlot || (!isPrincipal && date !== todayStr && date !== yesterdayStr)}
              onClick={submitAttendance}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F294A] text-white text-xs font-semibold disabled:opacity-50"
            >
              <CalendarCheck className="w-4 h-4" /> {alreadySaved ? 'Update Saved Attendance' : 'Save Attendance'}
            </button>
          </div>

          {/* Timetable-assigned Period & Subject Auto-Allocation */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F294A]">
              <Clock className="w-4 h-4 text-blue-700" />
              <span>Timetable Periods for {dayOfWeek || date} (Auto-Allocated)</span>
            </div>
            {timetableSlots.length === 0 ? (
              <p className="text-xs text-slate-500">No timetable periods scheduled for this class on {dayOfWeek}.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {timetableSlots.map((slot) => {
                  const active = selectedSlot?.id === slot.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => setSelectedSlot(slot)}
                      className={`px-3 py-2 rounded-xl border text-left text-xs transition ${
                        active ? 'bg-[#0F294A] text-white border-[#0F294A]' : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      <div className="font-bold">Period {slot.period_number} • {slot.subject_code}</div>
                      <div className={`text-[11px] ${active ? 'text-sky-200' : 'text-slate-500'}`}>
                        {slot.subject_name} ({slot.start_time}-{slot.end_time})
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {alreadySaved && selectedSlot && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center gap-3 text-xs">
              <div className="flex items-center gap-2 text-amber-900 font-semibold shrink-0">
                <Lock className="w-4 h-4 text-amber-700" />
                {isPrincipal
                  ? `Already Saved (Period ${selectedSlot.period_number}) — Optional remark (Unrestricted for Principal):`
                  : `Already Saved (Period ${selectedSlot.period_number}) — Reason required to update:`}
              </div>
              <input
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder={isPrincipal ? 'Optional remark...' : 'Enter reason for updating saved attendance (e.g. Late arrival / OD correction)...'}
                className="flex-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-white outline-none focus:border-amber-500"
              />
            </div>
          )}

          {selectedSlot && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Register No</th><th className="p-3">Student Name</th><th className="p-3">Attendance Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((st) => (
                  <tr key={st.id}>
                    <td className="p-3 font-bold text-[#0F294A]">{st.register_number}</td>
                    <td className="p-3 font-medium">{st.full_name}</td>
                    <td className="p-3">
                      <div className="flex gap-2">
                        {['Present', 'Absent', 'Late', 'Leave'].map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setStatuses((p) => ({ ...p, [st.id]: opt }))}
                            className={`px-3 py-1 rounded-lg font-semibold border ${statuses[st.id] === opt ? 'bg-[#0F294A] text-white border-[#0F294A]' : 'bg-white text-slate-600 border-slate-200'}`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'periods' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="p-3">Date</th><th className="p-3">Class / Section</th><th className="p-3">Period</th><th className="p-3">Subject</th><th className="p-3">Present / Total</th><th className="p-3">Update Reason</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classPeriodSummary.map((row, idx) => (
                <tr key={idx}>
                  <td className="p-3 font-semibold">{row.attendance_date}</td>
                  <td className="p-3">{row.course_name} • Sem {row.semester_number} ({row.section_name})</td>
                  <td className="p-3 font-bold text-blue-700">Period {row.period_number}</td>
                  <td className="p-3">{row.subject_code} - {row.subject_name}</td>
                  <td className="p-3 font-semibold text-emerald-700">{row.present_count} / {row.total_students}</td>
                  <td className="p-3 text-slate-600">{row.update_reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={periodPage} total={periodTotal} limit={25} onPageChange={setPeriodPage} />
        </div>
      )}

      {tab === 'report' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <div className="p-4 border-b border-slate-100 flex items-center gap-2 text-xs text-slate-600">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            Minimum Exam Eligibility Threshold: <strong>{threshold}%</strong>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Register No</th><th className="p-3">Student</th><th className="p-3">Dept</th><th className="p-3">Attended / Total</th><th className="p-3">Percentage</th><th className="p-3">Eligibility</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {report.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-bold">{r.register_number}</td>
                  <td className="p-3">{r.full_name}</td>
                  <td className="p-3">{r.department_code}</td>
                  <td className="p-3">{r.attended_classes} / {r.total_classes}</td>
                  <td className="p-3 font-bold">{r.percentage}%</td>
                  <td className="p-3"><StatusBadge status={r.eligible ? 'Pass' : 'Low Attendance'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
