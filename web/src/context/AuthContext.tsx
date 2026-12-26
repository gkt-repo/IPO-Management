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
import {
  API_PATHS,
  ApiError,
  StaleSessionError,
  apiRequest,
  clearToken,
  getToken,
  saveToken,
  setUnauthorizedHandler,
} from '../lib/api';
import type { User } from '../types/api';

interface AuthContextValue {
  isLoading: boolean;
  isSubmitting: boolean;
  isAuthenticated: boolean;
  user: User | null;
  errorMessage: string | null;
  clearError: () => void;
  login: (email: string, password: string) => Promise<boolean>;
  register: (params: {
    email: string;
    password: string;
    fullName?: string;
    passwordHint: string;
  }) => Promise<boolean>;
  getPasswordHint: (email: string) => Promise<{ success: boolean; hint: string | null; message: string }>;
  requestPasswordResetOtp: (email: string) => Promise<{ success: boolean; message: string }>;
  resetPassword: (params: {
    email: string;
    otp: string;
    newPassword: string;
  }) => Promise<{ success: boolean; message: string }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function clearUserCaches(userId?: string | null) {
  try {
    if (userId) {
      localStorage.removeItem(`cached_ipos_list:${userId}`);
      localStorage.removeItem(`cached_dashboard_summary:${userId}`);
    }
    localStorage.removeItem('cached_ipos_list');
    localStorage.removeItem('cached_dashboard_summary');
  } catch {
    // ignore
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const operationRef = useRef(0);
  const userIdRef = useRef<string | null>(null);

  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user]);

  const logout = useCallback(() => {
    operationRef.current++;
    const currentId = userIdRef.current;
    clearToken();
    clearUserCaches(currentId);
    setUser(null);
    setErrorMessage(null);
    setIsLoading(false);
    setIsSubmitting(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout();
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  useEffect(() => {
    const op = ++operationRef.current;
    const token = getToken();
    if (!token) {
      setIsLoading(false);
      return;
    }

    apiRequest<User>(API_PATHS.me, { skipUnauthorizedRedirect: true })
      .then((me) => {
        if (operationRef.current !== op) return;
        setUser(me);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err instanceof StaleSessionError || operationRef.current !== op) return;
        clearToken();
        clearUserCaches(userIdRef.current);
        setUser(null);
        setIsLoading(false);
      });
  }, []);

  const clearError = useCallback(() => setErrorMessage(null), []);

  const login = useCallback(async (email: string, password: string) => {
    const op = ++operationRef.current;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiRequest<{ accessToken: string; user: User }>(API_PATHS.login, {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), password },
        skipAuth: true,
      });
      if (operationRef.current !== op) return false;
      saveToken(res.accessToken);
      setUser(res.user);
      setIsSubmitting(false);
      return true;
    } catch (err) {
      if (err instanceof StaleSessionError || operationRef.current !== op) return false;
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Login failed. Please check your credentials.',
      );
      setIsSubmitting(false);
      return false;
    }
  }, []);

  const register = useCallback(
    async ({
      email,
      password,
      fullName,
      passwordHint,
    }: {
      email: string;
      password: string;
      fullName?: string;
      passwordHint: string;
    }) => {
      const op = ++operationRef.current;
      setIsSubmitting(true);
      setErrorMessage(null);
      try {
        const res = await apiRequest<{ accessToken: string; user: User }>(API_PATHS.register, {
          method: 'POST',
          body: {
            email: email.trim().toLowerCase(),
            password,
            ...(fullName?.trim() ? { fullName: fullName.trim() } : {}),
            ...(passwordHint.trim() ? { passwordHint: passwordHint.trim() } : {}),
          },
          skipAuth: true,
        });
        if (operationRef.current !== op) return false;
        saveToken(res.accessToken);
        setUser(res.user);
        setIsSubmitting(false);
        return true;
      } catch (err) {
        if (err instanceof StaleSessionError || operationRef.current !== op) return false;
        setErrorMessage(err instanceof ApiError ? err.message : 'Registration failed.');
        setIsSubmitting(false);
        return false;
      }
    },
    [],
  );

  const getPasswordHint = useCallback(async (email: string) => {
    try {
      const res = await apiRequest<{ hint: string | null; message: string }>(
        API_PATHS.forgotPasswordHint,
        {
          method: 'POST',
          body: { email: email.trim().toLowerCase() },
          skipAuth: true,
        },
      );
      return { success: res.hint != null, hint: res.hint, message: res.message || '' };
    } catch (err) {
      return {
        success: false,
        hint: null,
        message: err instanceof ApiError ? err.message : 'Connection error. Please try again.',
      };
    }
  }, []);

  const requestPasswordResetOtp = useCallback(async (email: string) => {
    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        API_PATHS.forgotPassword,
        {
          method: 'POST',
          body: { email: email.trim().toLowerCase() },
          skipAuth: true,
        },
      );
      return {
        success: res.success === true,
        message:
          res.message ||
          'If an account matches that email, a 6-digit verification code has been sent.',
      };
    } catch (err) {
      return {
        success: false,
        message: err instanceof ApiError ? err.message : 'Unable to send verification code.',
      };
    }
  }, []);

  const resetPassword = useCallback(
    async ({ email, otp, newPassword }: { email: string; otp: string; newPassword: string }) => {
      try {
        const res = await apiRequest<{ success: boolean; message: string }>(
          API_PATHS.resetPassword,
          {
            method: 'POST',
            body: {
              email: email.trim().toLowerCase(),
              otp: otp.trim(),
              newPassword,
            },
            skipAuth: true,
          },
        );
        return {
          success: res.success === true,
          message: res.message || 'Password updated successfully. Please sign in.',
        };
      } catch (err) {
        return {
          success: false,
          message: err instanceof ApiError ? err.message : 'Unable to reset password.',
        };
      }
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      isSubmitting,
      isAuthenticated: Boolean(user),
      user,
      errorMessage,
      clearError,
      login,
      register,
      getPasswordHint,
      requestPasswordResetOtp,
      resetPassword,
      logout,
    }),
    [
      isLoading,
      isSubmitting,
      user,
      errorMessage,
      clearError,
      login,
      register,
      getPasswordHint,
      requestPasswordResetOtp,
      resetPassword,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
