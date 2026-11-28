import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight, BookOpen, Bus, CreditCard, Home, Library,
  Users, Wallet, AlertTriangle, ClipboardList, Building2
} from 'lucide-react';
import { getOperationalStaffKey } from '../utils/roles';
import { PageHeader, StatCard, StatusBadge } from './UI';

const formatInr = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

function buildRoleConfig(key, ops) {
  const configs = {
    finance: {
      subtitle: 'Tuition fee collections, pending balances, overdue accounts, and recent receipts',
      primaryLinks: [
        { label: 'Collect Fee', to: '/fees', icon: CreditCard, primary: true },
        { label: 'Payroll', to: '/payroll', icon: Wallet },
        { label: 'Finance Reports', to: '/reports', icon: ClipboardList },
      ],
      cards: [
        { title: 'Total Collected', value: formatInr(ops.totalCollected), subtitle: `Expected: ${formatInr(ops.totalExpected)}`, icon: CreditCard, accent: 'emerald' },
        { title: 'Pending Balances', value: formatInr(ops.pendingFees), subtitle: 'Across active fee accounts', icon: Wallet, accent: 'amber' },
        { title: 'Overdue Accounts', value: ops.overdueAccounts, subtitle: `Overdue: ${formatInr(ops.overdueAmount)}`, icon: AlertTriangle, accent: 'rose' },
        { title: 'Collected Today', value: formatInr(ops.todayCollected), subtitle: `${ops.todayCount} receipt(s) today`, icon: CreditCard, accent: 'blue' },
      ],
      tableTitle: 'Recent Fee Payments',
      viewAllTo: '/fees',
      columns: ['Receipt', 'Student', 'Method', 'Amount'],
      rows: (ops.recentPayments || []).map((p) => ({
        key: p.id,
        cells: [
          <span className="font-bold text-[#0F294A]">{p.receipt_number}</span>,
          <span>{p.student_name} <span className="text-slate-400">({p.register_number})</span></span>,
          <span className="text-slate-600">{p.payment_method}</span>,
          <span className="font-bold text-emerald-700 tabular-nums">{formatInr(p.amount)}</span>,
        ],
      })),
    },
    library: {
      subtitle: 'Library catalog holdings, active circulation, due-date tracking, and overdue returns',
      primaryLinks: [
        { label: 'Issue / Return Books', to: '/library', icon: Library, primary: true },
        { label: 'Library Reports', to: '/reports', icon: ClipboardList },
      ],
      cards: [
        { title: 'Total Catalog', value: ops.totalBooks, subtitle: 'Total copies in holdings', icon: Library, accent: 'blue' },
        { title: 'Available Copies', value: ops.availableBooks, subtitle: 'Ready for circulation', icon: BookOpen, accent: 'emerald' },
        { title: 'Currently Issued', value: ops.issuedBooks, subtitle: 'Active borrower checkouts', icon: Users, accent: 'sky' },
        { title: 'Overdue Books', value: ops.overdueBooks, subtitle: 'Requires follow-up return', icon: AlertTriangle, accent: 'rose' },
      ],
      tableTitle: 'Recent Book Circulation',
      viewAllTo: '/library',
      columns: ['Book', 'Borrower', 'Due Date', 'Status'],
      rows: (ops.recentTransactions || []).map((t) => ({
        key: t.id,
        cells: [
          <div><div className="font-semibold text-slate-800">{t.book_title}</div><div className="text-[11px] text-slate-400">{t.book_code}</div></div>,
          <span>{t.borrower_name}</span>,
          <span className="text-slate-600">{t.due_date}</span>,
          <StatusBadge status={t.status} />,
        ],
      })),
    },
    hostel: {
      subtitle: 'Hostel block bed occupancy, room inventory, resident allocation, and open complaints',
      primaryLinks: [
        { label: 'Manage Hostels & Rooms', to: '/hostel', icon: Home, primary: true },
        { label: 'Student Directory', to: '/students', icon: Users },
      ],
      cards: [
        { title: 'Hostel Blocks', value: ops.totalHostels, subtitle: `${ops.totalRooms} total rooms`, icon: Building2, accent: 'blue' },
        { title: 'Occupied Beds', value: `${ops.occupiedBeds}/${ops.totalBeds}`, subtitle: `${ops.totalBeds ? Math.round((ops.occupiedBeds / ops.totalBeds) * 100) : 0}% occupancy`, icon: Home, accent: 'emerald' },
        { title: 'Vacant Beds', value: Math.max(0, (ops.totalBeds || 0) - (ops.occupiedBeds || 0)), subtitle: 'Ready for allotment', icon: Users, accent: 'sky' },
        { title: 'Open Complaints', value: ops.openComplaints, subtitle: 'Pending resolution', icon: AlertTriangle, accent: 'amber' },
      ],
      tableTitle: 'Hostel Block Occupancy',
      viewAllTo: '/hostel',
      columns: ['Hostel', 'Type', 'Rooms', 'Beds Occupied'],
      rows: (ops.breakdown || []).map((h) => ({
        key: h.id,
        cells: [
          <span className="font-semibold text-slate-800">{h.name}</span>,
          <span>{h.hostel_type}</span>,
          <span className="tabular-nums">{h.room_count}</span>,
          <span className="font-bold text-[#0F294A] tabular-nums">{h.occupied_beds} / {h.total_beds}</span>,
        ],
      })),
    },
    transport: {
      subtitle: 'Campus fleet readiness, bus route assignments, stop schedules, and rider utilization',
      primaryLinks: [
        { label: 'Manage Fleet & Routes', to: '/transport', icon: Bus, primary: true },
        { label: 'Events & Notices', to: '/events', icon: ClipboardList },
      ],
      cards: [
        { title: 'Campus Buses', value: ops.activeBuses, subtitle: `${ops.totalBuses} total fleet vehicles`, icon: Bus, accent: 'blue' },
        { title: 'Active Routes', value: ops.totalRoutes, subtitle: 'Scheduled daily corridors', icon: Building2, accent: 'sky' },
        { title: 'Assigned Riders', value: ops.activeRiders, subtitle: 'Active student & staff passes', icon: Users, accent: 'emerald' },
        { title: 'Total Fleet Seats', value: ops.totalCapacity, subtitle: `${Math.max(0, (ops.totalCapacity || 0) - (ops.activeRiders || 0))} seats available`, icon: Home, accent: 'amber' },
      ],
      tableTitle: 'Route Capacity Overview',
      viewAllTo: '/transport',
      columns: ['Route', 'Bus', 'Departure', 'Riders'],
      rows: (ops.routeBreakdown || []).map((r) => ({
        key: r.id,
        cells: [
          <div><div className="font-semibold text-slate-800">{r.route_number} — {r.route_name}</div></div>,
          <span>{r.bus_number || 'Unassigned'}</span>,
          <span className="text-slate-600">{r.departure_time}</span>,
          <span className="font-bold text-[#0F294A] tabular-nums">{r.rider_count} / {r.capacity}</span>,
        ],
      })),
    },
  };
  return configs[key];
}

