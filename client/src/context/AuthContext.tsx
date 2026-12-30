import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiClient } from "../api/client";
import type { ApiEnvelope, User } from "../types/api";

export type AuthUser = User;

interface LoginResponseData {
  token: string;
  user?: User;
}

interface RegisterResponseData {
  token?: string;
  user?: User;
}

export interface ResendVerificationResult {
  emailSent: boolean;
  message?: string;
}

interface AuthContextValue {
  token: string | null;
  user: User | null;
  loading: boolean;
  isVerified: boolean;
  isModerator: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<User>;
  signup: (
    name: string,
    email: string,
    password: string,
    backupEmail?: string
  ) => Promise<User>;
  verifyEmail: (code: string) => Promise<User>;
  resendVerification: () => Promise<ResendVerificationResult>;
  logout: () => void;
  refreshUser: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readToken(): string | null {
  try {
    return localStorage.getItem("token");
  } catch {
    return null;
  }
}

function saveToken(token: string | null): void {
  try {
    if (token) localStorage.setItem("token", token);
    else localStorage.removeItem("token");
  } catch {
    // storage unavailable — app still renders in memory
  }
}

function extractUser(payload: ApiEnvelope<User> | User): User {
  if ("data" in payload && payload.data) {
    return payload.data;
  }
  return payload as User;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(readToken);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(readToken()));

  const clearSession = useCallback(() => {
    saveToken(null);
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    const activeToken = readToken();
    if (!activeToken) {
      setUser(null);
      return null;
    }

    const res = await apiClient<ApiEnvelope<User> | User>("/users/me");
    const nextUser = extractUser(res);
    setUser(nextUser);
    return nextUser;
  }, []);

  useEffect(() => {
    if (!token) {
      return;
    }

    let cancelled = false;

    async function restore(): Promise<void> {
      try {
        const res = await apiClient<ApiEnvelope<User> | User>("/users/me");
        if (!cancelled) {
          setUser(extractUser(res));
        }
      } catch {
        if (!cancelled) {
          clearSession();
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void restore();

    return () => {
      cancelled = true;
    };
  }, [token, clearSession]);

  const login = useCallback(
    async (email: string, password: string): Promise<User> => {
      const res = await apiClient<ApiEnvelope<LoginResponseData>>(
        "/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        }
      );

      const newToken = res.data.token;
      const newUser = res.data.user;

      saveToken(newToken);
      setToken(newToken);

      if (newUser) {
        setUser(newUser);
        return newUser;
      }

      const me = await apiClient<ApiEnvelope<User> | User>("/users/me");
      const hydrated = extractUser(me);
      setUser(hydrated);
      return hydrated;
    },
    []
  );

  const signup = useCallback(
    async (
      name: string,
      email: string,
      password: string,
      backupEmail?: string
    ): Promise<User> => {
      const body: Record<string, string> = { name, email, password };
      const trimmedBackup = backupEmail?.trim();
      if (trimmedBackup) {
        body.backupEmail = trimmedBackup;
      }

      const res = await apiClient<ApiEnvelope<RegisterResponseData> | null>(
        "/auth/register",
        {
          method: "POST",
          body: JSON.stringify(body),
        }
      );

      const returnedToken = res?.data?.token;
      const returnedUser = res?.data?.user;

      if (returnedToken) {
        saveToken(returnedToken);
        setToken(returnedToken);
        if (returnedUser) {
          setUser(returnedUser);
          return returnedUser;
        }
        const me = await apiClient<ApiEnvelope<User> | User>("/users/me");
        const hydrated = extractUser(me);
        setUser(hydrated);
        return hydrated;
      }

      return login(email, password);
    },
    [login]
  );

  const verifyEmail = useCallback(async (code: string): Promise<User> => {
    const res = await apiClient<ApiEnvelope<User | { user?: User }> | null>(
      "/auth/verify-email",
      {
        method: "POST",
        body: JSON.stringify({ code }),
      }
    );

    const payloadData = res?.data;
    if (
      payloadData &&
      typeof payloadData === "object" &&
      "user" in payloadData &&
      payloadData.user
    ) {
      setUser(payloadData.user);
      return payloadData.user;
    }

    if (
      payloadData &&
      typeof payloadData === "object" &&
      "email" in payloadData
    ) {
      setUser(payloadData as User);
      return payloadData as User;
    }

    const updated = await refreshUser();
    if (!updated) {
      throw new Error("Could not refresh your account after verification.");
    }
    return updated;
  }, [refreshUser]);

  const resendVerification = useCallback(async (): Promise<ResendVerificationResult> => {
    const res = await apiClient<
      ApiEnvelope<{ emailSent?: boolean } | null> | null
    >("/auth/resend-verification", {
      method: "POST",
    });
    const emailSent = res?.data?.emailSent !== false;
    return { emailSent, message: res?.message };
  }, []);

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  const isVerified = Boolean(user?.emailVerifiedAt) || user?.role === "admin";
  const isAdmin = user?.role === "admin";
  const isModerator = user?.role === "moderator" || isAdmin;

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      user,
      loading,
      isVerified,
      isModerator,
      isAdmin,
      login,
      signup,
      verifyEmail,
      resendVerification,
      logout,
      refreshUser,
    }),
    [
      token,
      user,
      loading,
      isVerified,
      isModerator,
      isAdmin,
      login,
      signup,
      verifyEmail,
      resendVerification,
      logout,
      refreshUser,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
