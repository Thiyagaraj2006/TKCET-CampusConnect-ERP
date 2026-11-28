import React, { useEffect, useState } from 'react';
import { X, Loader2, Search } from 'lucide-react';

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ title, value, subtitle, icon: Icon, accent = 'blue' }) {
  const tones = {
    blue: 'bg-blue-50 text-blue-700',
    sky: 'bg-sky-50 text-sky-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    indigo: 'bg-indigo-50 text-indigo-700',
    rose: 'bg-rose-50 text-rose-700',
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">{value}</p>
          {subtitle && <p className="text-xs text-slate-500 mt-1">{subtitle}</p>}
        </div>
        {Icon && (
          <div className={`p-3 rounded-xl ${tones[accent] || tones.blue}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusBadge({ status }) {
  const s = String(status || '').toLowerCase();
  let cls = 'bg-slate-100 text-slate-700';
  if (['active', 'paid', 'present', 'approved', 'admitted', 'pass', 'issued', 'resolved', 'selected', 'offer accepted', 'evaluated', 'available', 'open'].includes(s)) {
    cls = 'bg-emerald-100 text-emerald-800';
  } else if (['pending', 'pending approval', 'pending hod', 'pending principal', 'partial', 'under review', 'late', 'shortlisted', 'interview', 'in progress', 'submitted', 'applied', 'upcoming'].includes(s)) {
    cls = 'bg-amber-100 text-amber-800';
  } else if (['absent', 'overdue', 'rejected', 'fail', 'suspended', 'discontinued', 'lost', 'revoked', 'full'].includes(s)) {
    cls = 'bg-rose-100 text-rose-800';
  } else if (['graduated', 'fee paid', 'returned'].includes(s)) {
    cls = 'bg-sky-100 text-sky-800';
  }
  return <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${cls}`}>{status}</span>;
}

export function Modal({ open, onClose, title, children, maxWidth = 'max-w-2xl' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div className={`bg-white rounded-2xl shadow-xl border border-slate-200 w-full ${maxWidth} max-h-[90vh] flex flex-col`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
          <button type="button" aria-label="Close dialog" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title = 'Confirm Deletion',
  message,
  confirmLabel = 'Delete',
  confirmTone = 'danger',
  loading = false,
}) {
  const toneClass = confirmTone === 'danger'
    ? 'bg-rose-600 hover:bg-rose-700 text-white'
    : 'bg-[#0F294A] hover:bg-[#173a66] text-white';

  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-5 text-sm text-slate-600">
        <p>{message}</p>
        <div className="flex justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2 rounded-xl font-semibold transition disabled:opacity-50 ${toneClass}`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function LoadingSpinner({ label = 'Loading data...' }) {
  return (
    <div className="flex items-center justify-center py-16 text-slate-500 gap-2.5">
      <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export function EmptyState({ title = 'No records found', subtitle = 'Try adjusting your filters or create a new record.' }) {
  return (
    <div className="text-center py-12 px-4 bg-white rounded-2xl border border-dashed border-slate-300">
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
    </div>
  );
}

/** Searchable type-to-select student picker with no preselected default. */
export function StudentSearchPicker({ students, value, onChange, placeholder = 'Type student name or register no...', required = false }) {
  const [query, setQuery] = useState('');
  const selected = students.find((s) => String(s.id) === String(value));
  const trimmed = query.trim().toLowerCase();
  const matches = trimmed
    ? students.filter(
        (s) =>
          s.full_name?.toLowerCase().includes(trimmed) ||
          s.register_number?.toLowerCase().includes(trimmed) ||
          s.department_code?.toLowerCase().includes(trimmed)
      ).slice(0, 8)
    : [];

  return (
    <div className="space-y-1.5">
      {selected ? (
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-xs">
          <span>
            <strong>{selected.register_number}</strong> • {selected.full_name} ({selected.department_code})
          </span>
          <button
            type="button"
            onClick={() => { onChange(''); setQuery(''); }}
            className="text-rose-600 font-semibold hover:underline"
          >
            Change
          </button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              required={required && !value}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:border-[#0F294A] outline-none"
            />
          </div>
          {trimmed && (
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-sm">
              {matches.length === 0 ? (
                <div className="p-2.5 text-[11px] text-slate-500">No students match "{query}"</div>
              ) : matches.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => { onChange(s.id); setQuery(''); }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 text-xs flex items-center justify-between"
                >
                  <span><strong>{s.register_number}</strong> — {s.full_name}</span>
                  <span className="text-[11px] text-slate-500">{s.department_code} • Sem {s.semester_number}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Searchable type-to-select user picker (for Student/Faculty/Staff accounts keyed by user_id). */
export function UserSearchPicker({ users = [], value, onChange, placeholder = 'Type name, register no, or employee ID...', required = false }) {
  const [query, setQuery] = useState('');
  const selected = users.find((u) => String(u.user_id) === String(value));
  const trimmed = query.trim().toLowerCase();
  const matches = trimmed
    ? users.filter(
        (u) =>
          u.full_name?.toLowerCase().includes(trimmed) ||
          u.username?.toLowerCase().includes(trimmed) ||
          u.register_number?.toLowerCase().includes(trimmed) ||
          u.employee_id?.toLowerCase().includes(trimmed)
      ).slice(0, 8)
    : [];

  return (
    <div className="space-y-1.5">
      {selected ? (
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-xs">
          <span>
            <strong>{selected.register_number || selected.employee_id || selected.username}</strong> • {selected.full_name} ({selected.role_name})
          </span>
          <button
            type="button"
            onClick={() => { onChange('', null); setQuery(''); }}
            className="text-rose-600 font-semibold hover:underline"
          >
            Change
          </button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              required={required && !value}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:border-[#0F294A] outline-none"
            />
          </div>
          {trimmed && (
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-sm">
              {matches.length === 0 ? (
                <div className="p-2.5 text-[11px] text-slate-500">No matching users found for "{query}"</div>
              ) : matches.map((u) => (
                <button
                  key={u.user_id}
                  type="button"
                  onClick={() => { onChange(u.user_id, u); setQuery(''); }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 text-xs flex items-center justify-between"
                >
                  <span><strong>{u.register_number || u.employee_id || u.username}</strong> — {u.full_name}</span>
                  <span className="text-[11px] text-slate-500">{u.role_name}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Shared server-pagination bar used across Student, Fee, Library, and Attendance tables. */
export function Pagination({ page = 1, total = 0, limit = 25, onPageChange }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return null;
  return (
    <div className="px-4 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50/40">
      <span>
        Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} total records)
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 hover:bg-slate-50"
        >
          Prev
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 hover:bg-slate-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}
