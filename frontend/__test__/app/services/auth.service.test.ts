//frontend/__test__/app/services/auth.service.test.ts


import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

// Keep mocks available inside vi.mock factories.
const mocks = vi.hoisted(() => {
  const state = {
    accessToken: null as string | null,
    refreshToken: null as string | null,
    user: null as any,
  };

  const setAuth = vi.fn((payload: any) => {
    state.accessToken = payload.accessToken;
    state.refreshToken = payload.refreshToken;
    state.user = payload.user;
  });

  const logout = vi.fn(() => {
    state.accessToken = null;
    state.refreshToken = null;
    state.user = null;
  });

  const getState = vi.fn(() => ({
    ...state,
    setAuth,
    logout,
  }));

  return {
    state,
    setAuth,
    logout,
    getState,
    clientMutate: vi.fn(),
    clientClearStore: vi.fn(),
  };
});

vi.mock("../../../app/lib/apolloClient", () => ({
  client: {
    mutate: mocks.clientMutate,
    clearStore: mocks.clientClearStore,
  },
}));

vi.mock("../../../app/graphql/auth/auth.mutations", () => ({
  OAUTH_LOGIN: "OAUTH_LOGIN",
  REFRESH_TOKEN: "REFRESH_TOKEN",
  LOGOUT: "LOGOUT",
}));

vi.mock("../../../app/store/auth.store", () => ({
  useAuthStore: {
    getState: mocks.getState,
  },
}));

import {
  oauthLogin,
  refreshToken,
  logout,
} from "../../../app/services/auth.service";

const originalUser = {
  id: "user-001",
  email: "test@example.com",
  role: "CUSTOMER",
};

const originalTokens = {
  accessToken: "access-token-old",
  refreshToken: "refresh-token-old",
};

function successfulFetch() {
  return Promise.resolve({
    ok: true,
    status: 200,
  } as Response);
}

