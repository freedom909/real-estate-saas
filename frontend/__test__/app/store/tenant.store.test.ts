// __test__/app/store/tenant.store.test.ts
// =========================
// Tenant Store Test
// =========================


import { beforeEach, describe, expect, it } from "vitest";
import { useTenantStore } from "@/app/store/tenant.store";

describe("Tenant Store", () => {
  beforeEach(() => {
    localStorage.removeItem("tenant-storage");

    useTenantStore.setState({
      activeTenantId: null,
      availableTenants: [],
      isLoading: false,
      hasSynced: false,
    });
  });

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

  it("should initialize with default state", () => {
    const state = useTenantStore.getState();

    expect(state.activeTenantId).toBeNull();
    expect(state.availableTenants).toEqual([]);
    expect(state.isLoading).toBe(false);
    expect(state.hasSynced).toBe(false);
  });

  it("should set the active tenant", () => {
    useTenantStore.getState().setActiveTenant("tenant-1");

    expect(useTenantStore.getState().activeTenantId).toBe("tenant-1");
  });

  it("should update available tenants", () => {
    useTenantStore.getState().setAvailableTenants(tenants);

    expect(useTenantStore.getState().availableTenants).toEqual(tenants);
    expect(useTenantStore.getState().availableTenants).toHaveLength(2);
  });

  it("should update loading state", () => {
    useTenantStore.getState().setIsLoading(true);

    expect(useTenantStore.getState().isLoading).toBe(true);
  });

  it("should update tenant sync state", () => {
    useTenantStore.getState().setHasSynced(true);

    expect(useTenantStore.getState().hasSynced).toBe(true);
  });

  it("should clear all tenant state", () => {
    const store = useTenantStore.getState();

    store.setActiveTenant("tenant-1");
    store.setAvailableTenants(tenants);
    store.setIsLoading(true);
    store.setHasSynced(true);

    useTenantStore.getState().clearTenant();

    const state = useTenantStore.getState();

    expect(state.activeTenantId).toBeNull();
    expect(state.availableTenants).toEqual([]);
    expect(state.isLoading).toBe(false);
    expect(state.hasSynced).toBe(false);
  });

  it("should persist tenant data but exclude hasSynced", () => {
    const store = useTenantStore.getState();

    store.setActiveTenant("tenant-1");
    store.setAvailableTenants(tenants);
    store.setIsLoading(true);
    store.setHasSynced(true);

    const saved = localStorage.getItem("tenant-storage");

    expect(saved).not.toBeNull();

    const persistedState = JSON.parse(saved!).state;

    expect(persistedState.activeTenantId).toBe("tenant-1");
    expect(persistedState.availableTenants).toEqual(tenants);
    expect(persistedState.isLoading).toBe(true);
    expect(persistedState).not.toHaveProperty("hasSynced");
  });
});
