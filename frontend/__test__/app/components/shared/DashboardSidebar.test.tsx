// __test__/app/components/shared/DashboardSidebar.test.tsx


import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardSidebar from "@/app/components/shared/DashboardSidebar";

// 测试用的模拟 Store
const mockStores = vi.hoisted(() => ({
  auth: {
    user: {
      role: "CUSTOMER",
      name: "Test User",
      email: "test@example.com",
    },
  },
  tenant: {
    activeTenantId: "tenant-1",
    availableTenants: [
      {
        id: "tenant-1",
        name: "Test Tenant",
        slug: "test",
        status: "ACTIVE",
        membershipRole: "CUSTOMER" as string | null,
      },
    ],
  },
}));

// 模拟 Next.js Link
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// 模拟 Next.js 路由
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}));

// 模拟认证 Store
vi.mock("@/app/store/auth.store", () => ({
  useAuthStore: (selector: (state: any) => any) =>
    selector(mockStores.auth),
}));

// 模拟 Tenant Store
vi.mock("@/app/store/tenant.store", () => ({
  useTenantStore: (selector: (state: any) => any) =>
    selector(mockStores.tenant),
}));

describe("DashboardSidebar - Calendar visibility", () => {
  beforeEach(() => {
    mockStores.auth.user.role = "CUSTOMER";

    mockStores.tenant.activeTenantId = "tenant-1";
    mockStores.tenant.availableTenants[0].membershipRole = "CUSTOMER";
  });

  const renderSidebar = () => {
    render(
      <DashboardSidebar
        title="Test Dashboard"
        navItems={[
          {
            href: "/dashboard",
            label: "Dashboard",
            icon: "🏠",
          },
        ]}
      />
    );
  };

  it.each([
    ["Tenant OWNER", "CUSTOMER", "OWNER", true],
    ["Tenant HOST", "CUSTOMER", "HOST", true],
    ["Tenant STAFF", "CUSTOMER", "STAFF", false],
    ["Tenant AGENT", "CUSTOMER", "AGENT", false],
    ["Tenant CUSTOMER", "CUSTOMER", "CUSTOMER", false],
    ["Global ADMIN", "ADMIN", null, true],
    ["Global SUPER_ADMIN", "SUPER_ADMIN", null, true],
  ])("%s: Calendar visibility should be %s", (_name, globalRole, membershipRole, expected) => {
    mockStores.auth.user.role = globalRole;

    mockStores.tenant.availableTenants[0].membershipRole =  membershipRole ?? null;

    renderSidebar();

    const calendarLink = screen.queryByRole("link", {
      name: /Calendar/i,
    });

if (expected) {
  expect(calendarLink).not.toBeNull();
  expect(calendarLink?.getAttribute("href")).toBe("/host/calendar");
} else {
  expect(calendarLink).toBeNull();
}
  });
});