describe("auth.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.state.accessToken = null;
    mocks.state.refreshToken = null;
    mocks.state.user = null;

    mocks.clientMutate.mockReset();
    mocks.clientClearStore.mockReset();

    mocks.clientClearStore.mockResolvedValue(undefined);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(successfulFetch)
    );

    // Isolate browser navigation from jsdom.
    vi.stubGlobal("window", {
      location: {
        href: "",
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // -----------------------------------------------------------
  // OAuth Login
  // -----------------------------------------------------------

  describe("oauthLogin", () => {
    it("logs in and synchronizes authentication cookies", async () => {
      const authPayload = {
        ...originalTokens,
        user: originalUser,
      };

      mocks.clientMutate.mockResolvedValue({
        data: {
          oauthLogin: authPayload,
        },
      });

      const result = await oauthLogin("GOOGLE", {
        idToken: "google-id-token",
      });

      expect(mocks.clientMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          mutation: "OAUTH_LOGIN",
          variables: {
            provider: "GOOGLE",
            credential: {
              idToken: "google-id-token",
            },
          },
        })
      );

      expect(mocks.setAuth).toHaveBeenCalledWith(authPayload);

      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/session",
        expect.objectContaining({
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
        })
      );

      const fetchCall = vi.mocked(fetch).mock.calls[0];
      const requestBody = JSON.parse(
        fetchCall[1]?.body as string
      );

      expect(requestBody).toEqual({
        accessToken: originalTokens.accessToken,
        refreshToken: originalTokens.refreshToken,
      });

      expect(result).toEqual(authPayload);
    });

    it("clears local authentication if cookie synchronization fails", async () => {
      mocks.clientMutate.mockResolvedValue({
        data: {
          oauthLogin: {
            ...originalTokens,
            user: originalUser,
          },
        },
      });

      vi.mocked(fetch)
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
        } as Response);

      await expect(
        oauthLogin("GOOGLE", {
          idToken: "google-id-token",
        })
      ).rejects.toThrow(
        "Login succeeded, but browser authentication cookies could not be synchronized"
      );

      expect(mocks.setAuth).toHaveBeenCalled();

      expect(fetch).toHaveBeenCalledTimes(2);

      expect(fetch).toHaveBeenLastCalledWith(
        "/api/auth/session",
        expect.objectContaining({
          method: "DELETE",
        })
      );

      expect(mocks.logout).toHaveBeenCalled();

      expect(mocks.state.accessToken).toBeNull();
      expect(mocks.state.refreshToken).toBeNull();
      expect(mocks.state.user).toBeNull();
    });

    it("rejects an incomplete OAuth payload", async () => {
      mocks.clientMutate.mockResolvedValue({
        data: {
          oauthLogin: {
            accessToken: "access-token",
          },
        },
      });

      await expect(
        oauthLogin("GOOGLE", {
          idToken: "google-id-token",
        })
      ).rejects.toThrow(
        "OAuth login returned an incomplete authentication payload"
      );

      expect(mocks.setAuth).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------
  // Token Refresh
  // -----------------------------------------------------------

  describe("refreshToken", () => {
    beforeEach(() => {
      mocks.state.accessToken = originalTokens.accessToken;
      mocks.state.refreshToken = originalTokens.refreshToken;
      mocks.state.user = originalUser;
    });

    it("refreshes tokens and synchronizes the new cookies", async () => {
      const refreshedTokens = {
        accessToken: "access-token-new",
        refreshToken: "refresh-token-new",
      };

      mocks.clientMutate.mockResolvedValue({
        data: {
          refreshToken: refreshedTokens,
        },
      });

      const result = await refreshToken();

      expect(result).toBe(true);

      expect(mocks.clientMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          mutation: "REFRESH_TOKEN",
          variables: {
            refreshToken: originalTokens.refreshToken,
          },
        })
      );

      expect(mocks.setAuth).toHaveBeenCalledWith({
        ...refreshedTokens,
        user: originalUser,
      });

      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/session",
        expect.objectContaining({
          method: "POST",
        })
      );

      expect(mocks.state.accessToken).toBe(
        refreshedTokens.accessToken
      );

      expect(mocks.state.refreshToken).toBe(
        refreshedTokens.refreshToken
      );
    });

    it("clears local authentication when refresh fails", async () => {
      mocks.clientMutate.mockRejectedValue(
        new Error("Refresh rejected")
      );

      const result = await refreshToken();

      expect(result).toBe(false);

      expect(mocks.logout).toHaveBeenCalled();

      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/session",
        expect.objectContaining({
          method: "DELETE",
        })
      );

      expect(mocks.state.accessToken).toBeNull();
      expect(mocks.state.refreshToken).toBeNull();
      expect(mocks.state.user).toBeNull();
    });

    it("clears authentication when refresh token is missing", async () => {
      mocks.state.refreshToken = null;

      const result = await refreshToken();

      expect(result).toBe(false);

      expect(mocks.clientMutate).not.toHaveBeenCalled();
      expect(mocks.logout).toHaveBeenCalled();

      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/session",
        expect.objectContaining({
          method: "DELETE",
        })
      );
    });
  });

  // -----------------------------------------------------------
  // Logout
  // -----------------------------------------------------------

  describe("logout", () => {
    beforeEach(() => {
      mocks.state.accessToken = originalTokens.accessToken;
      mocks.state.refreshToken = originalTokens.refreshToken;
      mocks.state.user = originalUser;
    });

    it("revokes the server session before clearing local authentication", async () => {
      mocks.clientMutate.mockResolvedValue({
        data: {
          logout: true,
        },
      });

      await logout();

      expect(mocks.clientMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          mutation: "LOGOUT",
        })
      );

      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/session",
        expect.objectContaining({
          method: "DELETE",
        })
      );

      // Backend logout must happen before cookie deletion.
      expect(
        mocks.clientMutate.mock.invocationCallOrder[0]
      ).toBeLessThan(
        vi.mocked(fetch).mock.invocationCallOrder[0]
      );

      expect(mocks.logout).toHaveBeenCalled();

      expect(mocks.clientClearStore).toHaveBeenCalled();

      expect(mocks.state.accessToken).toBeNull();
      expect(mocks.state.refreshToken).toBeNull();
      expect(mocks.state.user).toBeNull();

      expect(window.location.href).toBe("/");
    });

    it("still clears local authentication if server logout fails", async () => {
      mocks.clientMutate.mockRejectedValue(
        new Error("Server unavailable")
      );

      await logout();

      expect(mocks.clientMutate).toHaveBeenCalled();

      expect(fetch).toHaveBeenCalledWith(
        "/api/auth/session",
        expect.objectContaining({
          method: "DELETE",
        })
      );

      expect(mocks.logout).toHaveBeenCalled();
      expect(mocks.clientClearStore).toHaveBeenCalled();

      expect(mocks.state.accessToken).toBeNull();
      expect(mocks.state.refreshToken).toBeNull();
      expect(mocks.state.user).toBeNull();

      expect(window.location.href).toBe("/");
    });
  });
});
