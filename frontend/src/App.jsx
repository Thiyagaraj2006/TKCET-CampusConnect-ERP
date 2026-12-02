import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { DepartmentProvider } from './context/DepartmentContext';
import { ToastProvider } from './context/ToastContext';
import { useAuth, useToast } from './context/hooks';
import { ROUTE_ACCESS_BY_PATH } from './config/navigation';
import { hasModuleAccess } from './utils/roles';
import { apiFetch } from './services/api';
import { LoadingSpinner } from './components/UI';
import AppLayout from './components/AppLayout';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const StudentsPage = lazy(() => import('./pages/StudentsPage'));
const AdmissionsPage = lazy(() => import('./pages/AdmissionsPage'));
const StaffPage = lazy(() => import('./pages/StaffPage'));
const DepartmentsPage = lazy(() => import('./pages/DepartmentsPage'));
const CoursesSubjectsPage = lazy(() => import('./pages/CoursesSubjectsPage'));
const TimetablePage = lazy(() => import('./pages/TimetablePage'));
const AttendancePage = lazy(() => import('./pages/AttendancePage'));
const AssignmentsPage = lazy(() => import('./pages/AssignmentsPage'));
const FeesPage = lazy(() => import('./pages/FeesPage'));
const ProcurementPage = lazy(() => import('./pages/ProcurementPage'));
const ExamsPage = lazy(() => import('./pages/ExamsPage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const HostelPage = lazy(() => import('./pages/HostelPage'));
const TransportPage = lazy(() => import('./pages/TransportPage'));
const SportsPage = lazy(() => import('./pages/SportsPage'));
const EventsPage = lazy(() => import('./pages/EventsPage'));
const PlacementsPage = lazy(() => import('./pages/PlacementsPage'));
const PayrollPage = lazy(() => import('./pages/PayrollPage'));
const CertificatesPage = lazy(() => import('./pages/CertificatesPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage'));
const DeanPortalPage = lazy(() => import('./pages/DeanPortalPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function ForcePasswordChangeScreen() {
  const { user, setUser, logout } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.newPassword !== form.confirmPassword) {
      toast.error('New password and confirmation do not match');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: { currentPassword: form.currentPassword, newPassword: form.newPassword },
      });
      toast.success('Password updated! Continuing to your portal.');
      setUser((prev) => ({ ...prev, must_change_password: false }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-6 space-y-4">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">Security Action Required</span>
          <h2 className="text-lg font-bold text-slate-900 mt-2">Change Temporary Password</h2>
          <p className="text-xs text-slate-600 mt-1">
            Signed in as <strong>{user?.full_name}</strong> ({user?.username}). You must replace your temporary password before opening ERP modules.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold">Current / Temporary Password *</label>
            <input type="password" required value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold">New Password (min 8 chars, letters + numbers) *</label>
            <input type="password" required minLength="8" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div>
            <label className="font-semibold">Confirm New Password *</label>
            <input type="password" required minLength="8" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2">
            <button type="button" onClick={logout} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold">Logout</button>
            <button type="submit" disabled={submitting} className="px-5 py-2 rounded-xl bg-[#0F294A] text-white font-semibold disabled:opacity-50">
              {submitting ? 'Updating...' : 'Save New Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center"><LoadingSpinner label="Restoring session..." /></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.must_change_password) return <ForcePasswordChangeScreen />;
  return children;
}

function RoleRoute({ routeKey, children }) {
  const { user } = useAuth();
  const rule = ROUTE_ACCESS_BY_PATH[routeKey];
  if (rule && !hasModuleAccess(user, rule)) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-lg mx-auto mt-10">
        <h2 className="text-lg font-bold text-rose-800">Module Access Restricted</h2>
        <p className="text-xs text-slate-600 mt-2">
          Your role ({user?.role}{user?.staff_designation ? ` • ${user.staff_designation}` : ''}) does not have permission to open this module.
        </p>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <DepartmentProvider>
          <BrowserRouter>
            <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><LoadingSpinner label="Loading module..." /></div>}>
              <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/apply" element={<AdmissionsPage publicMode />} />
              <Route path="/" element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="dashboard" element={<DashboardPage />} />
                <Route path="dean-portal" element={<RoleRoute routeKey="dean-portal"><DeanPortalPage /></RoleRoute>} />
                <Route path="students" element={<RoleRoute routeKey="students"><StudentsPage /></RoleRoute>} />
                <Route path="admissions" element={<RoleRoute routeKey="admissions"><AdmissionsPage /></RoleRoute>} />
                <Route path="staff" element={<RoleRoute routeKey="staff"><StaffPage /></RoleRoute>} />
                <Route path="departments" element={<RoleRoute routeKey="departments"><DepartmentsPage /></RoleRoute>} />
                <Route path="courses" element={<RoleRoute routeKey="courses"><CoursesSubjectsPage /></RoleRoute>} />
                <Route path="timetable" element={<RoleRoute routeKey="timetable"><TimetablePage /></RoleRoute>} />
                <Route path="attendance" element={<RoleRoute routeKey="attendance"><AttendancePage /></RoleRoute>} />
                <Route path="assignments" element={<RoleRoute routeKey="assignments"><AssignmentsPage /></RoleRoute>} />
                <Route path="fees" element={<RoleRoute routeKey="fees"><FeesPage /></RoleRoute>} />
                <Route path="procurement" element={<RoleRoute routeKey="procurement"><ProcurementPage /></RoleRoute>} />
                <Route path="exams" element={<RoleRoute routeKey="exams"><ExamsPage /></RoleRoute>} />
                <Route path="library" element={<RoleRoute routeKey="library"><LibraryPage /></RoleRoute>} />
                <Route path="hostel" element={<RoleRoute routeKey="hostel"><HostelPage /></RoleRoute>} />
                <Route path="transport" element={<RoleRoute routeKey="transport"><TransportPage /></RoleRoute>} />
                <Route path="sports" element={<RoleRoute routeKey="sports"><SportsPage /></RoleRoute>} />
                <Route path="events" element={<RoleRoute routeKey="events"><EventsPage /></RoleRoute>} />
                <Route path="placements" element={<RoleRoute routeKey="placements"><PlacementsPage /></RoleRoute>} />
                <Route path="payroll" element={<RoleRoute routeKey="payroll"><PayrollPage /></RoleRoute>} />
                <Route path="certificates" element={<RoleRoute routeKey="certificates"><CertificatesPage /></RoleRoute>} />
                <Route path="reports" element={<RoleRoute routeKey="reports"><ReportsPage /></RoleRoute>} />
                <Route path="audit-logs" element={<RoleRoute routeKey="audit-logs"><AuditLogsPage /></RoleRoute>} />
                <Route path="settings" element={<RoleRoute routeKey="settings"><SettingsPage /></RoleRoute>} />
              </Route>
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </DepartmentProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
