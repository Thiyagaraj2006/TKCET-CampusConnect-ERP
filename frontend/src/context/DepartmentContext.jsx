import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { DepartmentContext, useAuth } from './hooks';

export function DepartmentProvider({ children }) {
  const { user } = useAuth();
  const [departments, setDepartments] = useState([]);
  const [selectedDeptId, setSelectedDeptId] = useState('');

  const isGlobalScope = !user || user.role === 'Admin' || user.role === 'Management' || user.is_institution_leader || user.role === 'Staff';

  useEffect(() => {
    if (!user) {
      setDepartments([]);
      setSelectedDeptId('');
      return;
    }
    apiFetch('/academics/departments')
      .then((res) => setDepartments(res.data || []))
      .catch(() => {});

    if (!isGlobalScope && user.department_id) {
      setSelectedDeptId(String(user.department_id));
    } else {
      setSelectedDeptId('');
    }
  }, [user, isGlobalScope]);

  const activeDepartment = departments.find((d) => String(d.id) === String(selectedDeptId)) || null;

  return (
    <DepartmentContext.Provider
      value={{
        departments,
        selectedDeptId: isGlobalScope ? selectedDeptId : (user?.department_id ? String(user.department_id) : ''),
        setSelectedDeptId: isGlobalScope ? setSelectedDeptId : () => {},
        isGlobalScope,
        activeDepartment,
      }}
    >
      {children}
    </DepartmentContext.Provider>
  );
}
