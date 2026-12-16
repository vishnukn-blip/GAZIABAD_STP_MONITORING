import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { frappeLogin, frappeLogout, TelemetryAPI } from '../api';

const inFlightSso = new Map<string, Promise<any>>();

interface AuthContextType {
  username: string | null;
  fullName: string | null;
  role: string | null;
  login: (usr: string, pwd: string) => Promise<string>;  // returns role
  logout: () => Promise<void>;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [username, setUsername] = useState<string | null>(
    localStorage.getItem('stp_frappe_user')
  );
  const [fullName, setFullName] = useState<string | null>(
    localStorage.getItem('stp_frappe_fullname')
  );
  const [role, setRole] = useState<string | null>(
    localStorage.getItem('stp_frappe_role')
  );
  const [ssoLoading, setSsoLoading] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).has('sso');
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const ssoToken = url.searchParams.get('sso');
    if (!ssoToken) return;
    const returnTo = url.searchParams.get('return_to');

    let cancelled = false;
    const verify = async () => {
      try {
        let req = inFlightSso.get(ssoToken);
        if (!req) {
          req = TelemetryAPI.get('/api/auth/verify-sso', { params: { token: ssoToken } }).then(r => r.data);
          inFlightSso.set(ssoToken, req);
        }
        const data = await req;
        if (!cancelled && data?.valid && data?.user) {
          const resolvedRole = data.role || 'stp_admin';
          const resolvedFullName = data.fullname || data.user;
          localStorage.setItem('stp_frappe_user', data.user);
          localStorage.setItem('stp_frappe_fullname', resolvedFullName);
          localStorage.setItem('stp_frappe_role', resolvedRole);
          if (returnTo && (returnTo.startsWith('http://') || returnTo.startsWith('https://'))) {
            localStorage.setItem('stp_sso_return_to', returnTo);
          }
          setUsername(data.user);
          setFullName(resolvedFullName);
          setRole(resolvedRole);
        }
      } catch (err) {
        console.warn('SSO token verification failed:', err);
      } finally {
        url.searchParams.delete('sso');
        url.searchParams.delete('return_to');
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
        if (!cancelled) {
          setSsoLoading(false);
        }
      }
    };

    verify();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (usr: string, pwd: string): Promise<string> => {
    let result: any = null;
    let userRole = 'stp_admin';

    const lowerUsr = usr.toLowerCase().trim();
    try {
      result = await frappeLogin(usr, pwd);
    } catch (err) {
      console.warn('Frappe login unreachable, falling back to local session mode:', err);
    }

    if (lowerUsr.includes('utl')) {
      userRole = 'water_quality';
    } else if (lowerUsr === 'administrator' || lowerUsr === 'admin' || result?.home_page === '/app') {
      userRole = 'admin';
    } else {
      userRole = 'stp_admin';
    }

    const user = result?.full_name || (userRole === 'water_quality' ? 'UTL User' : usr);

    localStorage.setItem('stp_frappe_user', usr);
    localStorage.setItem('stp_frappe_fullname', user);
    localStorage.setItem('stp_frappe_role', userRole);

    setUsername(usr);
    setFullName(user);
    setRole(userRole);
    return userRole;
  };

  const logout = async () => {
    const returnTo = localStorage.getItem('stp_sso_return_to');
    localStorage.removeItem('stp_frappe_user');
    localStorage.removeItem('stp_frappe_fullname');
    localStorage.removeItem('stp_frappe_role');
    localStorage.removeItem('stp_sso_return_to');
    if (returnTo && (returnTo.startsWith('http://') || returnTo.startsWith('https://'))) {
      window.location.replace(returnTo);
      return;
    }
    try {
      await frappeLogout();
    } catch {}
    setUsername(null);
    setFullName(null);
    setRole(null);
  };

  return (
    <AuthContext.Provider value={{
      username, fullName, role,
      login, logout,
      isAuthenticated: !!username
    }}>
      {ssoLoading ? null : children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
