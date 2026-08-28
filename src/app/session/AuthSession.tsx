import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { ApiError } from '../api/apiError';
import { setRequiredUnauthorizedHandler } from '../api/httpClient';
import {
  getCurrentSession,
  getKakaoAuthorizationUrl,
  revokeCurrentSession,
  type SessionUser,
} from './authApi';
import { loginReturnStore } from './loginReturnStore';

export type AuthSessionStatus = 'checking' | 'anonymous' | 'authenticated';

export interface AuthSessionValue {
  status: AuthSessionStatus;
  user: SessionUser | null;
  refreshSession(): Promise<void>;
  beginLogin(returnTo: string): void;
  logout(): Promise<void>;
}

interface AuthSessionState {
  status: AuthSessionStatus;
  user: SessionUser | null;
}

interface AuthSessionProviderProps {
  children: ReactNode;
  navigateExternal?: (url: string) => void;
}

const AuthSessionContext = createContext<AuthSessionValue | null>(null);

const checkingState: AuthSessionState = { status: 'checking', user: null };
const anonymousState: AuthSessionState = { status: 'anonymous', user: null };

function defaultNavigateExternal(url: string): void {
  window.location.assign(url);
}

export function AuthSessionProvider({
  children,
  navigateExternal = defaultNavigateExternal,
}: AuthSessionProviderProps) {
  const [session, setSession] = useState<AuthSessionState>(checkingState);
  const mountedRef = useRef(true);
  const initialRefreshStartedRef = useRef(false);
  const sessionEpochRef = useRef(0);

  const setAnonymous = useCallback(() => {
    sessionEpochRef.current += 1;

    if (mountedRef.current) {
      setSession(anonymousState);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    const requestEpoch = sessionEpochRef.current + 1;
    sessionEpochRef.current = requestEpoch;

    try {
      const user = await getCurrentSession();

      if (mountedRef.current && sessionEpochRef.current === requestEpoch) {
        setSession({ status: 'authenticated', user });
      }
    } catch (error) {
      if (sessionEpochRef.current !== requestEpoch) {
        return;
      }

      if (error instanceof ApiError && error.status === 401) {
        setAnonymous();
        return;
      }

      setAnonymous();
    }
  }, [setAnonymous]);

  const beginLogin = useCallback(
    (returnTo: string) => {
      loginReturnStore.save(returnTo);
      navigateExternal(getKakaoAuthorizationUrl());
    },
    [navigateExternal],
  );

  const logout = useCallback(async () => {
    setAnonymous();

    try {
      await revokeCurrentSession();
    } finally {
      setAnonymous();
    }
  }, [setAnonymous]);

  useEffect(() => {
    mountedRef.current = true;
    setRequiredUnauthorizedHandler(setAnonymous);

    if (!initialRefreshStartedRef.current) {
      initialRefreshStartedRef.current = true;
      void refreshSession();
    }

    return () => {
      mountedRef.current = false;
      setRequiredUnauthorizedHandler(null);
    };
  }, [refreshSession, setAnonymous]);

  const value = useMemo<AuthSessionValue>(
    () => ({ ...session, refreshSession, beginLogin, logout }),
    [beginLogin, logout, refreshSession, session],
  );

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
}

export function useAuthSession(): AuthSessionValue {
  const value = useContext(AuthSessionContext);

  if (value === null) {
    throw new Error('useAuthSession must be used within AuthSessionProvider');
  }

  return value;
}
