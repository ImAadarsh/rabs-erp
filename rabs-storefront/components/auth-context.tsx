'use client';

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { getUser, setSession, clearSession, getToken } from '@/lib/session';
import { StorefrontApi } from '@/lib/api';

interface AuthState {
  user: any | null;
  loading: boolean;
  signIn: (token: string, user: any) => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthState>({
  user: null,
  loading: true,
  signIn: async () => {},
  signOut: () => {}
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setUser(getUser());
    setLoading(false);
  }, []);

  const signIn = useCallback(async (token: string, userData: any) => {
    setSession(token, userData);
    setUser(userData);
    // Merge the guest cart into the customer's cart.
    try {
      await StorefrontApi.mergeCart();
    } catch {
      /* non-fatal */
    }
  }, []);

  const signOut = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

export function hasToken(): boolean {
  return !!getToken();
}
