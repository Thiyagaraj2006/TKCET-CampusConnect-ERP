import React, { useEffect, useState } from 'react';
import { FileBadge, FileText, Plus, ShieldCheck, Building2, UserCheck, Download, Trash2, CheckCircle, XCircle } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { isCoeUser } from '../utils/roles';
import { LoadingSpinner, Modal, PageHeader, Pagination, StatusBadge, StudentSearchPicker } from '../components/UI';

const CERT_TYPES = [
  'Bonafide Certificate', 'Study Certificate', 'Conduct Certificate',
  'Character Certificate', 'Course Completion Certificate', 'Transfer Certificate',
  'Student ID Card', 'Staff ID Card',
];

export default function CertificatesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isCoe = isCoeUser(user);
  const canIssue = user?.role === 'Admin' || user?.role === 'Staff';
  const canRequest = user?.role === 'Student' || (user?.role === 'Faculty' && !user?.is_institution_leader);

  const [certs, setCerts] = useState([]);
  const [certPage, setCertPage] = useState(1);
  const [certTotal, setCertTotal] = useState(0);
  const [certSearch, setCertSearch] = useState('');
  const [students, setStudents] = useState([]);
  const [staff, setStaff] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ certificate_type: 'Bonafide Certificate', holder_type: 'Student', student_id: '', staff_id: '', exam_id: '', purpose: '' });
  const [reqModal, setReqModal] = useState(false);
  const [reqForm, setReqForm] = useState({ certificate_type: 'Bonafide Certificate', purpose: '' });
  const [singleHtModal, setSingleHtModal] = useState(false);
  const [singleHtForm, setSingleHtForm] = useState({ student_id: '', exam_id: '', purpose: 'End Semester Examination Hall Ticket' });
  const [deptHtModal, setDeptHtModal] = useState(false);
  const [deptHtForm, setDeptHtForm] = useState({ department_id: '', exam_id: '', semester_number: '', purpose: 'End Semester Examination Hall Ticket' });
  const [lastDeptBulk, setLastDeptBulk] = useState(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyResult, setVerifyResult] = useState(null);

  const loadCerts = async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/certificates?page=${certPage}&limit=25&search=${encodeURIComponent(certSearch)}`);
      setCerts(res.data || []);
      setCertTotal(res.total ?? (res.data || []).length);
    } finally {
      setLoading(false);
    }
  };

  const loadMeta = async () => {
    if (!canIssue) return;
    const [stu, stf, deps, exs] = await Promise.all([
      apiFetch('/students?limit=500'),
      apiFetch('/staff'),
      apiFetch('/academics/departments'),
      apiFetch('/exams'),
    ]);
    const stuList = stu.data || [];
    const exList = exs.exams || [];
    const depList = deps.data || [];
    setStudents(stuList);
    setStaff(stf.data || []);
    setDepartments(depList);
    setExams(exList);
    if ((stf.data || []).length) {
      setForm((p) => ({ ...p, staff_id: p.staff_id || stf.data[0].id }));
    }
    if (exList.length) {
      const defaultExamId = exList.find((x) => x.exam_type === 'Semester')?.id || exList[0].id;
      setSingleHtForm((p) => ({ ...p, exam_id: p.exam_id || String(defaultExamId) }));
      setDeptHtForm((p) => ({ ...p, exam_id: p.exam_id || String(defaultExamId), department_id: p.department_id || depList[0]?.id || '' }));
    }
  };

  useEffect(() => { loadMeta(); }, []);
  useEffect(() => { loadCerts(); }, [certPage, certSearch]);
  const load = loadCerts;

  const issueCert = async (e) => {
    e.preventDefault();
    if (form.holder_type === 'Student' && !form.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      const res = await apiFetch('/certificates', { method: 'POST', body: form });
      toast.success(`Issued ${res.certificate.serial_number}`);
      setForm((p) => ({ ...p, student_id: '' }));
      setModalOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const generateSingleHallTicket = async (e) => {
    e.preventDefault();
    if (!singleHtForm.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      const res = await apiFetch('/certificates', {
        method: 'POST',
        body: {
          certificate_type: 'Hall Ticket',
          holder_type: 'Student',
          student_id: Number(singleHtForm.student_id),
          exam_id: singleHtForm.exam_id ? Number(singleHtForm.exam_id) : null,
          purpose: singleHtForm.purpose,
        },
      });
      toast.success(`Hall Ticket issued: ${res.certificate.serial_number}`);
      setSingleHtForm((p) => ({ ...p, student_id: '' }));
      setSingleHtModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const generateDeptHallTickets = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/certificates/hall-tickets/department', {
        method: 'POST',
        body: {
          department_id: Number(deptHtForm.department_id),
          exam_id: Number(deptHtForm.exam_id),
          semester_number: deptHtForm.semester_number ? Number(deptHtForm.semester_number) : '',
          purpose: deptHtForm.purpose,
        },
      });
      toast.success(`Generated ${res.count} Hall Tickets for the selected department!`);
      setLastDeptBulk({ department_id: deptHtForm.department_id, exam_id: deptHtForm.exam_id, count: res.count });
      setDeptHtModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const verifyCertificate = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch(`/certificates/verify/${encodeURIComponent(verifyCode.trim())}`);
      setVerifyResult(res);
    } catch {
      setVerifyResult({ valid: false });
    }
  };

  const requestCertificate = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/certificates/request', { method: 'POST', body: reqForm });
      toast.success(`Certificate requested (${res.certificate.serial_number})`);
      setReqForm({ certificate_type: 'Bonafide Certificate', purpose: '' });
      setReqModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const decideCertificate = async (id, status) => {
    try {
      await apiFetch(`/certificates/${id}/decide`, { method: 'PATCH', body: { status } });
      toast.success(`Certificate marked ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const deleteCertificate = async (id) => {
    if (!window.confirm('Delete this non-issued certificate record?')) return;
    try {
      await apiFetch(`/certificates/${id}`, { method: 'DELETE' });
      toast.success('Certificate record deleted');
      load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={isCoe ? 'Examination Hall Ticket Generation (COE)' : 'Certificates & Document Generation'}
        subtitle={isCoe
          ? 'COE Portal: Generate Exam Hall Tickets for a whole department or for an individual student'
          : 'Auto-filled official PDF certificates, ID cards, serial numbers, and public verification'}
        actions={
          <div className="flex flex-wrap gap-2">
            {canRequest && (
              <button onClick={() => setReqModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                <Plus className="w-4 h-4" /> Request Certificate
              </button>
            )}
            {canIssue && (
              isCoe ? (
                <>
                  <button onClick={() => setDeptHtModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                    <Building2 className="w-4 h-4" /> Generate for Whole Dept
                  </button>
                  <button onClick={() => setSingleHtModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                    <UserCheck className="w-4 h-4" /> Generate for Single Student
                  </button>
                </>
              ) : (
                <button onClick={() => setModalOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                  <Plus className="w-4 h-4" /> Issue Certificate
                </button>
              )
            )}
          </div>
        }
      />

      {isCoe && lastDeptBulk && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-emerald-900 font-semibold">
            Generated {lastDeptBulk.count} Hall Tickets for Department. Ready for bulk print/PDF download:
          </div>
          <button
            onClick={() => downloadWithAuth(`/certificates/hall-tickets/department/pdf?department_id=${lastDeptBulk.department_id}&exam_id=${lastDeptBulk.exam_id}`, `hall-tickets-dept-${lastDeptBulk.department_id}.pdf`, { openInNewTab: true }).catch((err) => toast.error(err.message))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white font-semibold"
          >
            <Download className="w-4 h-4" /> Download Whole Dept Hall Tickets PDF
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
        <form onSubmit={verifyCertificate} className="flex-1 flex flex-wrap gap-2 text-xs">
          <input value={verifyCode} onChange={(e) => setVerifyCode(e.target.value)} placeholder="Verify serial or code (e.g. CERT-2026-0001 or CCIT-VER-9A41F)..." className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-slate-300" />
          <button type="submit" className="px-4 py-2 rounded-xl bg-sky-600 text-white font-semibold">Verify Authenticity</button>
        </form>
        {verifyResult && (
          <div className={`text-xs font-semibold px-3 py-1.5 rounded-xl ${verifyResult.valid ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
            {verifyResult.valid
              ? `VALID: ${verifyResult.certificate.certificate_type} issued to ${verifyResult.certificate.student_name || verifyResult.certificate.staff_name}`
              : 'INVALID: Certificate not found or revoked'}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-3 items-center justify-between">
        <input
          value={certSearch}
          onChange={(e) => { setCertSearch(e.target.value); setCertPage(1); }}
          placeholder="Search serial no, verification code, student, register no, or certificate type..."
          className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-slate-200 text-xs"
        />
        <span className="text-xs text-slate-500">{certTotal} document(s)</span>
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Serial No</th><th className="p-3">Verification Code</th><th className="p-3">Type</th><th className="p-3">Holder</th><th className="p-3">Issue Date</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {certs.map((c) => {
                const canDecideRow = canIssue && (!isCoe || c.certificate_type === 'Hall Ticket');
                return (
                  <tr key={c.id}>
                    <td className="p-3 font-bold text-[#0F294A] flex items-center gap-1.5"><FileBadge className="w-4 h-4 text-blue-700" />{c.serial_number}</td>
                    <td className="p-3 font-mono text-[11px]">{c.verification_code}</td>
                    <td className="p-3 font-semibold">{c.certificate_type}</td>
                    <td className="p-3">{c.holder_type === 'Student' ? `${c.student_name} (${c.register_number})` : `${c.staff_name} (${c.employee_id})`}</td>
                    <td className="p-3">{c.issue_date}</td>
                    <td className="p-3"><StatusBadge status={c.status} /></td>
                    <td className="p-3 text-right space-x-1 whitespace-nowrap">
                      {c.status === 'Issued' && (
                        <button onClick={() => downloadWithAuth(`/certificates/${c.id}/pdf`, `${c.serial_number}.pdf`, { openInNewTab: true }).catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-semibold">
                          <FileText className="w-3.5 h-3.5" /> PDF
                        </button>
                      )}
                      {canDecideRow && c.status === 'Requested' && (
                        <button onClick={() => decideCertificate(c.id, 'Issued')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">
                          <CheckCircle className="w-3 h-3" /> Issue
                        </button>
                      )}
                      {canDecideRow && ['Requested', 'Issued'].includes(c.status) && (
                        <button onClick={() => decideCertificate(c.id, 'Revoked')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-semibold">
                          <XCircle className="w-3 h-3" /> Revoke
                        </button>
                      )}
                      {canDecideRow && c.status !== 'Issued' && (
                        <button onClick={() => deleteCertificate(c.id)} title="Delete record" className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 inline-flex align-middle">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Pagination page={certPage} total={certTotal} limit={25} onPageChange={setCertPage} />
        </div>
      )}

      <Modal open={singleHtModal} onClose={() => setSingleHtModal(false)} title="Generate Hall Ticket (Single Student)" maxWidth="max-w-md">
        <form onSubmit={generateSingleHallTicket} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold">Examination *</label>
            <select required value={singleHtForm.exam_id} onChange={(e) => setSingleHtForm({ ...singleHtForm, exam_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name} ({ex.exam_type})</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold block mb-1">Student *</label>
            <StudentSearchPicker
              students={students}
              value={singleHtForm.student_id}
              onChange={(sid) => setSingleHtForm({ ...singleHtForm, student_id: sid })}
              placeholder="Type student name or register no..."
              required
            />
          </div>
          <div>
            <label className="font-semibold">Exam Session / Remarks</label>
            <input value={singleHtForm.purpose} onChange={(e) => setSingleHtForm({ ...singleHtForm, purpose: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">Generate Single Student Hall Ticket</button>
        </form>
      </Modal>

      <Modal open={deptHtModal} onClose={() => setDeptHtModal(false)} title="Generate Hall Tickets (Whole Department)" maxWidth="max-w-md">
        <form onSubmit={generateDeptHallTickets} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold">Examination *</label>
            <select required value={deptHtForm.exam_id} onChange={(e) => setDeptHtForm({ ...deptHtForm, exam_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name} ({ex.exam_type})</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold">Department *</label>
            <select required value={deptHtForm.department_id} onChange={(e) => setDeptHtForm({ ...deptHtForm, department_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {departments.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold">Semester (Optional — leave blank for all active students in dept)</label>
            <input type="number" min="1" max="8" placeholder="All Semesters" value={deptHtForm.semester_number} onChange={(e) => setDeptHtForm({ ...deptHtForm, semester_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold">Remarks</label>
            <input value={deptHtForm.purpose} onChange={(e) => setDeptHtForm({ ...deptHtForm, purpose: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold">Generate Hall Tickets for Whole Department</button>
        </form>
      </Modal>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Issue Official Certificate / ID Card" maxWidth="max-w-md">
        <form onSubmit={issueCert} className="space-y-3 text-xs">
          <div><label className="font-semibold">Document Type</label><select value={form.certificate_type} onChange={(e) => setForm({ ...form, certificate_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{CERT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
          <div><label className="font-semibold">Holder Type</label><select value={form.holder_type} onChange={(e) => setForm({ ...form, holder_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Student</option><option>Staff</option></select></div>
          {form.holder_type === 'Student' ? (
            <div>
              <label className="font-semibold block mb-1">Student *</label>
              <StudentSearchPicker
                students={students}
                value={form.student_id}
                onChange={(sid) => setForm({ ...form, student_id: sid })}
                placeholder="Type student name or register no..."
                required
              />
            </div>
          ) : (
            <div><label className="font-semibold">Staff / Faculty</label><select value={form.staff_id} onChange={(e) => setForm({ ...form, staff_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{staff.map((s) => <option key={s.id} value={s.id}>{s.employee_id} - {s.full_name}</option>)}</select></div>
          )}
          <div><label className="font-semibold">Purpose / Remarks</label><input value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} placeholder="e.g. Scholarship / Passport / Bank Loan" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">Generate & Issue Document</button>
        </form>
      </Modal>

      <Modal open={reqModal} onClose={() => setReqModal(false)} title="Request Official Certificate" maxWidth="max-w-md">
        <form onSubmit={requestCertificate} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold">Document Type *</label>
            <select value={reqForm.certificate_type} onChange={(e) => setReqForm({ ...reqForm, certificate_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              {CERT_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold">Purpose / Reason *</label>
            <input required value={reqForm.purpose} onChange={(e) => setReqForm({ ...reqForm, purpose: e.target.value })} placeholder="e.g. Bank Education Loan / Passport Renewal" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0F294A] text-white font-semibold">Submit Request</button>
        </form>
      </Modal>
    </div>
  );
}
