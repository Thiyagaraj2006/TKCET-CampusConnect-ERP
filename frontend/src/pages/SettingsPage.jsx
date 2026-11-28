import React, { useEffect, useState } from 'react';
import { Download, KeyRound, Shield } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { isAdminOrCaoUser } from '../utils/roles';
import { LoadingSpinner, PageHeader, StatusBadge } from '../components/UI';

export default function SettingsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = isAdminOrCaoUser(user);
  const isPureAdmin = user?.role === 'Admin';

  const [data, setData] = useState({ settings: {}, users: [], roles: [], permissions: [], rolePermissions: [], designationPermissions: [], auditLogs: [] });
  const [selectedRbacProfile, setSelectedRbacProfile] = useState('finance_controller');
  const [settingsForm, setSettingsForm] = useState({});
  const [passForm, setPassForm] = useState({ currentPassword: '', newPassword: '' });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/settings');
      setData(res);
      setSettingsForm(res.settings || {});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/settings/college', { method: 'PUT', body: settingsForm });
      toast.success('System & college rules updated');
      load();
    } catch (err) { toast.error(err.message); }
  };

  const toggleUser = async (id) => {
    await apiFetch(`/settings/users/${id}/toggle`, { method: 'PATCH' });
    toast.success('User status updated');
    load();
  };

  const resetUserPass = async (id) => {
    await apiFetch(`/settings/users/${id}/reset-password`, { method: 'POST', body: { newPassword: 'Campus@123' } });
    toast.success('Password reset to Campus@123');
  };

  const changeMyPassword = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/auth/change-password', { method: 'POST', body: passForm });
      toast.success('Your password has been changed');
      setPassForm({ currentPassword: '', newPassword: '' });
    } catch (err) { toast.error(err.message); }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Administration & Security Settings"
        subtitle="College profile, academic rules, RBAC user management, audit logs, and backups"
        actions={isAdmin && (
          <div className="flex flex-wrap gap-2">
            {isPureAdmin && (
              <button onClick={() => downloadWithAuth('/settings/backup/sqlite', 'campusconnect-snapshot.sqlite').catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                <Download className="w-4 h-4" /> SQLite Snapshot (.sqlite)
              </button>
            )}
            <button onClick={() => downloadWithAuth('/settings/backup', 'campusconnect-backup.json').catch((err) => toast.error(err.message))} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">
              <Download className="w-4 h-4" /> Full JSON Backup
            </button>
          </div>
        )}
      />

      {/* Personal Security Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm max-w-xl">
        <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 mb-3"><KeyRound className="w-4 h-4 text-blue-700" />Change My Password</h3>
        <form onSubmit={changeMyPassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <input type="password" required placeholder="Current password" value={passForm.currentPassword} onChange={(e) => setPassForm({ ...passForm, currentPassword: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
          <input type="password" required minLength="8" placeholder="New password (min 8, letters & digits)" value={passForm.newPassword} onChange={(e) => setPassForm({ ...passForm, newPassword: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300" />
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Update Password</button>
        </form>
      </div>

      {isAdmin && (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="font-bold text-sm text-slate-900 mb-4">College Profile & Institutional Rules</h3>
            <form onSubmit={saveSettings} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div><label className="font-semibold">College Name</label><input value={settingsForm.college_name || ''} onChange={(e) => setSettingsForm({ ...settingsForm, college_name: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
              <div><label className="font-semibold">Email</label><input value={settingsForm.email || ''} onChange={(e) => setSettingsForm({ ...settingsForm, email: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
              <div><label className="font-semibold">Phone</label><input value={settingsForm.phone || ''} onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
              <div><label className="font-semibold">Min Attendance (%)</label><input type="number" step="0.5" value={settingsForm.attendance_min_percentage || 75} onChange={(e) => setSettingsForm({ ...settingsForm, attendance_min_percentage: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
              <div><label className="font-semibold">Library Fine / Day (INR)</label><input type="number" value={settingsForm.library_fine_per_day || 5} onChange={(e) => setSettingsForm({ ...settingsForm, library_fine_per_day: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
              <div><label className="font-semibold">Payroll Tax (%)</label><input type="number" step="0.5" value={settingsForm.tax_percentage || 10} onChange={(e) => setSettingsForm({ ...settingsForm, tax_percentage: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
              <div className="sm:col-span-3 flex justify-end"><button type="submit" className="px-5 py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Save Configuration</button></div>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 mb-3"><Shield className="w-4 h-4 text-blue-700" />User Accounts & Role-Based Access Control</h3>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-2.5">Username</th><th className="p-2.5">Name</th><th className="p-2.5">Role</th><th className="p-2.5">Status</th><th className="p-2.5 text-right">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.users?.slice(0, 20).map((u) => (
                  <tr key={u.id}>
                    <td className="p-2.5 font-semibold">{u.username}</td>
                    <td className="p-2.5">{u.full_name}</td>
                    <td className="p-2.5">{u.role_name}{u.staff_designation ? ` (${u.staff_designation})` : ''}</td>
                    <td className="p-2.5"><StatusBadge status={u.is_active ? 'Active' : 'Suspended'} /></td>
                    <td className="p-2.5 text-right space-x-1">
                      <button onClick={() => toggleUser(u.id)} className="px-2.5 py-1 rounded-lg border border-slate-200 font-semibold">{u.is_active ? 'Deactivate' : 'Activate'}</button>
                      <button onClick={() => resetUserPass(u.id)} className="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-semibold">Reset Pass</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isPureAdmin && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-slate-900">DB-Backed Designation Permission Profiles</h3>
              <select value={selectedRbacProfile} onChange={(e) => setSelectedRbacProfile(e.target.value)} className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs">
                {(data.designationKeys?.length ? data.designationKeys : Array.from(new Set((data.designationPermissions || []).map((d) => d.designation_key)))).map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs">
              {(data.permissions || []).map((perm) => {
                const enabled = (data.designationPermissions || []).some((dp) => dp.designation_key === selectedRbacProfile && dp.permission_id === perm.id);
                return (
                  <label key={perm.id} className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer ${enabled ? 'bg-sky-50 border-sky-200 text-sky-900 font-semibold' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => apiFetch('/settings/rbac', { method: 'PUT', body: { targetType: 'designation', targetId: selectedRbacProfile, permissionId: perm.id, enabled: e.target.checked } }).then(() => { toast.success('Permission updated'); load(); }).catch((err) => toast.error(err.message))}
                    />
                    <span className="truncate" title={perm.description}>{perm.code}</span>
                  </label>
                );
              })}
            </div>
          </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm overflow-x-auto">
            <h3 className="font-bold text-sm text-slate-900 mb-3">System Audit Logs</h3>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-2.5">Time</th><th className="p-2.5">User</th><th className="p-2.5">Action</th><th className="p-2.5">Module</th><th className="p-2.5">Details</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.auditLogs?.slice(0, 20).map((log) => (
                  <tr key={log.id}><td className="p-2.5 text-slate-500">{log.created_at}</td><td className="p-2.5 font-semibold">{log.username}</td><td className="p-2.5 font-bold text-[#0F294A]">{log.action}</td><td className="p-2.5">{log.module}</td><td className="p-2.5">{log.details}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
