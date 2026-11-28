import React, { useEffect, useState } from 'react';
import { Building2, Clock, Edit2, Home, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, StatCard, StatusBadge, StudentSearchPicker } from '../components/UI';

const emptyHostel = { name: '', hostel_type: 'Boys', building_code: '', total_floors: 3, monthly_fee: 4500 };
const emptyRoom = { hostel_id: '', room_number: '', floor: 1, capacity: 2, room_type: 'Double', status: 'Available' };
const emptyAlloc = { student_id: '', room_id: '', bed_number: 'B1', fee_status: 'Paid', status: 'Active' };
const emptyLog = { student_id: '', hostel_id: '', log_type: 'Out', remarks: '' };

export default function HostelPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user?.role === 'Student';
  const canManage = user?.role === 'Admin' || user?.is_institution_leader || (user?.role === 'Staff' && /hostel|welfare/i.test(user?.staff_designation || ''));

  const [data, setData] = useState({ hostels: [], rooms: [], allocations: [], complaints: [], logs: [] });
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [hostelModal, setHostelModal] = useState(false);
  const [editingHostelId, setEditingHostelId] = useState(null);
  const [hostelForm, setHostelForm] = useState(emptyHostel);

  const [roomModal, setRoomModal] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState(null);
  const [roomForm, setRoomForm] = useState(emptyRoom);

  const [allocModal, setAllocModal] = useState(false);
  const [editingAlloc, setEditingAlloc] = useState(null);
  const [allocForm, setAllocForm] = useState(emptyAlloc);

  const [compModal, setCompModal] = useState(false);
  const [compForm, setCompForm] = useState({ hostel_id: 1, category: 'Maintenance', description: '' });

  const [logModal, setLogModal] = useState(false);
  const [logForm, setLogForm] = useState(emptyLog);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/hostel/overview');
      setData(res);
      if (canManage && students.length === 0) {
        const stuRes = await apiFetch('/students?limit=500');
        setStudents(stuRes.data || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const totalRooms = data.rooms.length;
  const totalCap = data.rooms.reduce((a, r) => a + r.capacity, 0);
  const occupiedBeds = data.rooms.reduce((a, r) => a + r.occupied_beds, 0);

  const openHostelCreate = () => {
    setEditingHostelId(null);
    setHostelForm(emptyHostel);
    setHostelModal(true);
  };

  const openHostelEdit = (h) => {
    setEditingHostelId(h.id);
    setHostelForm({
      name: h.name || '',
      hostel_type: h.hostel_type || 'Boys',
      building_code: h.building_code || '',
      total_floors: h.total_floors ?? 3,
      monthly_fee: h.monthly_fee ?? 4500,
    });
    setHostelModal(true);
  };

  const saveHostel = async (e) => {
    e.preventDefault();
    try {
      if (editingHostelId) {
        await apiFetch(`/hostel/hostels/${editingHostelId}`, { method: 'PUT', body: hostelForm });
        toast.success('Hostel block updated');
      } else {
        await apiFetch('/hostel/hostels', { method: 'POST', body: hostelForm });
        toast.success('Hostel block created');
      }
      setEditingHostelId(null);
      setHostelForm(emptyHostel);
      setHostelModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openRoomCreate = () => {
    setEditingRoomId(null);
    setRoomForm({ ...emptyRoom, hostel_id: data.hostels?.[0]?.id ? String(data.hostels[0].id) : '' });
    setRoomModal(true);
  };

  const openRoomEdit = (r) => {
    setEditingRoomId(r.id);
    setRoomForm({
      hostel_id: String(r.hostel_id || ''),
      room_number: r.room_number || '',
      floor: r.floor ?? 1,
      capacity: r.capacity ?? 2,
      room_type: r.room_type || 'Double',
      status: r.status || 'Available',
    });
    setRoomModal(true);
  };

  const saveRoom = async (e) => {
    e.preventDefault();
    try {
      if (editingRoomId) {
        await apiFetch(`/hostel/rooms/${editingRoomId}`, { method: 'PUT', body: roomForm });
        toast.success('Room updated');
      } else {
        await apiFetch('/hostel/rooms', { method: 'POST', body: roomForm });
        toast.success('Room added');
      }
      setEditingRoomId(null);
      setRoomForm(emptyRoom);
      setRoomModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openAllocCreate = () => {
    setEditingAlloc(null);
    setAllocForm(emptyAlloc);
    setAllocModal(true);
  };

  const openAllocEdit = (a) => {
    setEditingAlloc(a);
    setAllocForm({
      student_id: String(a.student_id || ''),
      room_id: String(a.room_id || ''),
      bed_number: a.bed_number || 'B1',
      fee_status: a.fee_status || 'Paid',
      status: a.status || 'Active',
    });
    setAllocModal(true);
  };

  const saveAllocation = async (e) => {
    e.preventDefault();
    if (!editingAlloc && !allocForm.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      if (editingAlloc) {
        await apiFetch(`/hostel/allocations/${editingAlloc.id}`, {
          method: 'PUT',
          body: {
            room_id: allocForm.room_id,
            bed_number: allocForm.bed_number,
            fee_status: allocForm.fee_status,
            status: allocForm.status,
          },
        });
        toast.success('Hostel allotment updated');
      } else {
        await apiFetch('/hostel/allocate', { method: 'POST', body: allocForm });
        toast.success('Hostel bed allocated');
      }
      setEditingAlloc(null);
      setAllocForm(emptyAlloc);
      setAllocModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const submitComplaint = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/hostel/complaints', { method: 'POST', body: compForm });
      toast.success('Maintenance request submitted');
      setCompForm({ hostel_id: data.hostels?.[0]?.id || 1, category: 'Maintenance', description: '' });
      setCompModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const updateComplaintStatus = async (id, status) => {
    try {
      await apiFetch(`/hostel/complaints/${id}`, { method: 'PATCH', body: { status } });
      toast.success(`Complaint marked ${status}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const saveLog = async (e) => {
    e.preventDefault();
    if (!logForm.student_id) {
      toast.error('Please search and select a student first');
      return;
    }
    try {
      await apiFetch('/hostel/logs', { method: 'POST', body: logForm });
      toast.success('Gate log recorded');
      setLogForm({ ...emptyLog, hostel_id: data.hostels?.[0]?.id ? String(data.hostels[0].id) : '' });
      setLogModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const endpointMap = {
        hostel: `/hostel/hostels/${deleteTarget.id}`,
        room: `/hostel/rooms/${deleteTarget.id}`,
        allocation: `/hostel/allocations/${deleteTarget.id}`,
        complaint: `/hostel/complaints/${deleteTarget.id}`,
        log: `/hostel/logs/${deleteTarget.id}`,
      };
      await apiFetch(endpointMap[deleteTarget.type], { method: 'DELETE' });
      toast.success(`${deleteTarget.kind} removed`);
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Hostel Management"
        subtitle="Manage boys' & girls' hostels, rooms, bed allotments, complaints, and entry/exit logs"
        actions={
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setCompModal(true)} className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">Report Issue</button>
            {canManage && (
              <>
                <button onClick={() => { setLogForm({ ...emptyLog, hostel_id: data.hostels?.[0]?.id ? String(data.hostels[0].id) : '' }); setLogModal(true); }} className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">Record Gate Log</button>
                <button onClick={openRoomCreate} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold"><Plus className="w-4 h-4" />Add Room</button>
                <button onClick={openHostelCreate} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"><Plus className="w-4 h-4" />Add Hostel</button>
                <button onClick={openAllocCreate} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"><Plus className="w-4 h-4" />Allot Room</button>
              </>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Total Rooms" value={totalRooms} subtitle={`${data.hostels.length} hostel blocks`} icon={Home} accent="blue" />
        <StatCard title="Occupied Beds" value={`${occupiedBeds} / ${totalCap}`} icon={Home} accent="emerald" />
        <StatCard title="Vacant Beds" value={Math.max(0, totalCap - occupiedBeds)} icon={Home} accent="sky" />
      </div>

      {/* Hostel Blocks */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 mb-3"><Building2 className="w-4 h-4 text-blue-700" />Hostel Blocks</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {data.hostels.map((h) => (
            <div key={h.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-[#0F294A]">{h.name}</div>
                  <div className="text-slate-500">{h.hostel_type} • Block {h.building_code} • {h.total_floors} floors</div>
                </div>
                {canManage && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => openHostelEdit(h)} className="p-1 rounded-lg hover:bg-blue-100 text-blue-700" title="Edit Hostel"><Edit2 className="w-3.5 h-3.5" /></button>
                    <button onClick={() => setDeleteTarget({ type: 'hostel', kind: 'Hostel block', id: h.id, message: `Delete hostel block "${h.name}"? Linked empty rooms will also be removed.` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Delete Hostel"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between pt-1 text-slate-700 tabular-nums">
                <span>{h.occupied_beds || 0}/{h.total_capacity || 0} beds ({h.total_rooms || 0} rooms)</span>
                <span className="font-semibold text-emerald-700">₹{Number(h.monthly_fee || 0).toLocaleString('en-IN')}/mo</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-sm text-slate-900 mb-3">Rooms & Occupancy</h3>
          <div className="space-y-2 text-xs">
            {data.rooms.map((r) => (
              <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div><strong>{r.hostel_name}</strong> — Room {r.room_number} ({r.room_type} • Floor {r.floor})</div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="tabular-nums">{r.occupied_beds}/{r.capacity} beds</span>
                  <StatusBadge status={r.status} />
                  {canManage && (
                    <>
                      <button onClick={() => openRoomEdit(r)} className="p-1 rounded-lg hover:bg-blue-100 text-blue-700" title="Edit Room"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setDeleteTarget({ type: 'room', kind: 'Hostel room', id: r.id, message: `Delete Room ${r.room_number} in ${r.hostel_name}?` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Delete Room"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-sm text-slate-900 mb-3">Room Allotments</h3>
          <div className="space-y-2 text-xs">
            {data.allocations.map((a) => (
              <div key={a.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <strong>{a.full_name}</strong> ({a.register_number})
                  <div className="text-slate-500">{a.hostel_name} • Room {a.room_number} Bed {a.bed_number} • Fee: {a.fee_status}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <StatusBadge status={a.status} />
                  {canManage && (
                    <>
                      <button onClick={() => openAllocEdit(a)} className="p-1 rounded-lg hover:bg-blue-100 text-blue-700" title="Edit / Vacate Allotment"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setDeleteTarget({ type: 'allocation', kind: 'Allocation', id: a.id, message: `Remove allotment record for ${a.full_name} (Room ${a.room_number})?` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Remove Allotment"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-sm text-slate-900 mb-3">Hostel Maintenance & Complaints</h3>
          <div className="space-y-2 text-xs">
            {data.complaints.map((c) => (
              <div key={c.id} className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div><strong>{c.category}</strong> — {c.description} <span className="text-slate-500">({c.full_name} • {c.hostel_name})</span></div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={c.status} />
                  {canManage && (
                    <select value={c.status} onChange={(e) => updateComplaintStatus(c.id, e.target.value)} className="px-2 py-1 rounded-lg border border-slate-300">
                      <option>Open</option><option>In Progress</option><option>Resolved</option>
                    </select>
                  )}
                  {(canManage || (isStudent && c.status === 'Open')) && (
                    <button onClick={() => setDeleteTarget({ type: 'complaint', kind: 'Complaint', id: c.id, message: `Remove complaint "${c.category}"?` })} className="p-1 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete Complaint"><Trash2 className="w-3.5 h-3.5" /></button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 mb-3"><Clock className="w-4 h-4 text-sky-600" />Gate Entry / Exit Logs</h3>
          <div className="space-y-2 text-xs">
            {data.logs?.length ? data.logs.map((l) => (
              <div key={l.id} className="p-3 rounded-xl bg-sky-50/40 border border-sky-100 flex items-center justify-between gap-2">
                <div>
                  <strong>{l.full_name}</strong> ({l.register_number}) — <span className="text-slate-600">{l.hostel_name}</span>
                  <div className="text-slate-500">{l.log_time}{l.remarks ? ` • ${l.remarks}` : ''}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <StatusBadge status={l.log_type} />
                  {canManage && (
                    <button onClick={() => setDeleteTarget({ type: 'log', kind: 'Gate log', id: l.id, message: `Delete gate log for ${l.full_name}?` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Delete Log"><Trash2 className="w-3.5 h-3.5" /></button>
                  )}
                </div>
              </div>
            )) : <p className="text-slate-500 py-2">No gate logs recorded yet.</p>}
          </div>
        </div>
      </div>

      {/* Modals */}
      <Modal open={hostelModal} onClose={() => setHostelModal(false)} title={editingHostelId ? 'Edit Hostel Block' : 'Add Hostel Block'} maxWidth="max-w-md">
        <form onSubmit={saveHostel} className="space-y-3 text-xs">
          <div><label className="font-semibold">Hostel Name *</label><input required value={hostelForm.name} onChange={(e) => setHostelForm({ ...hostelForm, name: e.target.value })} placeholder="Engineering Hostel C" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Hostel Type *</label><select value={hostelForm.hostel_type} onChange={(e) => setHostelForm({ ...hostelForm, hostel_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Boys</option><option>Girls</option></select></div>
            <div><label className="font-semibold">Building Code *</label><input required value={hostelForm.building_code} onChange={(e) => setHostelForm({ ...hostelForm, building_code: e.target.value })} placeholder="HC" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Total Floors</label><input type="number" min="1" value={hostelForm.total_floors} onChange={(e) => setHostelForm({ ...hostelForm, total_floors: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Monthly Fee (₹)</label><input type="number" min="0" value={hostelForm.monthly_fee} onChange={(e) => setHostelForm({ ...hostelForm, monthly_fee: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingHostelId ? 'Save Hostel Changes' : 'Create Hostel Block'}</button>
        </form>
      </Modal>

      <Modal open={roomModal} onClose={() => setRoomModal(false)} title={editingRoomId ? 'Edit Hostel Room' : 'Add Hostel Room'} maxWidth="max-w-md">
        <form onSubmit={saveRoom} className="space-y-3 text-xs">
          <div><label className="font-semibold">Hostel Block *</label><select required value={roomForm.hostel_id} onChange={(e) => setRoomForm({ ...roomForm, hostel_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Hostel</option>{data.hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Room Number *</label><input required value={roomForm.room_number} onChange={(e) => setRoomForm({ ...roomForm, room_number: e.target.value })} placeholder="A-104" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Room Type</label><select value={roomForm.room_type} onChange={(e) => setRoomForm({ ...roomForm, room_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Single</option><option>Double</option><option>Triple</option><option>Dormitory</option></select></div>
            <div><label className="font-semibold">Floor</label><input type="number" min="0" value={roomForm.floor} onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Bed Capacity</label><input type="number" min="1" value={roomForm.capacity} onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          {editingRoomId && (
            <div><label className="font-semibold">Room Status</label><select value={roomForm.status} onChange={(e) => setRoomForm({ ...roomForm, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Available</option><option>Full</option><option>Maintenance</option></select></div>
          )}
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingRoomId ? 'Save Room Changes' : 'Add Room'}</button>
        </form>
      </Modal>

      <Modal open={allocModal} onClose={() => setAllocModal(false)} title={editingAlloc ? `Edit Allotment — ${editingAlloc.full_name}` : 'Allot Hostel Room'} maxWidth="max-w-md">
        <form onSubmit={saveAllocation} className="space-y-3 text-xs">
          {!editingAlloc && (
            <div>
              <label className="font-semibold block mb-1">Student *</label>
              <StudentSearchPicker
                students={students}
                value={allocForm.student_id}
                onChange={(sid) => setAllocForm({ ...allocForm, student_id: sid })}
                placeholder="Type student name or register no..."
                required
              />
            </div>
          )}
          <div>
            <label className="font-semibold">Room *</label>
            <select required value={allocForm.room_id} onChange={(e) => setAllocForm({ ...allocForm, room_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">
              <option value="">Select Room</option>
              {data.rooms
                .filter((r) => r.occupied_beds < r.capacity || String(r.id) === String(allocForm.room_id))
                .map((r) => <option key={r.id} value={r.id}>{r.hostel_name} - {r.room_number} ({r.occupied_beds}/{r.capacity})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Bed Number</label><input value={allocForm.bed_number} onChange={(e) => setAllocForm({ ...allocForm, bed_number: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Fee Status</label><select value={allocForm.fee_status} onChange={(e) => setAllocForm({ ...allocForm, fee_status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Paid</option><option>Pending</option></select></div>
          </div>
          {editingAlloc && (
            <div><label className="font-semibold">Allocation Status</label><select value={allocForm.status} onChange={(e) => setAllocForm({ ...allocForm, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Active</option><option>Vacated</option><option>Applied</option></select></div>
          )}
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingAlloc ? 'Save Allotment Changes' : 'Allocate Bed'}</button>
        </form>
      </Modal>

      <Modal open={compModal} onClose={() => setCompModal(false)} title="Submit Hostel Maintenance Request" maxWidth="max-w-md">
        <form onSubmit={submitComplaint} className="space-y-3 text-xs">
          <div><label className="font-semibold">Hostel</label><select value={compForm.hostel_id} onChange={(e) => setCompForm({ ...compForm, hostel_id: Number(e.target.value) })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300">{data.hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
          <div><label className="font-semibold">Category</label><input required value={compForm.category} onChange={(e) => setCompForm({ ...compForm, category: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Description</label><textarea required rows="3" value={compForm.description} onChange={(e) => setCompForm({ ...compForm, description: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Submit Request</button>
        </form>
      </Modal>

      <Modal open={logModal} onClose={() => setLogModal(false)} title="Record Gate Entry / Exit Log" maxWidth="max-w-md">
        <form onSubmit={saveLog} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold block mb-1">Student *</label>
            <StudentSearchPicker
              students={students}
              value={logForm.student_id}
              onChange={(sid) => setLogForm({ ...logForm, student_id: sid })}
              placeholder="Type student name or register no..."
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Hostel *</label><select required value={logForm.hostel_id} onChange={(e) => setLogForm({ ...logForm, hostel_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Hostel</option>{data.hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
            <div><label className="font-semibold">Log Type</label><select value={logForm.log_type} onChange={(e) => setLogForm({ ...logForm, log_type: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Out</option><option>In</option><option>Attendance</option></select></div>
          </div>
          <div><label className="font-semibold">Remarks</label><input value={logForm.remarks} onChange={(e) => setLogForm({ ...logForm, remarks: e.target.value })} placeholder="Weekend home visit / Evening check-in" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Gate Log</button>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={deleteTarget ? `Remove ${deleteTarget.kind}` : 'Confirm Deletion'}
        message={deleteTarget?.message || ''}
        loading={deleting}
      />
    </div>
  );
}
