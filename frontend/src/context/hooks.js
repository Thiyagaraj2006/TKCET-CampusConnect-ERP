import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);
export const DepartmentContext = createContext(null);
export const ToastContext = createContext(null);

export function useAuth() {
  return useContext(AuthContext);
}

export function useDepartmentScope() {
  return useContext(DepartmentContext);
}

export function useToast() {
  return useContext(ToastContext);
}
