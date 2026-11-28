const DESIGNATION_ALIASES = {
  account: ['account', 'finance', 'treasurer'],
  finance: ['finance', 'account', 'treasurer'],
  'finance controller': ['finance controller'],
  treasurer: ['treasurer'],
  admission: ['admission'],
  library: ['library'],
  hostel: ['hostel', 'welfare'],
  welfare: ['welfare', 'hostel'],
  sports: ['sports', 'physical director'],
  transport: ['transport', 'it administrator'],
  placement: ['placement', 'tpo'],
  hr: ['hr'],
  exam: ['exam', 'controller of exam'],
  settings: ['chief administrative'],
  audit: ['finance controller'],
};

const getDesigLower = (user) => String(user?.staff_designation || '').toLowerCase();
const matchesStaffDesig = (user, regex, excludeCao = true) => {
  if (!user || user.role !== 'Staff') return false;
  const d = getDesigLower(user);
  if (excludeCao && /chief administrative/.test(d)) return false;
  return regex.test(d);
};

export function isCoeUser(user) {
  return Boolean(user && (user.is_coe || matchesStaffDesig(user, /controller\s*of\s*examinations|\bcoe\b/, false)));
}

export function isPrincipalUser(user) {
  if (!user) return false;
  if (user.is_principal) return true;
  const desig = getDesigLower(user);
  return /\bprincipal\b/.test(desig) && !/vice\s+principal/.test(desig);
}

export function isFinanceUser(user) {
  return matchesStaffDesig(user, /finance|account/);
}

export function isFinanceControllerUser(user) {
  return matchesStaffDesig(user, /finance\s*controller/);
}

export function isTreasurerUser(user) {
  return Boolean(user && (user.is_treasurer || /treasurer/.test(getDesigLower(user))));
}

export function isCoreManagementUser(user) {
  return Boolean(user && (user.role === 'Management' || user.is_core_management));
}

export function isLibraryUser(user) {
  return matchesStaffDesig(user, /library/);
}

export function isHrPlacementUser(user) {
  return matchesStaffDesig(user, /\bhr\b|placement|\btpo\b/);
}

export function isHostelUser(user) {
  return matchesStaffDesig(user, /hostel|welfare/);
}

export function isChiefAdminUser(user) {
  return matchesStaffDesig(user, /chief administrative/, false);
}

export function isAdminOrCaoUser(user) {
  return Boolean(user && (user.role === 'Admin' || isChiefAdminUser(user)));
}

export function isPhysicalDirectorUser(user) {
  return Boolean(user && /physical\s*director/.test(getDesigLower(user)));
}

export function canMarkCentralStaffAttendance(user) {
  if (!user) return false;
  if (user.role === 'Admin' || isPrincipalUser(user)) return true;
  return user.role === 'Staff' && (/\bhr\b/.test(getDesigLower(user)) || /chief administrative/.test(getDesigLower(user)));
}

/** Identifies specialized operational Staff dashboards (Finance, Library, Hostel, Transport). */
export function getOperationalStaffKey(user) {
  if (!user || user.role !== 'Staff') return null;
  if (isFinanceUser(user)) return 'finance';
  const desig = getDesigLower(user);
  if (/library/.test(desig)) return 'library';
  if (/hostel|welfare/.test(desig)) return 'hostel';
  if (/transport/.test(desig)) return 'transport';
  return null;
}

export function isAdmissionUser(user) {
  return matchesStaffDesig(user, /admission/);
}

export function isExecutiveLeaderUser(user) {
  return Boolean(user && (user.role === 'Admin' || isPrincipalUser(user) || isChiefAdminUser(user) || user.role === 'Management'));
}

export function hasModuleAccess(user, item) {
  if (!user || !item) return false;
  if (user.role === 'Admin') return true;
  if (item.excludePrincipal && isPrincipalUser(user)) return false;
  if (item.excludePhysicalDirector && isPhysicalDirectorUser(user)) return false;

  if (isPhysicalDirectorUser(user)) {
    return ['/dashboard', '/sports', '/events', '/payroll'].includes(item.to);
  }

  if (user.role === 'Management') {
    if (item.roles && !item.roles.includes('Management')) return false;
    return true;
  }

  // Scoped Deans / Vice Principal only see modules matching their governance scope instead of all Faculty links
  if ((user.dean_scope || user.is_vice_principal) && !isPrincipalUser(user)) {
    if (['/dashboard', '/events', '/payroll', '/reports'].includes(item.to)) return true;
    if (item.to === '/dean-portal') {
      if (!item.permissionMatch?.length) return true;
      return Array.isArray(user.permissions) && item.permissionMatch.some((code) => user.permissions.includes(code));
    }
    const effScope = user.dean_scope || 'academics';
    return Boolean(item.deanScopes?.includes(effScope));
  }

  if (item.deanOnlyForFaculty && user.role === 'Faculty' && !user.dean_scope && !user.is_vice_principal && !isPrincipalUser(user)) {
    return false;
  }

  if (item.allowHod && user.role === 'Faculty' && user.is_hod) return true;

  if (user.is_institution_leader && (!item.roles || item.roles.includes(user.role) || item.roles.includes('Management') || item.allowLeaders)) {
    return true;
  }
  if (item.roles && !item.roles.includes(user.role)) return false;

  if (user.role === 'Staff' && item.staffMatch && item.staffMatch.length > 0) {
    const desig = getDesigLower(user);
    if (desig.includes('chief administrative')) return true;
    return item.staffMatch.some((key) => {
      const aliases = DESIGNATION_ALIASES[key.toLowerCase()] || [key.toLowerCase()];
      return aliases.some((a) => desig.includes(a));
    });
  }
  return true;
}
