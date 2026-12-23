import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthMe, AuthResult, SessionUser } from '@sahl/shared';
import { catalogRequest } from '../lib/api';

type State =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; me: AuthMe };

export type DevCodes = { email?: string; phone?: string; reset?: string };

type AuthValue = {
  state: State;
  user: SessionUser | null;
  devCodes: DevCodes;
  signIn: (email: string, password: string) => Promise<SessionUser | { mfaRequired: true; challengeId: string }>;
  /** The second half of a desk sign-in: the challenge from signIn, answered. */
  answerChallenge: (challengeId: string, code: string) => Promise<SessionUser>;
  register: (payload: Record<string, unknown>) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  confirmCode: (purpose: 'EMAIL_VERIFICATION', code: string) => Promise<void>;
  resendCode: (purpose: 'EMAIL_VERIFICATION') => Promise<string | null>;
  setDevCodes: (codes: DevCodes) => void;
};

/**
 * True for the moment after the person signed out themselves. The guards read
 * it: someone who chose to leave goes to the front page, not back to a sign-in
 * form for the page they just left (review, 23 Dec 2026).
 */
let signedOutOnPurpose = false;
export const wasSignedOutOnPurpose = () => signedOutOnPurpose;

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
    const result = await catalogRequest<{ user: SessionUser; mfaRequired?: boolean; challengeId?: string }>('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    /* A desk account answers with a challenge instead of a session: the
       password was right, the code has not been given yet. */
    if (result.mfaRequired) {
      return { mfaRequired: true as const, challengeId: String(result.challengeId) };
    }
    const me = await catalogRequest<{ signedIn: true } & AuthMe>('/auth/me');
    setState({ status: 'signedIn', me });
    return result.user as SessionUser;
  }, []);

  const answerChallenge = useCallback(async (challengeId: string, code: string) => {
    const result = await catalogRequest<{ user: SessionUser; csrfToken: string }>('/auth/mfa/challenge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeId, code }),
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

  /* The API said the session is gone. Nothing on the page can be trusted after
     that, so the account is dropped and the shell sends the person to the
     sign-in with the page they were reading. */
  useEffect(() => {
    const ended = () => setState((current) => (current.status === 'signedIn' ? { status: 'signedOut' } : current));
    window.addEventListener('sahl:session-ended', ended);
    return () => window.removeEventListener('sahl:session-ended', ended);
  }, []);

  const signOut = useCallback(async () => {
    /* The page lets go at once: waiting for the round trip left the button on
       "leaving…" while the screen behind it still showed the account
       (review, 23 Dec 2026). The session is revoked on the server either way. */
    signedOutOnPurpose = true;
    setState({ status: 'signedOut' });
    await catalogRequest<{ signedOut: boolean }>('/auth/logout', { method: 'POST' }).catch(() => undefined);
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
      answerChallenge,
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
