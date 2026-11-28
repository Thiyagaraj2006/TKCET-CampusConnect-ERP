import React, { useEffect, useState } from 'react';
import { Trophy, Plus, Medal, UserPlus, PackageCheck, Trash2, CheckCircle2, Check, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useDepartmentScope, useToast } from '../context/hooks';
import { isPhysicalDirectorUser } from '../utils/roles';
import { localDateOffset } from '../utils/dates';
import { LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge, StudentSearchPicker } from '../components/UI';

export default function SportsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user?.role === 'Student';
  const isPhysicalDirector = isPhysicalDirectorUser(user);
  const { departments } = useDepartmentScope();
  const canManageSports = user?.role === 'Admin' || user?.is_institution_leader || isPhysicalDirector || (user?.role === 'Staff' && /welfare|hostel|sports/i.test(user?.staff_designation || ''));

  const [tab, setTab] = useState('overview');
  const [deptFilter, setDeptFilter] = useState('');
  const [data, setData] = useState({ sports: [], teams: [], players: [], tournaments: [], equipment: [], issues: [], deptSportsStudents: [], joinRequests: [], myTeamStatuses: [] });
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [sportModal, setSportModal] = useState(false);
  const [sportForm, setSportForm] = useState({ name: '', category: 'Outdoor', coach_name: '', venue: '' });
  const [teamModal, setTeamModal] = useState(false);
  const [teamForm, setTeamForm] = useState({ sport_id: '', name: '', captain_student_id: '' });
  const [playerModal, setPlayerModal] = useState(false);
  const [playerForm, setPlayerForm] = useState({ team_id: '', student_id: '', position: 'All-Rounder', jersey_number: 10 });
  const [tournModal, setTournModal] = useState(false);
  const [editingTournId, setEditingTournId] = useState(null);
  const [tournForm, setTournForm] = useState({ sport_id: '', title: '', match_date: localDateOffset(14), venue: '', opponent: '', result: 'Upcoming', achievement: '' });
  const [equipModal, setEquipModal] = useState(false);
  const [equipForm, setEquipForm] = useState({ sport_id: '', item_name: '', quantity: 5, condition_status: 'Good' });
  const [issueModal, setIssueModal] = useState(false);
  const [issueForm, setIssueForm] = useState({ equipment_id: '', student_id: '', quantity: 1 });

  const load = async () => {
    setLoading(true);
    try {
      const qs = deptFilter ? `?department_id=${deptFilter}` : '';
      const res = await apiFetch(`/sports/overview${qs}`);
      setData(res);
      if (canManageSports && students.length === 0) {
        const stuRes = await apiFetch('/students?limit=100');
        setStudents(stuRes.data || []);
      }
      if (res.sports?.length) {
        setTeamForm((p) => ({ ...p, sport_id: p.sport_id || res.sports[0].id }));
        setTournForm((p) => ({ ...p, sport_id: p.sport_id || res.sports[0].id }));
        setEquipForm((p) => ({ ...p, sport_id: p.sport_id || res.sports[0].id }));
      }
      if (res.teams?.length) setPlayerForm((p) => ({ ...p, team_id: p.team_id || res.teams[0].id }));
      if (res.equipment?.length) setIssueForm((p) => ({ ...p, equipment_id: p.equipment_id || res.equipment[0].id }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [deptFilter]);

  const joinTeam = async (teamId) => {
    try {
      const res = await apiFetch('/sports/players', { method: 'POST', body: { team_id: teamId } });
      toast.success(res.message || 'Join request sent!');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const handleJoinRequest = async (id, status) => {
    try {
      const res = await apiFetch(`/sports/players/${id}/status`, { method: 'PATCH', body: { status } });
      toast.success(res.message || `Request ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const addSportDiscipline = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/sports/disciplines', { method: 'POST', body: sportForm });
      toast.success('Sport discipline added');
      setSportModal(false);
      setSportForm({ name: '', category: 'Outdoor', coach_name: '', venue: '' });
      load();
    } catch (err) { toast.error(err.message); }
  };

  const createTeam = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/sports/teams', { method: 'POST', body: teamForm });
      toast.success('Team created');
      setTeamModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const addPlayer = async (e) => {
    e.preventDefault();
    if (!playerForm.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      await apiFetch('/sports/players', { method: 'POST', body: playerForm });
      toast.success('Athlete added to team');
      setPlayerForm((p) => ({ ...p, student_id: '' }));
      setPlayerModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const markPracticeAttendance = async (playerId) => {
    try {
      await apiFetch(`/sports/players/${playerId}/attendance`, { method: 'PATCH', body: {} });
      toast.success('Practice attendance recorded');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const removePlayer = async (playerId) => {
    try {
      await apiFetch(`/sports/players/${playerId}`, { method: 'DELETE' });
      toast.success('Player removed from squad');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveTournament = async (e) => {
    e.preventDefault();
    try {
      if (editingTournId) {
        await apiFetch(`/sports/tournaments/${editingTournId}`, { method: 'PATCH', body: tournForm });
        toast.success('Tournament result updated');
      } else {
        await apiFetch('/sports/tournaments', { method: 'POST', body: tournForm });
        toast.success('Tournament & achievement added');
      }
      setTournModal(false);
      setEditingTournId(null);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const addEquipment = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/sports/equipment', { method: 'POST', body: equipForm });
      toast.success('Equipment added to inventory');
      setEquipModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const issueEquipment = async (e) => {
    e.preventDefault();
    if (!issueForm.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      await apiFetch('/sports/equipment/issue', { method: 'POST', body: issueForm });
      toast.success('Sports equipment issued');
      setIssueForm((p) => ({ ...p, student_id: '' }));
      setIssueModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const returnEquipment = async (issueId) => {
    try {
      await apiFetch(`/sports/equipment/${issueId}/return`, { method: 'POST' });
      toast.success('Equipment marked returned');
      load();
    } catch (err) { toast.error(err.message); }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sports & Athletics Management"
        subtitle={isPhysicalDirector
          ? 'Physical Director Portal (Dr. P. Rajan): Disciplines, Teams, Squad Practice, Tournaments & Equipment Inventory'
          : 'Sports disciplines, teams, department student athletes, achievements, and equipment'}
        actions={canManageSports && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setSportModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
              <Plus className="w-3.5 h-3.5 text-sky-700" /> Add Sport
            </button>
            <button onClick={() => setTeamModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
              <Plus className="w-3.5 h-3.5 text-indigo-700" /> Create Team
            </button>
            <button onClick={() => setPlayerModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
              <UserPlus className="w-4 h-4" /> Add Athlete
            </button>
          </div>
        )}
      />

      {canManageSports && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <StatCard title="Sports Disciplines" value={data.sports.length} icon={Trophy} accent="amber" />
          <StatCard title="Active Teams" value={data.teams.length} icon={Trophy} accent="blue" />
          <StatCard title="Squad Athletes" value={data.deptSportsStudents?.length || 0} icon={Medal} accent="emerald" />
          <StatCard title="Join Requests" value={data.joinRequests?.length || 0} icon={UserPlus} accent="rose" />
          <StatCard title="Equipment Issued" value={data.issues?.filter((i) => i.status === 'Issued').length || 0} icon={PackageCheck} accent="sky" />
        </div>
      )}

      {!isStudent && (
        <div className="flex flex-wrap gap-2">
          {[
            ['overview', 'Overview & Athletes'],
            ['requests', `Student Join Requests (${data.joinRequests?.length || 0})`],
            ['tournaments', 'Tournaments & Results'],
            ['equipment', 'Equipment Inventory & Issues'],
          ].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === k ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>{l}</button>
          ))}
        </div>
      )}

      {!isStudent && (tab === 'requests' || (tab === 'overview' && (data.joinRequests?.length || 0) > 0)) && (
        <div className="bg-white rounded-2xl border border-amber-200 p-5 shadow-sm">
          <h3 className="font-bold text-sm text-[#0F294A] flex items-center gap-2 mb-3">
            <UserPlus className="w-4 h-4 text-amber-600" />
            Student Requests to Join Teams ({data.joinRequests?.length || 0})
          </h3>
          {data.joinRequests?.length === 0 ? (
            <p className="text-xs text-slate-500">No pending student join requests right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-amber-50/70 border-b border-amber-200">
                  <tr>
                    <th className="p-2.5">Register No</th>
                    <th className="p-2.5">Student</th>
                    <th className="p-2.5">Dept / Sem</th>
                    <th className="p-2.5">Requested Team</th>
                    <th className="p-2.5">Position</th>
                    <th className="p-2.5">Status</th>
                    {canManageSports && <th className="p-2.5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.joinRequests?.map((reqRow) => (
                    <tr key={reqRow.id}>
                      <td className="p-2.5 font-bold text-[#0F294A]">{reqRow.register_number}</td>
                      <td className="p-2.5 font-semibold">{reqRow.full_name}</td>
                      <td className="p-2.5">{reqRow.department_code} • Sem {reqRow.semester_number}</td>
                      <td className="p-2.5">{reqRow.team_name} ({reqRow.sport_name})</td>
                      <td className="p-2.5">{reqRow.position} (#{reqRow.jersey_number})</td>
                      <td className="p-2.5"><StatusBadge status={reqRow.status} /></td>
                      {canManageSports && (
                        <td className="p-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button onClick={() => handleJoinRequest(reqRow.id, 'Approved')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">
                            <Check className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button onClick={() => handleJoinRequest(reqRow.id, 'Rejected')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 font-semibold">
                            <X className="w-3.5 h-3.5" /> Reject
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {(isStudent || tab === 'overview') && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {data.sports.map((sp) => (
              <div key={sp.id} className="bg-white rounded-2xl border border-slate-200 p-4 text-xs shadow-sm">
                <Trophy className="w-5 h-5 text-amber-500 mb-2" />
                <div className="font-bold text-slate-900">{sp.name}</div>
                <div className="text-slate-500 mt-0.5">{sp.coach_name}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{sp.venue}</div>
              </div>
            ))}
          </div>

          {!isStudent && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Medal className="w-4 h-4 text-amber-600" />
                  Department Students in Sports & Practice Attendance {user?.department_code ? `(${user.department_code})` : ''}
                </h3>
                {canManageSports && (
                  <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs">
                    <option value="">All Departments</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}
                  </select>
                )}
              </div>
              {data.deptSportsStudents?.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">No students from this department registered in sports teams yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Register No</th>
                        <th className="p-2.5">Student</th>
                        <th className="p-2.5">Dept / Sem</th>
                        <th className="p-2.5">Sport & Team</th>
                        <th className="p-2.5">Position</th>
                        <th className="p-2.5">Practice Sessions</th>
                        <th className="p-2.5">Achievements</th>
                        {canManageSports && <th className="p-2.5 text-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.deptSportsStudents?.map((p) => (
                        <tr key={p.id}>
                          <td className="p-2.5 font-bold text-[#0F294A]">{p.register_number}</td>
                          <td className="p-2.5 font-semibold">{p.full_name}</td>
                          <td className="p-2.5">{p.department_code} • Sem {p.semester_number}</td>
                          <td className="p-2.5">{p.sport_name} ({p.team_name})</td>
                          <td className="p-2.5">{p.position} (#{p.jersey_number})</td>
                          <td className="p-2.5 font-bold text-blue-700">{p.attendance_count}</td>
                          <td className="p-2.5 text-emerald-700 font-medium">{p.achievements || 'Active Squad Member'}</td>
                          {canManageSports && (
                            <td className="p-2.5 text-right space-x-1 whitespace-nowrap">
                              <button onClick={() => markPracticeAttendance(p.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-semibold" title="Mark Practice Present">
                                <CheckCircle2 className="w-3.5 h-3.5" /> +1 Practice
                              </button>
                              <button onClick={() => removePlayer(p.id)} className="p-1 text-rose-600" title="Remove from squad">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-sm text-slate-900 mb-3">College Teams</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {data.teams.map((tm) => {
                const myReq = data.myTeamStatuses?.find((m) => m.team_id === tm.id);
                return (
                  <div key={tm.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-[#0F294A]">{tm.name} ({tm.sport_name})</div>
                      <div className="text-slate-500">Captain: {tm.captain_name || 'TBD'} • {tm.player_count} Players</div>
                    </div>
                    {isStudent && (
                      myReq ? <StatusBadge status={myReq.status} /> : (
                        <button onClick={() => joinTeam(tm.id)} className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white font-semibold">Request to Join</button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {(isStudent || tab === 'tournaments') && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-bold text-sm text-slate-900">Tournaments & Achievements</h3>
            {canManageSports && (
              <button
                onClick={() => {
                  setEditingTournId(null);
                  setTournForm({ sport_id: data.sports[0]?.id || '', title: '', match_date: localDateOffset(14), venue: '', opponent: '', result: 'Upcoming', achievement: '' });
                  setTournModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"
              >
                <Trophy className="w-3.5 h-3.5" /> Add Tournament
              </button>
            )}
          </div>
          <div className="space-y-2.5 text-xs">
            {data.tournaments.map((tr) => (
              <div key={tr.id} className="p-3 rounded-xl bg-sky-50/70 border border-sky-100 flex flex-wrap items-center justify-between gap-2">
                <div><strong>{tr.title}</strong> ({tr.sport_name})<div className="text-slate-600">{tr.match_date} • {tr.venue} {tr.opponent ? `vs ${tr.opponent}` : ''} {tr.achievement ? `• ${tr.achievement}` : ''}</div></div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={tr.result} />
                  {canManageSports && (
                    <button
                      onClick={() => {
                        setEditingTournId(tr.id);
                        setTournForm({ sport_id: tr.sport_id, title: tr.title, match_date: tr.match_date, venue: tr.venue, opponent: tr.opponent || '', result: tr.result, achievement: tr.achievement || '' });
                        setTournModal(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-semibold"
                    >
                      Update Result
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(isStudent || tab === 'equipment') && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-bold text-sm text-slate-900">Equipment Inventory & Issue Log</h3>
            {canManageSports && (
              <div className="flex gap-2">
                <button onClick={() => setEquipModal(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
                  <Plus className="w-3.5 h-3.5 text-emerald-700" /> Add Equipment
                </button>
                <button onClick={() => setIssueModal(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
                  <PackageCheck className="w-3.5 h-3.5" /> Issue Equipment
                </button>
              </div>
            )}
          </div>
          <div className="space-y-2.5 text-xs">
            {data.equipment.map((eq) => (
              <div key={eq.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span><strong>{eq.item_name}</strong> ({eq.sport_name}) • Condition: {eq.condition_status}</span>
                <span className="font-semibold">{eq.available_quantity}/{eq.quantity} available</span>
              </div>
            ))}
            {canManageSports && data.issues?.map((iss) => (
              <div key={iss.id} className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-2">
                <div><strong>{iss.item_name}</strong> ({iss.quantity}) • {iss.full_name} ({iss.register_number}) • Issued: {iss.issue_date}</div>
                {iss.status === 'Issued' ? (
                  <button onClick={() => returnEquipment(iss.id)} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Mark Returned</button>
                ) : <StatusBadge status={iss.status} />}
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={sportModal} onClose={() => setSportModal(false)} title="Add Sports Discipline" maxWidth="max-w-md">
        <form onSubmit={addSportDiscipline} className="space-y-3 text-xs">
          <div><label className="font-semibold">Sport Name *</label><input required placeholder="e.g. Table Tennis / Kabaddi" value={sportForm.name} onChange={(e) => setSportForm({ ...sportForm, name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Category</label><select value={sportForm.category} onChange={(e) => setSportForm({ ...sportForm, category: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Outdoor</option><option>Indoor</option><option>Court</option><option>Track & Field</option></select></div>
            <div><label className="font-semibold">Coach Name</label><input value={sportForm.coach_name} onChange={(e) => setSportForm({ ...sportForm, coach_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div><label className="font-semibold">Venue</label><input value={sportForm.venue} onChange={(e) => setSportForm({ ...sportForm, venue: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Add Sport Discipline</button>
        </form>
      </Modal>

      <Modal open={teamModal} onClose={() => setTeamModal(false)} title="Create Sports Team" maxWidth="max-w-md">
        <form onSubmit={createTeam} className="space-y-3 text-xs">
          <div><label className="font-semibold">Sport</label><select value={teamForm.sport_id} onChange={(e) => setTeamForm({ ...teamForm, sport_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{data.sports.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className="font-semibold">Team Name *</label><input required value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Captain (Optional)</label><StudentSearchPicker students={students} value={teamForm.captain_student_id} onChange={(val) => setTeamForm({ ...teamForm, captain_student_id: val })} placeholder="Type captain name or register no..." /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Create Team</button>
        </form>
      </Modal>

      <Modal open={playerModal} onClose={() => { setPlayerModal(false); setPlayerForm((p) => ({ ...p, student_id: '' })); }} title="Add Student Athlete to Team" maxWidth="max-w-md">
        <form onSubmit={addPlayer} className="space-y-3 text-xs">
          <div><label className="font-semibold">Team</label><select value={playerForm.team_id} onChange={(e) => setPlayerForm({ ...playerForm, team_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{data.teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.sport_name})</option>)}</select></div>
          <div><label className="font-semibold">Search & Select Student *</label><StudentSearchPicker required students={students} value={playerForm.student_id} onChange={(val) => setPlayerForm({ ...playerForm, student_id: val })} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Position</label><input value={playerForm.position} onChange={(e) => setPlayerForm({ ...playerForm, position: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Jersey No</label><input type="number" value={playerForm.jersey_number} onChange={(e) => setPlayerForm({ ...playerForm, jersey_number: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Add Athlete</button>
        </form>
      </Modal>

      <Modal open={tournModal} onClose={() => { setTournModal(false); setEditingTournId(null); }} title={editingTournId ? 'Update Tournament Result' : 'Add Tournament & Achievement'} maxWidth="max-w-md">
        <form onSubmit={saveTournament} className="space-y-3 text-xs">
          <div><label className="font-semibold">Sport</label><select disabled={Boolean(editingTournId)} value={tournForm.sport_id} onChange={(e) => setTournForm({ ...tournForm, sport_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{data.sports.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className="font-semibold">Tournament Title *</label><input required value={tournForm.title} onChange={(e) => setTournForm({ ...tournForm, title: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Match Date *</label><input type="date" required value={tournForm.match_date} onChange={(e) => setTournForm({ ...tournForm, match_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Venue *</label><input required value={tournForm.venue} onChange={(e) => setTournForm({ ...tournForm, venue: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Opponent</label><input value={tournForm.opponent} onChange={(e) => setTournForm({ ...tournForm, opponent: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Result</label><select value={tournForm.result} onChange={(e) => setTournForm({ ...tournForm, result: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Upcoming</option><option>Won</option><option>Runner-Up</option><option>Lost</option></select></div>
          </div>
          <div><label className="font-semibold">Achievement</label><input placeholder="e.g. Gold Medal / Zone Winners" value={tournForm.achievement} onChange={(e) => setTournForm({ ...tournForm, achievement: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingTournId ? 'Update Result' : 'Save Tournament'}</button>
        </form>
      </Modal>

      <Modal open={equipModal} onClose={() => setEquipModal(false)} title="Add Sports Equipment" maxWidth="max-w-md">
        <form onSubmit={addEquipment} className="space-y-3 text-xs">
          <div><label className="font-semibold">Sport</label><select value={equipForm.sport_id} onChange={(e) => setEquipForm({ ...equipForm, sport_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{data.sports.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className="font-semibold">Item Name *</label><input required placeholder="e.g. Yonex Badminton Racket" value={equipForm.item_name} onChange={(e) => setEquipForm({ ...equipForm, item_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Quantity</label><input type="number" min="1" value={equipForm.quantity} onChange={(e) => setEquipForm({ ...equipForm, quantity: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Condition</label><select value={equipForm.condition_status} onChange={(e) => setEquipForm({ ...equipForm, condition_status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Excellent</option><option>Good</option><option>Fair</option></select></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Add Equipment</button>
        </form>
      </Modal>

      <Modal open={issueModal} onClose={() => { setIssueModal(false); setIssueForm((p) => ({ ...p, student_id: '' })); }} title="Issue Sports Equipment" maxWidth="max-w-md">
        <form onSubmit={issueEquipment} className="space-y-3 text-xs">
          <div><label className="font-semibold">Equipment</label><select value={issueForm.equipment_id} onChange={(e) => setIssueForm({ ...issueForm, equipment_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{data.equipment.map((eq) => <option key={eq.id} value={eq.id}>{eq.item_name} ({eq.available_quantity} avail)</option>)}</select></div>
          <div><label className="font-semibold">Search & Select Student *</label><StudentSearchPicker required students={students} value={issueForm.student_id} onChange={(val) => setIssueForm({ ...issueForm, student_id: val })} /></div>
          <div><label className="font-semibold">Quantity</label><input type="number" min="1" value={issueForm.quantity} onChange={(e) => setIssueForm({ ...issueForm, quantity: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-emerald-600 text-white font-semibold">Issue Equipment</button>
        </form>
      </Modal>
    </div>
  );
}
