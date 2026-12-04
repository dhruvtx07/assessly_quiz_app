import { create } from "zustand";
import { api, ApiError } from "../lib/api";
import { cache } from "../lib/cache";
import type { User } from "../types";

interface AuthState {
  user: User | null;
  loading: boolean;
  initialize: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string, role: string) => Promise<void>;
  logout: () => Promise<void>;
}

// App and the OAuth callback can mount at the same time. Share one session
// check so they cannot race each other or produce duplicate logout requests.
let initializePromise: Promise<void> | null = null;
let logoutPromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: true,

  initialize: () => {
    if (initializePromise) return initializePromise;
    initializePromise = (async () => {
      try {
        // With cookie-based JWT the browser sends the access_token cookie automatically.
        // If the cookie is missing/expired the server returns 401 and we just clear state.
        const user = await api.get<User>("/auth/me");
        set({ user, loading: false });
      } catch (error) {
        // A network or rate-limit failure is temporary; it must not erase an
        // already authenticated UI state. Only a confirmed 401 means logout.
        if (error instanceof ApiError && error.status === 401) {
          set({ user: null, loading: false });
        } else {
          set({ loading: false });
        }
      } finally {
        initializePromise = null;
      }
    })();
    return initializePromise;
  },

  login: async (email: string, password: string) => {
    // The server sets httpOnly cookies; the response body still carries `user`
    // for immediate state hydration.
    const result = await api.post<{ user: User; token: string }>("/auth/login", { email, password });
    set({ user: result.user });
  },

  register: async (email: string, password: string, name: string, role: string) => {
    // Registration does not auto-login (email verification required), so no
    // session cookies are issued. Keep `user` null - otherwise the UI thinks it
    // is authenticated and immediately 401s on the first authenticated fetch.
    await api.post<{ user: User; token?: string }>("/auth/register", {
      email,
      password,
      name,
      role,
    });
    set({ user: null });
  },

  logout: () => {
    if (logoutPromise) return logoutPromise;
    logoutPromise = (async () => {
      try {
        // Tell the server to revoke the refresh token and clear Set-Cookie headers
        await api.post("/auth/logout");
      } catch {
        // Best-effort - always clear local state
      }
      cache.clear();
      set({ user: null });
    })().finally(() => {
      logoutPromise = null;
    });
    return logoutPromise;
  },
}));

