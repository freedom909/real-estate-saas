//frontend/app/services/auth.service.ts

import { client } from "../lib/apolloClient";
import {
  OAUTH_LOGIN,
  REFRESH_TOKEN,
  LOGOUT,
} from "../graphql/auth/auth.mutations";
import { AuthPayload, useAuthStore } from "../store/auth.store";

// ── Cookie Synchronization ────────────────────────────────────

async function syncAuthCookies(
  accessToken: string,
  refreshToken: string
): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("Auth cookies can only be synchronized in the browser");
  }

  const response = await fetch("/api/auth/session", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      accessToken,
      refreshToken,
    }),
  });

  if (!response.ok) {
    throw new Error(`Auth cookie synchronization failed (${response.status})`);
  }
}

async function clearAuthCookies(): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("Auth cookies can only be cleared in the browser");
  }

  const response = await fetch("/api/auth/session", {
    method: "DELETE",
    credentials: "same-origin",
  });

  if (!response.ok) {
    throw new Error(`Auth cookie cleanup failed (${response.status})`);
  }
}

function clearLocalAuth(): void {
  useAuthStore.getState().logout();
}

async function safelyClearAuthCookies(): Promise<void> {
  try {
    await clearAuthCookies();
  } catch {
    console.error("Auth cookie cleanup could not be confirmed");

    // Best-effort fallback for host-only cookies.
    // This cannot remove cookies scoped to .minshuku.info.
    if (typeof document !== "undefined") {
      document.cookie = "accessToken=; path=/; max-age=0";
      document.cookie = "refreshToken=; path=/; max-age=0";
    }
  }
}

// ── OAuth Login ───────────────────────────────────────────────

export interface OAuthCredentialInput {
  code?: string;
  accessToken?: string;
  idToken?: string;
}

export async function oauthLogin(
  provider: string,
  credential: OAuthCredentialInput
): Promise<AuthPayload> {
  try {
    const { data } = await client.mutate<{
      oauthLogin: AuthPayload;
    }>({
      mutation: OAUTH_LOGIN,
      variables: { provider, credential },
    });

    const authPayload = data?.oauthLogin;

    if (
      !authPayload?.accessToken ||
      !authPayload?.refreshToken ||
      !authPayload?.user
    ) {
      throw new Error("OAuth login returned an incomplete authentication payload");
    }

    useAuthStore.getState().setAuth(authPayload);

    try {
      await syncAuthCookies(
        authPayload.accessToken,
        authPayload.refreshToken
      );
    } catch {
      clearLocalAuth();
      await safelyClearAuthCookies();

      throw new Error(
        "Login succeeded, but browser authentication cookies could not be synchronized"
      );
    }

    return authPayload;
  } catch (error) {
    console.error("OAuth login failed");
    throw error;
  }
}

// ── Token Refresh ─────────────────────────────────────────────

export async function refreshToken(): Promise<boolean> {
  const currentState = useAuthStore.getState();
  const currentRefreshToken = currentState.refreshToken;
  const currentUser = currentState.user;

  if (!currentRefreshToken || !currentUser) {
    await safelyClearAuthCookies();
    clearLocalAuth();
    return false;
  }

  try {
    const { data } = await client.mutate<{
      refreshToken: {
        accessToken: string;
        refreshToken: string;
      };
    }>({
      mutation: REFRESH_TOKEN,
      variables: {
        refreshToken: currentRefreshToken,
      },
    });

    const refreshed = data?.refreshToken;

    if (!refreshed?.accessToken || !refreshed?.refreshToken) {
      throw new Error("Refresh returned an incomplete token payload");
    }

    useAuthStore.getState().setAuth({
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      user: currentUser,
    });

    await syncAuthCookies(
      refreshed.accessToken,
      refreshed.refreshToken
    );

    return true;
  } catch {
    console.error("Token refresh failed");

    await safelyClearAuthCookies();
    clearLocalAuth();

    return false;
  }
}

// ── Auto-refresh interceptor ──────────────────────────────────

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleTokenRefresh() {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
  }

  const accessToken = useAuthStore.getState().accessToken;

  if (!accessToken) return;

  try {
    const payload = JSON.parse(atob(accessToken.split(".")[1]));
    const expiresAt = payload.exp * 1000;
    const now = Date.now();
    const refreshBuffer = 5 * 60 * 1000;

    const delay = expiresAt - now - refreshBuffer;

    if (delay <= 0) {
      void refreshToken();
      return;
    }

    refreshTimer = setTimeout(async () => {
      const success = await refreshToken();

      if (success) {
        scheduleTokenRefresh();
      }
    }, delay);

    console.log(
      `Token refresh scheduled in ${Math.round(delay / 1000)}s`
    );
  } catch {
    console.error("Failed to schedule token refresh");
  }
}

// ── Logout ────────────────────────────────────────────────────

export async function logout(): Promise<void> {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }

  let serverLogoutConfirmed = false;

  // IMPORTANT:
  // Call the backend before clearing Zustand/localStorage.
  // Apollo authLink reads the access token from localStorage.
  try {
    const { data } = await client.mutate<{
      logout: boolean;
    }>({
      mutation: LOGOUT,
    });

    serverLogoutConfirmed = data?.logout === true;
  } catch {
    console.error("Server logout could not be confirmed");
  }

  if (!serverLogoutConfirmed) {
    console.error("The server-side session may still be active");
  }

  await safelyClearAuthCookies();

  clearLocalAuth();

  try {
    await client.clearStore();
  } catch {
    console.error("Apollo cache cleanup failed");
  }

  if (typeof window !== "undefined") {
    window.location.href = "/";
  }
}

// ── Get Current User ──────────────────────────────────────────

export function getCurrentUser() {
  return useAuthStore.getState().user;
}

// ── Check Authentication ──────────────────────────────────────

export function isAuthenticated(): boolean {
  const { accessToken, user } = useAuthStore.getState();

  return !!accessToken && !!user;
}