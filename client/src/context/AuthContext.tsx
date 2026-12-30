import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { apiClient } from "../api/fetch.helper";

export interface AuthUser {
  id: string;
  name?: string | null;
  email: string;
  role?: string;
  createdAt?: string | null;
}

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

interface ApiEnvelope<T> {
  data?: T;
}

interface LoginResponseData {
  token: string;
  user?: AuthUser;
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
    // storage unavailable — ignore, app still renders
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(readToken);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function restore(): Promise<void> {
      try {
        const res = await apiClient<ApiEnvelope<AuthUser> & AuthUser>(
          "/users/me"
        );
        if (!cancelled) setUser(res.data ?? res);
      } catch {
        if (!cancelled) {
          saveToken(null);
          setToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    restore();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function login(email: string, password: string): Promise<void> {
    const res = await apiClient<{ data: LoginResponseData }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    const newToken = res.data.token;
    const newUser = res.data.user;

    saveToken(newToken);
    setToken(newToken);

    if (newUser) {
      setUser(newUser);
    } else {
      const me = await apiClient<ApiEnvelope<AuthUser> & AuthUser>("/users/me");
      setUser(me.data ?? me);
    }
  }

  async function signup(
    name: string,
    email: string,
    password: string
  ): Promise<void> {
    await apiClient("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    await login(email, password);
  }

  function logout(): void {
    saveToken(null);
    setToken(null);
    setUser(null);
  }

  const value: AuthContextValue = {
    token,
    user,
    loading,
    login,
    signup,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
