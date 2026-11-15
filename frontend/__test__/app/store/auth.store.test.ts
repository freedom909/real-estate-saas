//frontend/__test__/app/store/auth.store.test.ts


import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/app/store/auth.store";

describe("Auth Store", () => {
  const authPayload = {
    accessToken: "access-token-123",
    refreshToken: "refresh-token-456",
    user: {
      id: "user-1",
      email: "test@example.com",
      role: "OWNER" as const,
      name: "Test User",
      picture: "https://example.com/avatar.png",
    },
  };

  beforeEach(() => {
    localStorage.clear();

    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      _hasHydrated: false,
      status: null,
      challengeId: null,
    });
  });

  it("should have correct initial state", () => {
    const state = useAuthStore.getState();

    expect(state.accessToken).toBeNull();
    expect(state.refreshToken).toBeNull();
    expect(state.user).toBeNull();
    expect(state._hasHydrated).toBe(false);
    expect(state.status).toBeNull();
    expect(state.challengeId).toBeNull();
  });

  it("should save authentication data with setAuth", () => {
    useAuthStore.getState().setAuth(authPayload);

    const state = useAuthStore.getState();

    expect(state.accessToken).toBe("access-token-123");
    expect(state.refreshToken).toBe("refresh-token-456");
    expect(state.user).toEqual(authPayload.user);
  });

  it("should update user without changing tokens", () => {
    useAuthStore.getState().setAuth(authPayload);

    const newUser = {
      ...authPayload.user,
      name: "Updated User",
    };

    useAuthStore.getState().setUser(newUser);

    const state = useAuthStore.getState();

    expect(state.user?.name).toBe("Updated User");
    expect(state.accessToken).toBe("access-token-123");
    expect(state.refreshToken).toBe("refresh-token-456");
  });

  it("should clear authentication data with logout", () => {
    useAuthStore.getState().setAuth(authPayload);

    useAuthStore.getState().logout();

    const state = useAuthStore.getState();

    expect(state.accessToken).toBeNull();
    expect(state.refreshToken).toBeNull();
    expect(state.user).toBeNull();
    expect(state.status).toBeNull();
    expect(state.challengeId).toBeNull();
  });

  it("should clear authentication data with clear", () => {
    useAuthStore.getState().setAuth(authPayload);

    useAuthStore.getState().clear();

    const state = useAuthStore.getState();

    expect(state.accessToken).toBeNull();
    expect(state.refreshToken).toBeNull();
    expect(state.user).toBeNull();
    expect(state.status).toBeNull();
    expect(state.challengeId).toBeNull();
  });

  it("should update hydration state", () => {
    useAuthStore.getState()._setHasHydrated(true);

    expect(useAuthStore.getState()._hasHydrated).toBe(true);
  });

  it("should persist authentication data to localStorage", () => {
    useAuthStore.getState().setAuth(authPayload);

    const saved = localStorage.getItem("auth-storage");

    expect(saved).not.toBeNull();

    const parsed = JSON.parse(saved!);

    expect(parsed.state.accessToken).toBe("access-token-123");
    expect(parsed.state.refreshToken).toBe("refresh-token-456");
    expect(parsed.state.user).toEqual(authPayload.user);
  });

  it("should preserve hydration state when logout is called", () => {
    useAuthStore.getState()._setHasHydrated(true);

    useAuthStore.getState().logout();

    expect(useAuthStore.getState()._hasHydrated).toBe(true);
  });


it("should restore authentication data from localStorage during hydration", async () => {
  // 先重置 Store，避免重置操作覆盖模拟数据
  useAuthStore.setState({
    accessToken: null,
    refreshToken: null,
    user: null,
    _hasHydrated: false,
  });

  // 再写入模拟的浏览器持久化数据
  localStorage.setItem(
    "auth-storage",
    JSON.stringify({
      state: {
        accessToken: "restored-access-token",
        refreshToken: "restored-refresh-token",
        user: {
          id: "restored-user",
          email: "restored@example.com",
          role: "OWNER",
          name: "Restored User",
        },
      },
      version: 0,
    })
  );

  // 执行真正的 Hydration
  await useAuthStore.persist.rehydrate();

  const state = useAuthStore.getState();

  expect(state.accessToken).toBe("restored-access-token");
  expect(state.refreshToken).toBe("restored-refresh-token");

  expect(state.user).toEqual({
    id: "restored-user",
    email: "restored@example.com",
    role: "OWNER",
    name: "Restored User",
  });

  expect(state._hasHydrated).toBe(true);
});


});
