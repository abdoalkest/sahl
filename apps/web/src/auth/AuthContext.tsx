import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthMe, AuthResult, SessionUser } from '@sahl/shared';
import { ApiRequestError, catalogRequest } from '../lib/api';

type State =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; me: AuthMe };

export type DevCodes = { email?: string; phone?: string; reset?: string };

type AuthValue = {
  state: State;
  user: SessionUser | null;
  devCodes: DevCodes;
  signIn: (email: string, password: string) => Promise<SessionUser>;
  register: (payload: Record<string, unknown>) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  confirmCode: (purpose: 'EMAIL_VERIFICATION' | 'PHONE_VERIFICATION', code: string) => Promise<void>;
  resendCode: (purpose: 'EMAIL_VERIFICATION' | 'PHONE_VERIFICATION') => Promise<string | null>;
  setDevCodes: (codes: DevCodes) => void;
};

const AuthContext = createContext<AuthValue | null>(null);

/**
 * The browser holds no authority: it asks the API who the session belongs to on
 * load, and every guarded screen waits for that answer before rendering.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [devCodes, setDevCodes] = useState<DevCodes>({});

  const refresh = useCallback(async () => {
    try {
      const result = await catalogRequest<({ signedIn: false } | ({ signedIn: true } & AuthMe))>('/auth/me');
      if (!result.signedIn) {
        setState({ status: 'signedOut' });
        return;
      }
      const { signedIn: _signedIn, ...me } = result;
      setState({ status: 'signedIn', me });
    } catch {
      setState({ status: 'signedOut' });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await catalogRequest<{ user: SessionUser }>('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const me = await catalogRequest<{ signedIn: true } & AuthMe>('/auth/me');
    setState({ status: 'signedIn', me });
    return result.user;
  }, []);

  const register = useCallback(async (payload: Record<string, unknown>) => {
    const result = await catalogRequest<AuthResult>('/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (result.devCodes) setDevCodes(result.devCodes);
    const me = await catalogRequest<{ signedIn: true } & AuthMe>('/auth/me');
    setState({ status: 'signedIn', me });
    return result;
  }, []);

  const signOut = useCallback(async () => {
    await catalogRequest<{ signedOut: boolean }>('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setState({ status: 'signedOut' });
  }, []);

  const confirmCode = useCallback<AuthValue['confirmCode']>(async (purpose, code) => {
    await catalogRequest('/auth/verification/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purpose, code }),
    });
    await refresh();
  }, [refresh]);

  const resendCode = useCallback<AuthValue['resendCode']>(async (purpose) => {
    const result = await catalogRequest<{ sent: boolean; devCode?: string }>('/auth/verification/resend', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purpose }),
    });
    if (result.devCode) {
      setDevCodes((current) =>
        purpose === 'EMAIL_VERIFICATION' ? { ...current, email: result.devCode } : { ...current, phone: result.devCode },
      );
    }
    return result.devCode ?? null;
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      state,
      user: state.status === 'signedIn' ? state.me.user : null,
      devCodes,
      signIn,
      register,
      signOut,
      refresh,
      confirmCode,
      resendCode,
      setDevCodes,
    }),
    [state, devCodes, signIn, register, signOut, refresh, confirmCode, resendCode],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
