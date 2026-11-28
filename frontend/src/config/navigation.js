import {
  LayoutDashboard, Users, UserPlus, Briefcase, Building2, BookOpen,
  Clock, CalendarCheck, FileCheck2, CreditCard, ClipboardList, Library,
  Home, Bus, Trophy, Megaphone, Award, Wallet, FileBadge, BarChart3,
  Settings, PackageCheck, ShieldAlert, FlaskConical
} from 'lucide-react';

/**
 * Single source of truth for navigation items and frontend route RBAC rules.
 * Ensures each role sees only its authorized operational/governance modules.
 */
export const NAV_ITEMS = [
  { to: '/dashboard', path: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['Admin', 'Management', 'Faculty', 'Staff', 'Student', 'Parent'] },
  { to: '/dean-portal', path: 'dean-portal', label: 'Dean Governance', icon: FlaskConical, roles: ['Admin', 'Management', 'Faculty', 'Student'], deanOnlyForFaculty: true, permissionMatch: ['deans.academics', 'deans.research', 'deans.student_affairs', 'deans.view', 'research.view', 'grievances.view'], section: 'Executive Governance' },
  { to: '/students', path: 'students', label: 'Students', icon: Users, roles: ['Admin', 'Management', 'Faculty', 'Staff'], staffMatch: ['Admission', 'Exam', 'Placement', 'Welfare', 'Account'], allowLeaders: true, section: 'Academic Core' },
  { to: '/admissions', path: 'admissions', label: 'Admissions', icon: UserPlus, roles: ['Admin', 'Staff'], staffMatch: ['Admission'], allowLeaders: true, section: 'Academic Core' },
  { to: '/staff', path: 'staff', label: 'Staff & Recruitment', icon: Briefcase, roles: ['Admin', 'Management', 'Faculty', 'Staff'], staffMatch: ['HR'], allowLeaders: true, section: 'Academic Core' },
  { to: '/departments', path: 'departments', label: 'Departments', icon: Building2, roles: ['Admin', 'Management', 'Faculty', 'Staff'], staffMatch: ['Admission', 'Exam'], excludePhysicalDirector: true, allowLeaders: true, section: 'Academic Core' },
  { to: '/courses', path: 'courses', label: 'Courses & Subjects', icon: BookOpen, roles: ['Admin', 'Faculty', 'Staff'], staffMatch: ['Exam'], excludePhysicalDirector: true, allowLeaders: true, section: 'Academic Core' },
  { to: '/timetable', path: 'timetable', label: 'Timetable', icon: Clock, roles: ['Admin', 'Faculty', 'Student', 'Staff'], staffMatch: ['Exam'], excludePhysicalDirector: true, allowLeaders: true, section: 'Academic Core' },
  { to: '/attendance', path: 'attendance', label: 'Attendance', icon: CalendarCheck, roles: ['Admin', 'Faculty', 'Student'], excludePhysicalDirector: true, allowLeaders: true, section: 'Academic Core' },
  { to: '/assignments', path: 'assignments', label: 'Assignments', icon: FileCheck2, roles: ['Admin', 'Faculty', 'Student'], excludePrincipal: true, excludePhysicalDirector: true, allowLeaders: true, section: 'Academic Core' },
  { to: '/fees', path: 'fees', label: 'Fees & Finance', icon: CreditCard, roles: ['Admin', 'Management', 'Staff', 'Student'], staffMatch: ['Account', 'Finance Controller', 'Treasurer'], allowLeaders: true, section: 'Finance & Exams' },
  { to: '/procurement', path: 'procurement', label: 'Procurement & Assets', icon: PackageCheck, roles: ['Admin', 'Management', 'Staff'], allowHod: true, staffMatch: ['Account', 'Finance Controller', 'Treasurer', 'IT Administrator'], allowLeaders: true, section: 'Finance & Exams' },
  { to: '/exams', path: 'exams', label: 'Examinations', icon: ClipboardList, roles: ['Admin', 'Faculty', 'Student', 'Staff'], staffMatch: ['Exam'], excludePhysicalDirector: true, allowLeaders: true, section: 'Finance & Exams' },
  { to: '/library', path: 'library', label: 'Library', icon: Library, roles: ['Admin', 'Staff', 'Faculty', 'Student'], staffMatch: ['Library'], excludePhysicalDirector: true, allowLeaders: true, section: 'Campus Services' },
  { to: '/hostel', path: 'hostel', label: 'Hostel', icon: Home, roles: ['Admin', 'Staff', 'Student'], staffMatch: ['Hostel'], allowLeaders: true, section: 'Campus Services' },
  { to: '/transport', path: 'transport', label: 'Transport', icon: Bus, roles: ['Admin', 'Staff', 'Faculty', 'Student'], staffMatch: ['Transport'], excludePhysicalDirector: true, allowLeaders: true, section: 'Campus Services' },
  { to: '/sports', path: 'sports', label: 'Sports', icon: Trophy, roles: ['Admin', 'Staff', 'Faculty', 'Student'], staffMatch: ['Hostel'], allowLeaders: true, section: 'Campus Services' },
  { to: '/events', path: 'events', label: 'Events & Notices', icon: Megaphone, roles: ['Admin', 'Management', 'Faculty', 'Staff', 'Student', 'Parent'], section: 'Campus Services' },
  { to: '/placements', path: 'placements', label: 'Placements', icon: Award, roles: ['Admin', 'Staff', 'Faculty', 'Student'], staffMatch: ['Placement'], excludePhysicalDirector: true, allowLeaders: true, section: 'Career & HR' },
  { to: '/payroll', path: 'payroll', label: 'Payroll', icon: Wallet, roles: ['Admin', 'Management', 'Staff', 'Faculty'], staffMatch: ['HR', 'Account', 'Finance Controller', 'Treasurer'], allowLeaders: true, section: 'Career & HR' },
  { to: '/certificates', path: 'certificates', label: 'Certificates & Docs', icon: FileBadge, roles: ['Admin', 'Staff', 'Faculty', 'Student'], staffMatch: ['Exam', 'Admission'], allowLeaders: true, section: 'Documents & Admin' },
  { to: '/reports', path: 'reports', label: 'Reports & Analytics', icon: BarChart3, roles: ['Admin', 'Management', 'Faculty', 'Staff'], staffMatch: ['Account', 'Finance Controller', 'Treasurer', 'HR', 'Exam', 'Admission', 'Placement', 'Library', 'Hostel'], excludePhysicalDirector: true, allowLeaders: true, section: 'Documents & Admin' },
  { to: '/audit-logs', path: 'audit-logs', label: 'Audit Logs', icon: ShieldAlert, roles: ['Admin', 'Management', 'Staff'], staffMatch: ['Audit', 'Finance Controller'], section: 'Documents & Admin' },
  { to: '/settings', path: 'settings', label: 'Settings & RBAC', icon: Settings, roles: ['Admin', 'Management', 'Faculty', 'Staff', 'Student', 'Parent'], section: 'Documents & Admin' },
];

export const ROUTE_ACCESS_BY_PATH = Object.fromEntries(NAV_ITEMS.map((item) => [item.path, item]));
