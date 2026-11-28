import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Bell, Search, Menu, X, ChevronLeft, ChevronRight, CheckCheck, ChevronDown } from 'lucide-react';
import { useAuth, useDepartmentScope } from '../context/hooks';
import { NAV_ITEMS } from '../config/navigation';
import { hasModuleAccess } from '../utils/roles';
import { apiFetch } from '../services/api';

export default function AppLayout() {
  const { user, logout } = useAuth();
  const { departments, selectedDeptId, setSelectedDeptId, isGlobalScope } = useDepartmentScope();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [collapsedSections, setCollapsedSections] = useState({});
  const [siteMeta, setSiteMeta] = useState({
    college: { college_name: 'CampusConnect Digital ERP', short_name: 'CCMS', tagline: 'Unified Institution Management', logo_url: '/tkcet-logo.jpg' },
    academicYear: { label: '' },
  });
  const searchRef = useRef(null);
  const notifRef = useRef(null);

  useEffect(() => {
    apiFetch('/admissions/options')
      .then((res) => {
        if (res?.college || res?.academicYear) {
          setSiteMeta((prev) => ({
            college: { ...prev.college, ...(res.college || {}) },
            academicYear: res.academicYear || prev.academicYear,
          }));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handleOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setSearchResults(null);
      }
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setSearchResults(null);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const loadNotifications = () => {
    apiFetch('/dashboard/notifications')
      .then((res) => {
        setNotifications(res.notifications || []);
        setUnreadCount(res.unreadCount || 0);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadNotifications();
  }, [location.pathname]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(`/dashboard/search?q=${encodeURIComponent(searchQuery)}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 280);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const visibleNav = NAV_ITEMS.filter((item) => hasModuleAccess(user, item));

  const sections = [];
  visibleNav.forEach((item) => {
    const sec = item.section || 'Overview';
    let group = sections.find((s) => s.title === sec);
    if (!group) {
      group = { title: sec, items: [] };
      sections.push(group);
    }
    group.items.push(item);
  });

  const currentLabel = NAV_ITEMS.find((n) => location.pathname.startsWith(n.to))?.label || 'Dashboard';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const markRead = async (id) => {
    await apiFetch(`/dashboard/notifications/${id}/read`, { method: 'PATCH' });
    loadNotifications();
  };

  const markAllRead = async () => {
    await apiFetch('/dashboard/notifications/read-all', { method: 'POST' });
    loadNotifications();
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0F294A] text-slate-100 select-none">
      <div className="flex items-center justify-between px-4 h-16 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <img src={siteMeta.college.logo_url || '/tkcet-logo.jpg'} alt={`${siteMeta.college.short_name || 'College'} Logo`} className="w-9 h-9 rounded-full object-cover border border-amber-300/60 bg-white shrink-0" />
          {!collapsed && (
            <div className="truncate">
              <div className="font-bold text-sm tracking-tight text-white">{siteMeta.college.short_name ? `${siteMeta.college.short_name} • CCMS` : 'CampusConnect CCMS'}</div>
              {siteMeta.college.tagline && <div className="text-[10px] text-amber-300 font-medium truncate">{siteMeta.college.tagline}</div>}
            </div>
          )}
        </div>
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="hidden lg:flex p-1.5 rounded-lg hover:bg-white/10 text-slate-300"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button onClick={() => setMobileOpen(false)} className="lg:hidden p-1.5 rounded-lg hover:bg-white/10">
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
        {sections.map((sec) => {
          const isSecCollapsed = collapsedSections[sec.title];
          return (
            <div key={sec.title}>
              {!collapsed && sec.title !== 'Overview' && (
                <button
                  onClick={() => setCollapsedSections((p) => ({ ...p, [sec.title]: !p[sec.title] }))}
                  className="w-full flex items-center justify-between px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-sky-300"
                >
                  <span>{sec.title}</span>
                  <ChevronDown className={`w-3 h-3 transition-transform ${isSecCollapsed ? '-rotate-90' : ''}`} />
                </button>
              )}
              {!isSecCollapsed && (
                <div className="space-y-0.5 mt-1">
                {sec.items.map((item) => {
                  const Icon = item.icon;
                  const label = item.to === '/settings' && user?.role !== 'Admin' ? 'Account & Password' : item.label;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      title={collapsed ? label : undefined}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-sky-500 text-white shadow-sm'
                            : 'text-slate-300 hover:bg-white/10 hover:text-white'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!collapsed && <span className="truncate">{label}</span>}
                    </NavLink>
                  );
                })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="p-2.5 border-t border-white/10 shrink-0">
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-100">
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 no-print ${collapsed ? 'w-[72px]' : 'w-64'}`}>
        <div className="fixed top-0 left-0 bottom-0 z-30" style={{ width: collapsed ? 72 : 256 }}>
          <SidebarContent />
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 h-full shadow-2xl"><SidebarContent /></div>
          <div className="flex-1 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-[#0F294A]">TK College of Engineering and Technology</span>
              <span>/</span>
              <span className="font-medium text-slate-800">{currentLabel}</span>
            </div>
          </div>

          <div ref={searchRef} className="flex-1 max-w-md relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search students, staff, books, notices..."
              className="w-full pl-9 pr-4 py-1.5 text-sm bg-slate-100 border border-transparent focus:bg-white focus:border-sky-400 rounded-xl outline-none transition"
            />
            {searchResults && (() => {
              const canOpenStudents = hasModuleAccess(user, NAV_ITEMS.find((n) => n.to === '/students'));
              const canOpenStaff = hasModuleAccess(user, NAV_ITEMS.find((n) => n.to === '/staff'));
              const canOpenLibrary = hasModuleAccess(user, NAV_ITEMS.find((n) => n.to === '/library'));
              return (
                <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 z-40 max-h-80 overflow-y-auto text-xs space-y-2">
                  <div className="flex items-center justify-between text-slate-400 font-semibold uppercase">
                    <span>Quick Results</span>
                    <button onClick={() => setSearchQuery('')} className="hover:text-slate-700">Clear</button>
                  </div>
                  {canOpenStudents && searchResults.students?.map((s) => (
                    <button key={`s-${s.id}`} onClick={() => { setSearchQuery(''); setSearchResults(null); navigate(`/students?search=${encodeURIComponent(s.register_number || s.full_name)}`); }} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 flex justify-between">
                      <span className="font-semibold text-slate-800">{s.full_name}</span>
                      <span className="text-slate-500">{s.register_number}</span>
                    </button>
                  ))}
                  {searchResults.staff?.map((s) => (
                    canOpenStaff ? (
                      <button key={`st-${s.id}`} onClick={() => { setSearchQuery(''); setSearchResults(null); navigate(`/staff?search=${encodeURIComponent(s.full_name)}`); }} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 flex justify-between">
                        <span className="font-semibold text-slate-800">{s.full_name}</span>
                        <span className="text-slate-500">{s.designation}</span>
                      </button>
                    ) : (
                      <div key={`st-${s.id}`} className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-50/50 flex justify-between">
                        <span className="font-semibold text-slate-800">{s.full_name}</span>
                        <span className="text-slate-500">{s.designation}</span>
                      </div>
                    )
                  ))}
                  {canOpenLibrary && searchResults.books?.map((b) => (
                    <button key={`b-${b.id}`} onClick={() => { setSearchQuery(''); setSearchResults(null); navigate('/library'); }} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 flex justify-between">
                      <span className="font-semibold text-slate-800">{b.title}</span>
                      <span className="text-slate-500">{b.book_code}</span>
                    </button>
                  ))}
                  {(!(canOpenStudents && searchResults.students?.length)) && !searchResults.staff?.length && (!(canOpenLibrary && searchResults.books?.length)) && (
                    <p className="text-slate-400 py-2 text-center">No matching records</p>
                  )}
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-3">
            {isGlobalScope && user?.role !== 'Student' && departments.length > 0 && (
              <select
                aria-label="Global department filter"
                value={selectedDeptId}
                onChange={(e) => setSelectedDeptId(e.target.value)}
                className="hidden md:block px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 bg-slate-50 hover:bg-white text-slate-700 focus:border-sky-400 outline-none transition max-w-[200px]"
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>{d.code} — {d.name}</option>
                ))}
              </select>
            )}
            <div ref={notifRef} className="relative">
              <button
                onClick={() => setNotifOpen(!notifOpen)}
                className="relative p-2 rounded-xl text-slate-600 hover:bg-slate-100"
                title="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white rounded-2xl shadow-xl border border-slate-200 z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="font-bold text-sm text-slate-900">Notifications</span>
                    <button onClick={markAllRead} className="text-xs text-blue-700 font-semibold flex items-center gap-1 hover:underline">
                      <CheckCheck className="w-3.5 h-3.5" /> Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">All caught up!</p>
                    ) : notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => { markRead(n.id); if (n.link) navigate(n.link); setNotifOpen(false); }}
                        className={`p-3.5 cursor-pointer hover:bg-slate-50 ${!n.is_read ? 'bg-sky-50/60' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800">{n.title}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{n.category}</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200">
              <div className="w-9 h-9 rounded-full bg-[#0F294A] text-white flex items-center justify-center text-xs font-bold">
                {user?.full_name?.split(' ').map((x) => x[0]).slice(0, 2).join('') || 'CC'}
              </div>
              <div className="hidden md:block leading-tight">
                <div className="text-xs font-bold text-slate-900 max-w-[150px] truncate">{user?.full_name}</div>
                <div className="text-[11px] text-slate-500">
                  {user?.role}{user?.staff_designation ? ` • ${user.staff_designation}` : ''}
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>

        <footer className="border-t border-slate-200 bg-white px-4 lg:px-6 py-3 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 no-print">
          <span>
            © {new Date().getFullYear()} {siteMeta.college.college_name} • CampusConnect Digital ERP
            {siteMeta.academicYear?.label ? ` (AY ${siteMeta.academicYear.label})` : ''}
          </span>
          <span>Signed in as <strong className="text-slate-700">{user?.full_name}</strong> ({user?.staff_designation || user?.role})</span>
        </footer>
      </div>
    </div>
  );
}