export default function OperationalStaffDashboard({ user, data, quickActions }) {
  const roleKey = getOperationalStaffKey(user);
  const ops = roleKey ? data?.staffOperations?.[roleKey] : null;
  if (!roleKey || !ops) return null;

  const cfg = buildRoleConfig(roleKey, ops);
  return (
    <div className="space-y-6">
      <PageHeader
        title={`${user?.staff_designation || 'Staff'} Portal — ${user?.full_name}`}
        subtitle={cfg.subtitle}
        actions={
          <div className="flex flex-wrap gap-2">
            {cfg.primaryLinks.map((act) => (
              <Link
                key={act.to}
                to={act.to}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                  act.primary ? 'bg-[#0F294A] hover:bg-[#1E3A8A] text-white' : 'bg-sky-600 hover:bg-sky-700 text-white'
                }`}
              >
                <act.icon className="w-3.5 h-3.5" /> {act.label}
              </Link>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cfg.cards.map((c) => (
          <StatCard key={c.title} title={c.title} value={c.value} subtitle={c.subtitle} icon={c.icon} accent={c.accent} />
        ))}
      </div>

      {quickActions.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Quick Campus Actions</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {quickActions.map((qa) => (
              <Link key={qa.label} to={qa.to} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-xs font-semibold text-slate-800 transition">
                <span className="flex items-center gap-2"><qa.icon className="w-4 h-4 text-blue-700" />{qa.label}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-slate-900 text-sm">{cfg.tableTitle}</h3>
            <Link to={cfg.viewAllTo} className="text-xs font-semibold text-blue-700 hover:underline">Manage →</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-500 border-b border-slate-100">
                <tr>{cfg.columns.map((col) => <th key={col} className="py-2 pr-2">{col}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cfg.rows.length ? cfg.rows.map((r) => (
                  <tr key={r.key}>{r.cells.map((cell, i) => <td key={i} className="py-2.5 pr-2">{cell}</td>)}</tr>
                )) : (
                  <tr><td colSpan={cfg.columns.length} className="py-4 text-slate-500 text-center">No records available yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-slate-900 text-sm">Upcoming Campus Events</h3>
            <Link to="/events" className="text-xs font-semibold text-blue-700 hover:underline">Calendar →</Link>
          </div>
          <div className="space-y-2.5">
            {(data.upcomingEvents || []).map((ev) => (
              <div key={ev.id} className="p-2.5 rounded-xl bg-sky-50/60 border border-sky-100 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-slate-800">{ev.title}</div>
                  <div className="text-slate-500">{ev.venue} • {ev.organizer}</div>
                </div>
                <span className="font-semibold text-sky-700">{ev.event_date}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
