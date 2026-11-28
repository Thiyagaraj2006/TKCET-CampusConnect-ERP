import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle, Edit2, Megaphone, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { localDateOffset } from '../utils/dates';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader } from '../components/UI';

const emptyEvent = {
  title: '', category: 'Technical', description: '', event_date: localDateOffset(7),
  start_time: '10:00', venue: 'Main Auditorium', audience: 'All',
};
const emptyAnn = { title: '', category: 'Academic', description: '', audience: 'All' };

export default function EventsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const canPost = !['Student', 'Parent'].includes(user?.role);
  const canManageItem = (ownerUserId) => user?.role === 'Admin' || user?.is_institution_leader || ownerUserId === user?.id;

  const [data, setData] = useState({ events: [], announcements: [] });
  const [loading, setLoading] = useState(true);

  const [evModal, setEvModal] = useState(false);
  const [editingEvId, setEditingEvId] = useState(null);
  const [evForm, setEvForm] = useState(emptyEvent);

  const [annModal, setAnnModal] = useState(false);
  const [editingAnnId, setEditingAnnId] = useState(null);
  const [annForm, setAnnForm] = useState(emptyAnn);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setData(await apiFetch('/events'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const registerEvent = async (id) => {
    try {
      await apiFetch(`/events/${id}/register`, { method: 'POST' });
      toast.success('Registered for event!');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const unregisterEvent = async (id) => {
    try {
      await apiFetch(`/events/${id}/register`, { method: 'DELETE' });
      toast.success('Event registration cancelled');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openEvCreate = () => {
    setEditingEvId(null);
    setEvForm(emptyEvent);
    setEvModal(true);
  };

  const openEvEdit = (ev) => {
    setEditingEvId(ev.id);
    setEvForm({
      title: ev.title || '',
      category: ev.category || 'Technical',
      description: ev.description || '',
      event_date: ev.event_date || localDateOffset(7),
      start_time: ev.start_time || '10:00',
      venue: ev.venue || 'Main Auditorium',
      audience: ev.audience || 'All',
    });
    setEvModal(true);
  };

  const saveEvent = async (e) => {
    e.preventDefault();
    try {
      if (editingEvId) {
        await apiFetch(`/events/events/${editingEvId}`, { method: 'PUT', body: evForm });
        toast.success('Event updated');
      } else {
        await apiFetch('/events/events', { method: 'POST', body: evForm });
        toast.success('Event published');
      }
      setEditingEvId(null);
      setEvForm(emptyEvent);
      setEvModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const openAnnCreate = () => {
    setEditingAnnId(null);
    setAnnForm(emptyAnn);
    setAnnModal(true);
  };

  const openAnnEdit = (a) => {
    setEditingAnnId(a.id);
    setAnnForm({
      title: a.title || '',
      category: a.category || 'Academic',
      description: a.description || '',
      audience: a.audience || 'All',
    });
    setAnnModal(true);
  };

  const saveAnnouncement = async (e) => {
    e.preventDefault();
    try {
      if (editingAnnId) {
        await apiFetch(`/events/announcements/${editingAnnId}`, { method: 'PUT', body: annForm });
        toast.success('Announcement updated');
      } else {
        await apiFetch('/events/announcements', { method: 'POST', body: annForm });
        toast.success('Announcement published');
      }
      setEditingAnnId(null);
      setAnnForm(emptyAnn);
      setAnnModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const endpoint = deleteTarget.type === 'event'
        ? `/events/events/${deleteTarget.id}`
        : `/events/announcements/${deleteTarget.id}`;
      await apiFetch(endpoint, { method: 'DELETE' });
      toast.success(deleteTarget.type === 'event' ? 'Event deleted' : 'Announcement removed');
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
        title="Events & Announcements"
        subtitle="Campus notices, academic circulars, fests, workshops, and student registrations"
        actions={canPost && (
          <div className="flex gap-2">
            <button onClick={openAnnCreate} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold"><Plus className="w-4 h-4" />Post Notice</button>
            <button onClick={openEvCreate} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"><Plus className="w-4 h-4" />Create Event</button>
          </div>
        )}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2"><Calendar className="w-4 h-4 text-blue-700" />Campus Events Calendar</h3>
          {data.events.map((ev) => (
            <div key={ev.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold text-[10px]">{ev.category} • {ev.audience}</span>
                  <h4 className="font-bold text-sm text-slate-900 mt-1">{ev.title}</h4>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-semibold text-blue-700">{ev.event_date} • {ev.start_time}</span>
                  {canManageItem(ev.created_by) && (
                    <>
                      <button onClick={() => openEvEdit(ev)} className="p-1 rounded-lg hover:bg-blue-100 text-blue-700" title="Edit Event"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setDeleteTarget({ type: 'event', id: ev.id, title: 'Delete Event', message: `Delete event "${ev.title}"? Registered participants will be removed.` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Delete Event"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  )}
                </div>
              </div>
              <p className="text-slate-600">{ev.description}</p>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200/60">
                <span className="text-slate-500">Venue: <strong>{ev.venue}</strong> • {ev.registered_count} registered</span>
                {ev.is_registered ? (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-bold"><CheckCircle className="w-3.5 h-3.5" />Registered</span>
                    <button onClick={() => unregisterEvent(ev.id)} className="px-2 py-0.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 font-medium">Cancel</button>
                  </div>
                ) : (
                  <button onClick={() => registerEvent(ev.id)} className="px-3 py-1 rounded-lg bg-[#0F294A] text-white font-semibold">Register</button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2"><Megaphone className="w-4 h-4 text-amber-600" />Official Announcements & Circulars</h3>
          {data.announcements.map((a) => (
            <div key={a.id} className="p-4 rounded-xl bg-sky-50/50 border border-sky-100 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded bg-white border border-sky-200 text-sky-800 font-semibold text-[10px]">{a.category} • {a.audience}</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500">{a.publish_date}</span>
                  {canManageItem(a.published_by) && (
                    <>
                      <button onClick={() => openAnnEdit(a)} className="p-1 rounded-lg hover:bg-sky-100 text-blue-700" title="Edit Announcement"><Edit2 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setDeleteTarget({ type: 'announcement', id: a.id, title: 'Delete Announcement', message: `Remove official announcement "${a.title}"?` })} className="p-1 rounded-lg hover:bg-rose-100 text-rose-600" title="Delete Announcement"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  )}
                </div>
              </div>
              <h4 className="font-bold text-sm text-slate-900">{a.title}</h4>
              <p className="text-slate-700">{a.description}</p>
            </div>
          ))}
        </div>
      </div>

      <Modal open={evModal} onClose={() => setEvModal(false)} title={editingEvId ? 'Edit Campus Event' : 'Create Campus Event'} maxWidth="max-w-md">
        <form onSubmit={saveEvent} className="space-y-3 text-xs">
          <div><label className="font-semibold">Title *</label><input required value={evForm.title} onChange={(e) => setEvForm({ ...evForm, title: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Category</label><select value={evForm.category} onChange={(e) => setEvForm({ ...evForm, category: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Technical</option><option>Cultural</option><option>Sports</option><option>Seminar</option><option>Workshop</option></select></div>
            <div><label className="font-semibold">Audience</label><select value={evForm.audience} onChange={(e) => setEvForm({ ...evForm, audience: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>All</option><option>Student</option><option>Faculty</option><option>Staff</option></select></div>
            <div><label className="font-semibold">Event Date *</label><input type="date" required value={evForm.event_date} onChange={(e) => setEvForm({ ...evForm, event_date: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Start Time</label><input value={evForm.start_time} onChange={(e) => setEvForm({ ...evForm, start_time: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <div><label className="font-semibold">Venue *</label><input required value={evForm.venue} onChange={(e) => setEvForm({ ...evForm, venue: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Description *</label><textarea required rows="3" value={evForm.description} onChange={(e) => setEvForm({ ...evForm, description: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingEvId ? 'Save Event Changes' : 'Publish Event'}</button>
        </form>
      </Modal>

      <Modal open={annModal} onClose={() => setAnnModal(false)} title={editingAnnId ? 'Edit Announcement' : 'Publish Announcement'} maxWidth="max-w-md">
        <form onSubmit={saveAnnouncement} className="space-y-3 text-xs">
          <div><label className="font-semibold">Title *</label><input required value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Category</label><select value={annForm.category} onChange={(e) => setAnnForm({ ...annForm, category: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>Academic</option><option>Exam Notice</option><option>Holiday</option><option>Placement</option><option>General</option></select></div>
            <div><label className="font-semibold">Audience</label><select value={annForm.audience} onChange={(e) => setAnnForm({ ...annForm, audience: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option>All</option><option>Student</option><option>Faculty</option><option>Staff</option></select></div>
          </div>
          <div><label className="font-semibold">Notice Details *</label><textarea required rows="3" value={annForm.description} onChange={(e) => setAnnForm({ ...annForm, description: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingAnnId ? 'Save Announcement Changes' : 'Publish Announcement'}</button>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title={deleteTarget?.title || 'Confirm Deletion'}
        message={deleteTarget?.message || ''}
        loading={deleting}
      />
    </div>
  );
}
