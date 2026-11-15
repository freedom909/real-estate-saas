//frontend/__test__/app/components/shared/RoleGuard.test.tsx


import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RoleGuard from "@/app/components/shared/RoleGuard";

const mockState = vi.hoisted(() => ({
  auth: {
    accessToken: null as string | null,
    user: {
      role: null as string | null,
    },
    _hasHydrated: true,
  },
  tenant: {
    activeTenantId: "tenant-1" as string | null,
    availableTenants: [
      {
        id: "tenant-1",
        name: "Test Tenant",
        slug: "test",
        status: "ACTIVE",
        membershipRole: null as string | null,
      },
    ],
    hasSynced: true,
  },
  router: {
    replace: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockState.router,
}));

vi.mock("@/app/store/auth.store", () => ({
  useAuthStore: (selector: (state: any) => any) =>
    selector(mockState.auth),
}));

vi.mock("@/app/store/tenant.store", () => ({
  useTenantStore: (selector: (state: any) => any) =>
    selector(mockState.tenant),
}));

describe("RoleGuard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockState.auth.accessToken = "test-token";
    mockState.auth.user.role = "CUSTOMER";
    mockState.auth._hasHydrated = true;

    mockState.tenant.activeTenantId = "tenant-1";
    mockState.tenant.availableTenants[0].membershipRole = null;
    mockState.tenant.hasSynced = true;
  });

  const renderGuard = (allowedRoles: string[], fallback?: string) => {
    render(
      <RoleGuard
        allowedRoles={allowedRoles as any}
        fallback={fallback}
      >
        <div>Protected content</div>
      </RoleGuard>
    );
  };

  it("should allow access when global role matches", async () => {
    mockState.auth.user.role = "ADMIN";

    renderGuard(["ADMIN"]);

    expect(await screen.findByText("Protected content")).not.toBeNull();
  });

  it("should allow access when tenant membership role matches", async () => {
    mockState.auth.user.role = "CUSTOMER";
    mockState.tenant.availableTenants[0].membershipRole = "OWNER";

    renderGuard(["OWNER"]);

    expect(await screen.findByText("Protected content")).not.toBeNull();
  });

  it("should redirect when neither role matches", async () => {
    mockState.auth.user.role = "CUSTOMER";
    mockState.tenant.availableTenants[0].membershipRole = "STAFF";

    renderGuard(["OWNER"]);

    await waitFor(() => {
      expect(mockState.router.replace).toHaveBeenCalledWith("/dashboard");
    });

    expect(screen.queryByText("Protected content")).toBeNull();
  });

  it("should redirect to login when access token is missing", async () => {
    mockState.auth.accessToken = null;

    renderGuard(["OWNER"]);

    await waitFor(() => {
      expect(mockState.router.replace).toHaveBeenCalledWith("/login");
    });
  });

  it("should show Loading while tenant sync is incomplete", () => {
    mockState.tenant.hasSynced = false;

    renderGuard(["OWNER"]);

    expect(screen.getByText("Loading...")).not.toBeNull();
    expect(mockState.router.replace).not.toHaveBeenCalled();
  });

  it("should show Loading while auth store is not hydrated", () => {
    mockState.auth._hasHydrated = false;

    renderGuard(["OWNER"]);

    expect(screen.getByText("Loading...")).not.toBeNull();
    expect(mockState.router.replace).not.toHaveBeenCalled();
  });
});
