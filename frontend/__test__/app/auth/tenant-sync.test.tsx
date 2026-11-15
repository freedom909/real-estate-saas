//frontend/__test__/app/auth/tenant-sync.test.tsx


import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockAuth = vi.hoisted(() => ({
  userId: "user-1" as string | null,
}));

const mockApi = vi.hoisted(() => ({
  getAvailableTenants: vi.fn(),
  getActiveTenant: vi.fn(),
  switchTenant: vi.fn(),
}));

vi.mock("@/app/store/auth.store", () => ({
  useAuthStore: (selector: (state: any) => any) =>
    selector({ user: { id: mockAuth.userId } }),
}));

vi.mock("@/app/services/tenant.service", () => ({
  getAvailableTenants: mockApi.getAvailableTenants,
  getActiveTenant: mockApi.getActiveTenant,
  switchTenant: mockApi.switchTenant,
}));

import TenantSync from "@/app/auth/tenant-sync";
import { useTenantStore } from "@/app/store/tenant.store";

describe("TenantSync", () => {
  const tenants = [
    {
      id: "tenant-1",
      name: "Tokyo GuestHouse",
      slug: "tokyo",
      status: "ACTIVE",
      membershipRole: "OWNER",
    },
    {
      id: "tenant-2",
      name: "Osaka GuestHouse",
      slug: "osaka",
      status: "ACTIVE",
      membershipRole: "HOST",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();

    mockAuth.userId = "user-1";

    mockApi.getAvailableTenants.mockResolvedValue(tenants);
    mockApi.getActiveTenant.mockResolvedValue(null);
    mockApi.switchTenant.mockResolvedValue(true);

    useTenantStore.setState({
      activeTenantId: null,
      availableTenants: [],
      isLoading: false,
      hasSynced: false,
    });
  });

  it("should mark sync complete when user is not logged in", async () => {
    mockAuth.userId = null;

    render(<TenantSync />);

    await waitFor(() => {
      expect(useTenantStore.getState().hasSynced).toBe(true);
    });

    expect(mockApi.getAvailableTenants).not.toHaveBeenCalled();
  });

  it("should use valid active tenant returned by backend", async () => {
    mockApi.getActiveTenant.mockResolvedValue("tenant-2");

    render(<TenantSync />);

    await waitFor(() => {
      expect(useTenantStore.getState().activeTenantId).toBe("tenant-2");
      expect(useTenantStore.getState().hasSynced).toBe(true);
    });

    expect(useTenantStore.getState().availableTenants).toEqual(tenants);
    expect(mockApi.switchTenant).not.toHaveBeenCalled();
  });

  it("should restore valid local active tenant when backend has no selection", async () => {
    useTenantStore.setState({ activeTenantId: "tenant-2" });

    render(<TenantSync />);

    await waitFor(() => {
      expect(useTenantStore.getState().activeTenantId).toBe("tenant-2");
      expect(useTenantStore.getState().hasSynced).toBe(true);
    });

    expect(mockApi.switchTenant).toHaveBeenCalledWith("tenant-2");
  });

  it("should select the first tenant when no valid selection exists", async () => {
    useTenantStore.setState({ activeTenantId: "invalid-tenant" });

    render(<TenantSync />);

    await waitFor(() => {
      expect(useTenantStore.getState().activeTenantId).toBe("tenant-1");
      expect(useTenantStore.getState().hasSynced).toBe(true);
    });

    expect(mockApi.switchTenant).toHaveBeenCalledWith("tenant-1");
  });

  it("should not update tenant state after component unmounts", async () => {
  let resolveTenants!: (value: typeof tenants) => void;

  mockApi.getAvailableTenants.mockReturnValue(
    new Promise((resolve) => {
      resolveTenants = resolve;
    })
  );

  const { unmount } = render(<TenantSync />);

  await waitFor(() => {
    expect(useTenantStore.getState().isLoading).toBe(true);
  });

  // 模拟用户离开页面
  unmount();

  // 模拟 API 在组件卸载后才返回
  await act(async () => {
    resolveTenants(tenants);
    await Promise.resolve();
  });

  const state = useTenantStore.getState();
  expect(state.availableTenants).toEqual([]);
  expect(state.activeTenantId).toBeNull();
  expect(state.hasSynced).toBe(false);
});
  it("should handle empty tenant list", async () => {
    mockApi.getAvailableTenants.mockResolvedValue([]);

    render(<TenantSync />);
    await waitFor(() => {
      expect(useTenantStore.getState().hasSynced).toBe(true);
    });

    expect(useTenantStore.getState().activeTenantId).toBeNull();
    expect(useTenantStore.getState().availableTenants).toEqual([]);
    expect(mockApi.switchTenant).not.toHaveBeenCalled();
  });

  it("should finish sync when API request fails", async () => {
    mockApi.getAvailableTenants.mockRejectedValue(
      new Error("API unavailable")
    );
    render(<TenantSync />);
    await waitFor(() => {
      expect(useTenantStore.getState().hasSynced).toBe(true);
      expect(useTenantStore.getState().isLoading).toBe(false);
    });
    expect(useTenantStore.getState().activeTenantId).toBeNull();
  });
});
