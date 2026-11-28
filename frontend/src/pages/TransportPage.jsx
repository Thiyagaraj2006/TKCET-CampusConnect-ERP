import React, { useEffect, useState } from 'react';
import { Bus, Edit2, MapPin, Plus, Trash2, Users } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, StatusBadge, UserSearchPicker } from '../components/UI';

const emptyBus = {
  bus_number: '', vehicle_number: '', vehicle_type: 'Standard Bus', capacity: 50,
  driver_name: '', driver_phone: '', driver_license: '', insurance_expiry: '',
  last_maintenance_date: '', maintenance_notes: '', status: 'Active',
};
const emptyRoute = {
  route_number: '', route_name: '', bus_id: '', start_point: '',
  end_point: '', departure_time: '07:30', monthly_fee: 1800,
};
const emptyStop = { route_id: '', stop_name: '', stop_order: 1, pickup_time: '07:45', drop_time: '17:15' };
const emptyAssign = { route_id: '', stop_id: '', user_id: '', assignee_type: 'Student', fee_status: 'Paid', status: 'Active' };

export default function TransportPage() {
  const { user } = useAuth();
  const toast = useToast();
  const canManage = user?.role === 'Admin' || user?.is_institution_leader || (user?.role === 'Staff' && /transport/i.test(user?.staff_designation || ''));

  const [data, setData] = useState({ buses: [], routes: [], stops: [], assignments: [], deptStudents: [], campus_label: '' });
  const [passengers, setPassengers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [busModal, setBusModal] = useState(false);
  const [editingBusId, setEditingBusId] = useState(null);
  const [busForm, setBusForm] = useState(emptyBus);

  const [routeModal, setRouteModal] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState(null);
  const [routeForm, setRouteForm] = useState(emptyRoute);

  const [stopModal, setStopModal] = useState(false);
  const [editingStopId, setEditingStopId] = useState(null);
  const [stopForm, setStopForm] = useState(emptyStop);

  const [assignModal, setAssignModal] = useState(false);
  const [editingAssign, setEditingAssign] = useState(null);
  const [assignForm, setAssignForm] = useState(emptyAssign);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [trRes, pRes] = await Promise.all([
        apiFetch('/transport/overview'),
        canManage && passengers.length === 0 ? apiFetch('/transport/passengers') : Promise.resolve(null),
      ]);
      setData(trRes);
      if (pRes?.data) setPassengers(pRes.data);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openBusCreate = () => {
    setEditingBusId(null);
    setBusForm(emptyBus);
    setBusModal(true);
  };

  const openBusEdit = (b) => {
    setEditingBusId(b.id);
    setBusForm({
      bus_number: b.bus_number || '',
      vehicle_number: b.vehicle_number || '',
      vehicle_type: b.vehicle_type || 'Standard Bus',
      capacity: b.capacity || 50,
      driver_name: b.driver_name || '',
      driver_phone: b.driver_phone || '',
      driver_license: b.driver_license || '',
      insurance_expiry: b.insurance_expiry || '',
      last_maintenance_date: b.last_maintenance_date || '',
      maintenance_notes: b.maintenance_notes || '',
      status: b.status || 'Active',
    });
    setBusModal(true);
  };

  const saveBus = async (e) => {
    e.preventDefault();
    try {
      if (editingBusId) {
        await apiFetch(`/transport/buses/${editingBusId}`, { method: 'PUT', body: busForm });
        toast.success('Bus updated');
      } else {
        await apiFetch('/transport/buses', { method: 'POST', body: busForm });
        toast.success('Bus registered');
      }
      setBusForm(emptyBus);
      setEditingBusId(null);
      setBusModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openRouteCreate = () => {
    setEditingRouteId(null);
    setRouteForm({ ...emptyRoute, end_point: data.campus_label || '' });
    setRouteModal(true);
  };

  const openRouteEdit = (r) => {
    setEditingRouteId(r.id);
    setRouteForm({
      route_number: r.route_number || '',
      route_name: r.route_name || '',
      bus_id: r.bus_id ? String(r.bus_id) : '',
      start_point: r.start_point || '',
      end_point: r.end_point || data.campus_label || '',
      departure_time: r.departure_time || '07:30',
      monthly_fee: r.monthly_fee ?? 1800,
    });
    setRouteModal(true);
  };

  const saveRoute = async (e) => {
    e.preventDefault();
    try {
      if (editingRouteId) {
        await apiFetch(`/transport/routes/${editingRouteId}`, { method: 'PUT', body: routeForm });
        toast.success('Route updated');
      } else {
        await apiFetch('/transport/routes', { method: 'POST', body: routeForm });
        toast.success('Route created');
      }
      setRouteForm(emptyRoute);
      setEditingRouteId(null);
      setRouteModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openStopCreate = () => {
    setEditingStopId(null);
    setStopForm(emptyStop);
    setStopModal(true);
  };

  const openStopEdit = (s) => {
    setEditingStopId(s.id);
    setStopForm({
      route_id: String(s.route_id),
      stop_name: s.stop_name || '',
      stop_order: s.stop_order || 1,
      pickup_time: s.pickup_time || '07:45',
      drop_time: s.drop_time || '17:15',
    });
    setStopModal(true);
  };

  const saveStop = async (e) => {
    e.preventDefault();
    try {
      if (editingStopId) {
        await apiFetch(`/transport/stops/${editingStopId}`, { method: 'PUT', body: stopForm });
        toast.success('Pickup stop updated');
      } else {
        await apiFetch('/transport/stops', { method: 'POST', body: stopForm });
        toast.success('Pickup stop added');
      }
      setStopForm(emptyStop);
      setEditingStopId(null);
      setStopModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openAssignCreate = () => {
    setEditingAssign(null);
    setAssignForm(emptyAssign);
    setAssignModal(true);
  };

  const openAssignEdit = (a) => {
    setEditingAssign(a);
    setAssignForm({
      route_id: String(a.route_id || ''),
      stop_id: String(a.stop_id || ''),
      user_id: String(a.user_id || ''),
      assignee_type: a.assignee_type || 'Student',
      fee_status: a.fee_status || 'Paid',
      status: a.status || 'Active',
    });
    setAssignModal(true);
  };

  const saveAssignment = async (e) => {
    e.preventDefault();
    if (!editingAssign && !assignForm.user_id) {
      toast.error('Please search and select a student or staff passenger first');
      return;
    }
    try {
      if (editingAssign) {
        await apiFetch(`/transport/assignments/${editingAssign.id}`, {
          method: 'PUT',
          body: {
            route_id: assignForm.route_id,
            stop_id: assignForm.stop_id,
            fee_status: assignForm.fee_status,
            status: assignForm.status,
          },
        });
        toast.success('Transport pass updated');
      } else {
        await apiFetch('/transport/assign', { method: 'POST', body: assignForm });
        toast.success('Transport pass assigned');
      }
      setAssignForm(emptyAssign);
      setEditingAssign(null);
      setAssignModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const endpointMap = {
        bus: `/transport/buses/${deleteTarget.id}`,
        route: `/transport/routes/${deleteTarget.id}`,
        stop: `/transport/stops/${deleteTarget.id}`,
        assignment: `/transport/assignments/${deleteTarget.id}`,
      };
      await apiFetch(endpointMap[deleteTarget.type], { method: 'DELETE' });
      toast.success(`${deleteTarget.kind} deleted`);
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
        title="Transport Management"
        subtitle="College buses, routes, pickup stops, and department-wise student transport roster"
        actions={canManage && (
          <div className="flex flex-wrap gap-2">
            <button onClick={openAssignCreate} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> Assign Pass
            </button>
            <button onClick={openStopCreate} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> Add Stop
            </button>
            <button onClick={openRouteCreate} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> Add Route
            </button>
            <button onClick={openBusCreate} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
              <Plus className="w-4 h-4" /> Add Bus
            </button>
          </div>
        )}
      />

      {user?.role !== 'Student' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 mb-3">
            <Users className="w-4 h-4 text-blue-700" />
            Students Availing Transport {user?.department_code ? `(${user.department_code} Department)` : ''}
          </h3>
          {data.deptStudents?.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No students currently availing transport in this department.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr><th className="p-2.5">Register No</th><th className="p-2.5">Student Name</th><th className="p-2.5">Dept / Sem</th><th className="p-2.5">Route & Bus</th><th className="p-2.5">Stop & Pickup</th><th className="p-2.5">Fee Status</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.deptStudents?.map((st) => (
                    <tr key={st.id}>
                      <td className="p-2.5 font-bold text-[#0F294A]">{st.register_number}</td>
                      <td className="p-2.5 font-semibold">{st.full_name}</td>
                      <td className="p-2.5">{st.department_code} • Sem {st.semester_number}</td>
                      <td className="p-2.5">{st.route_number} ({st.bus_number || 'Unassigned'})</td>
                      <td className="p-2.5">{st.stop_name || 'N/A'} {st.pickup_time ? `(${st.pickup_time})` : ''}</td>
                      <td className="p-2.5"><StatusBadge status={st.fee_status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="font-bold text-sm text-slate-900 mb-3">Routes & Stops</h3>
          <div className="space-y-3 text-xs">
            {data.routes.map((r) => (
              <div key={r.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-[#0F294A] flex items-center gap-1.5"><Bus className="w-4 h-4" />{r.route_number}: {r.route_name}</div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-emerald-700 tabular-nums">₹{Number(r.monthly_fee).toLocaleString('en-IN')}/mo</span>
                    {canManage && (
                      <>
                        <button onClick={() => openRouteEdit(r)} className="p-1 rounded-lg hover:bg-blue-100 text-blue-700" title="Edit Route"><Edit2 className="w-3.5 h-3.5" /></button>
                        <button onClick={() => setDeleteTarget({ type: 'route', kind: 'Route', id: r.id, message: `Delete route ${r.route_number} (${r.route_name}) along with its stops and passes?` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Delete Route"><Trash2 className="w-3.5 h-3.5" /></button>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-slate-600">
                  {r.start_point} → {r.end_point} • Bus: {r.bus_number || 'Unassigned'} {r.vehicle_number ? `(${r.vehicle_number})` : ''} • Departs: {r.departure_time}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {data.stops.filter((s) => s.route_id === r.id).map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                      <MapPin className="w-3 h-3 text-blue-600" /> {s.stop_name} ({s.pickup_time})
                      {canManage && (
                        <span className="inline-flex items-center gap-0.5 ml-1 pl-1 border-l border-slate-200">
                          <button onClick={() => openStopEdit(s)} className="text-blue-700 hover:text-blue-900" title="Edit Stop"><Edit2 className="w-3 h-3" /></button>
                          <button onClick={() => setDeleteTarget({ type: 'stop', kind: 'Pickup stop', id: s.id, message: `Delete pickup stop "${s.stop_name}"?` })} className="text-rose-600 hover:text-rose-800" title="Delete Stop"><Trash2 className="w-3 h-3" /></button>
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-slate-900">Fleet & Maintenance Status</h3>
          <div className="space-y-2 text-xs">
            {data.buses.map((b) => (
              <div key={b.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{b.bus_number} • {b.vehicle_number} <span className="font-normal text-slate-500">({b.capacity} seats)</span></div>
                  <div className="text-slate-500">Driver: {b.driver_name} ({b.driver_phone}) • Ins. Exp: {b.insurance_expiry || 'N/A'}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={b.status} />
                  {canManage && (
                    <>
                      <button onClick={() => openBusEdit(b)} className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700" title="Edit Bus"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setDeleteTarget({ type: 'bus', kind: 'Bus', id: b.id, message: `Delete bus ${b.bus_number} (${b.vehicle_number})? Linked routes will be unassigned.` })} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600" title="Delete Bus"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          <h3 className="font-bold text-sm text-slate-900 pt-2">All Assigned Transport Passes</h3>
          <div className="space-y-2 text-xs">
            {data.assignments.map((a) => (
              <div key={a.id} className="p-3 rounded-xl bg-sky-50/60 border border-sky-100 flex items-center justify-between gap-2">
                <div>
                  <strong>{a.full_name}</strong> ({a.assignee_type})
                  <div className="text-slate-600">{a.route_number} • Stop: {a.stop_name || 'N/A'} {a.pickup_time ? `(${a.pickup_time})` : ''}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={a.fee_status} />
                  {a.status !== 'Active' && <StatusBadge status={a.status} />}
                  {canManage && (
                    <>
                      <button onClick={() => openAssignEdit(a)} className="p-1.5 rounded-lg hover:bg-blue-100 text-blue-700" title="Edit Pass"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setDeleteTarget({ type: 'assignment', kind: 'Transport pass', id: a.id, message: `Remove transport pass for ${a.full_name}?` })} className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600" title="Remove Pass"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Modal open={busModal} onClose={() => setBusModal(false)} title={editingBusId ? 'Edit College Bus' : 'Register College Bus'} maxWidth="max-w-md">
        <form onSubmit={saveBus} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Bus Number *</label><input required value={busForm.bus_number} onChange={(e) => setBusForm({ ...busForm, bus_number: e.target.value })} placeholder="TKCET-03" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Vehicle Number *</label><input required value={busForm.vehicle_number} onChange={(e) => setBusForm({ ...busForm, vehicle_number: e.target.value })} placeholder="TN-09-TK-1003" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Driver Name *</label><input required value={busForm.driver_name} onChange={(e) => setBusForm({ ...busForm, driver_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Driver Phone *</label><input required value={busForm.driver_phone} onChange={(e) => setBusForm({ ...busForm, driver_phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Capacity (Seats)</label><input type="number" min="1" value={busForm.capacity} onChange={(e) => setBusForm({ ...busForm, capacity: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Status</label><select value={busForm.status} onChange={(e) => setBusForm({ ...busForm, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Active</option><option>Maintenance</option><option>Inactive</option></select></div>
            <div><label className="font-semibold">Insurance Expiry</label><input type="date" value={busForm.insurance_expiry} onChange={(e) => setBusForm({ ...busForm, insurance_expiry: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Last Maintenance</label><input type="date" value={busForm.last_maintenance_date} onChange={(e) => setBusForm({ ...busForm, last_maintenance_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingBusId ? 'Save Bus Changes' : 'Register Bus'}</button>
        </form>
      </Modal>

      <Modal open={routeModal} onClose={() => setRouteModal(false)} title={editingRouteId ? 'Edit Transport Route' : 'Add Transport Route'} maxWidth="max-w-md">
        <form onSubmit={saveRoute} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Route Number *</label><input required value={routeForm.route_number} onChange={(e) => setRouteForm({ ...routeForm, route_number: e.target.value })} placeholder="R-04" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Assigned Bus</label><select value={routeForm.bus_id} onChange={(e) => setRouteForm({ ...routeForm, bus_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Unassigned</option>{data.buses.map((b) => <option key={b.id} value={b.id}>{b.bus_number}</option>)}</select></div>
          </div>
          <div><label className="font-semibold">Route Name *</label><input required value={routeForm.route_name} onChange={(e) => setRouteForm({ ...routeForm, route_name: e.target.value })} placeholder="Tambaram - Campus Express" className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Start Point *</label><input required value={routeForm.start_point} onChange={(e) => setRouteForm({ ...routeForm, start_point: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">End Point *</label><input required value={routeForm.end_point} onChange={(e) => setRouteForm({ ...routeForm, end_point: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Departure Time *</label><input required value={routeForm.departure_time} onChange={(e) => setRouteForm({ ...routeForm, departure_time: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Monthly Fee (₹)</label><input type="number" min="0" value={routeForm.monthly_fee} onChange={(e) => setRouteForm({ ...routeForm, monthly_fee: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingRouteId ? 'Save Route Changes' : 'Create Route'}</button>
        </form>
      </Modal>

      <Modal open={stopModal} onClose={() => setStopModal(false)} title={editingStopId ? 'Edit Bus Pickup Stop' : 'Add Bus Pickup Stop'} maxWidth="max-w-md">
        <form onSubmit={saveStop} className="space-y-3 text-xs">
          <div><label className="font-semibold">Route *</label><select required value={stopForm.route_id} onChange={(e) => setStopForm({ ...stopForm, route_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Route</option>{data.routes.map((r) => <option key={r.id} value={r.id}>{r.route_number} - {r.route_name}</option>)}</select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Stop Name *</label><input required value={stopForm.stop_name} onChange={(e) => setStopForm({ ...stopForm, stop_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Stop Order</label><input type="number" min="1" value={stopForm.stop_order} onChange={(e) => setStopForm({ ...stopForm, stop_order: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Pickup Time *</label><input required value={stopForm.pickup_time} onChange={(e) => setStopForm({ ...stopForm, pickup_time: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Drop Time *</label><input required value={stopForm.drop_time} onChange={(e) => setStopForm({ ...stopForm, drop_time: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingStopId ? 'Save Stop Changes' : 'Save Stop'}</button>
        </form>
      </Modal>

      <Modal open={assignModal} onClose={() => setAssignModal(false)} title={editingAssign ? `Edit Transport Pass — ${editingAssign.full_name}` : 'Assign Transport Pass'} maxWidth="max-w-md">
        <form onSubmit={saveAssignment} className="space-y-3 text-xs">
          {!editingAssign && (
            <div>
              <label className="font-semibold block mb-1">Passenger (Student / Staff) *</label>
              <UserSearchPicker
                users={passengers}
                value={assignForm.user_id}
                onChange={(uid, uObj) => setAssignForm({
                  ...assignForm,
                  user_id: uid,
                  assignee_type: uObj?.role_name === 'Student' ? 'Student' : 'Staff',
                })}
                placeholder="Type name, register no, or employee ID..."
                required
              />
            </div>
          )}
          <div><label className="font-semibold">Route *</label><select required value={assignForm.route_id} onChange={(e) => setAssignForm({ ...assignForm, route_id: e.target.value, stop_id: '' })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Route</option>{data.routes.map((r) => <option key={r.id} value={r.id}>{r.route_number} - {r.route_name}</option>)}</select></div>
          <div><label className="font-semibold">Pickup Stop</label><select value={assignForm.stop_id} onChange={(e) => setAssignForm({ ...assignForm, stop_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Stop</option>{data.stops.filter((s) => String(s.route_id) === String(assignForm.route_id)).map((s) => <option key={s.id} value={s.id}>{s.stop_name} ({s.pickup_time})</option>)}</select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Fee Status</label><select value={assignForm.fee_status} onChange={(e) => setAssignForm({ ...assignForm, fee_status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Paid</option><option>Pending</option></select></div>
            {editingAssign && (
              <div><label className="font-semibold">Pass Status</label><select value={assignForm.status} onChange={(e) => setAssignForm({ ...assignForm, status: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Active</option><option>Inactive</option></select></div>
            )}
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingAssign ? 'Save Pass Changes' : 'Assign Bus Pass'}</button>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={deleteTarget ? `Delete ${deleteTarget.kind}` : 'Confirm Deletion'}
        message={deleteTarget?.message || ''}
        loading={deleting}
      />
    </div>
  );
}
