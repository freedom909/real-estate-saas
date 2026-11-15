//frontend/__test__/app/components/TenantSwitcher.test.tsx


import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockApi = vi.hoisted(() => ({
  switchTenant: vi.fn(),
}));

const mockApollo = vi.hoisted(() => ({
  refetchQueries: vi.fn(),
}));

vi.mock("@/app/services/tenant.service", () => ({
  switchTenant: mockApi.switchTenant,
}));

vi.mock("@apollo/client/react", () => ({
  useApolloClient: () => mockApollo,
}));

import TenantSwitcher from "@/app/components/TenantSwitcher";
import { useTenantStore } from "@/app/store/tenant.store";

describe("TenantSwitcher", () => {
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

    mockApi.switchTenant.mockResolvedValue(true);
    mockApollo.refetchQueries.mockResolvedValue([]);

    useTenantStore.setState({
      activeTenantId: "tenant-1",
      availableTenants: tenants,
      isLoading: false,
      hasSynced: true,
    });
  });

  it("should not render when there are no tenants", () => {
    useTenantStore.setState({ availableTenants: [] });

    const { container } = render(<TenantSwitcher />);

    expect(container.firstChild).toBeNull();
  });

  it("should not render when there is only one tenant", () => {
    useTenantStore.setState({
      availableTenants: [tenants[0]],
    });

    const { container } = render(<TenantSwitcher />);

    expect(container.firstChild).toBeNull();
  });

  it("should display the active tenant name", () => {
    render(<TenantSwitcher />);

    expect(screen.getByText("Tokyo GuestHouse")).toBeTruthy();
  });

  it("should open the tenant list when clicked", () => {
    render(<TenantSwitcher />);

    fireEvent.click(screen.getByRole("button", {
      name: /Tokyo GuestHouse/,
    }));

    expect(screen.getByText("Osaka GuestHouse")).toBeTruthy();
    expect(screen.getByText("(active)")).toBeTruthy();
  });

  it("should switch tenant and refresh active queries", async () => {
    render(<TenantSwitcher />);

    fireEvent.click(screen.getByRole("button", {
      name: /Tokyo GuestHouse/,
    }));

    fireEvent.click(screen.getByRole("button", {
      name: /Osaka GuestHouse/,
    }));

    await waitFor(() => {
      expect(mockApi.switchTenant).toHaveBeenCalledWith("tenant-2");
      expect(useTenantStore.getState().activeTenantId).toBe("tenant-2");
    });

    expect(mockApollo.refetchQueries).toHaveBeenCalledWith({
      include: "active",
    });

    await waitFor(() => {
      expect(screen.getByRole("button", {
        name: /Osaka GuestHouse/,
      })).toBeTruthy();
    });

    expect(screen.queryByText("(active)")).toBeNull();
  });


it("should close the list without API call when selecting active tenant", () => {
  render(<TenantSwitcher />);

  // 打开租户列表
  fireEvent.click(screen.getByRole("button", {
    name: /Tokyo GuestHouse/,
  }));

  // 选择下拉列表中的当前租户
  const activeTenantButton = screen.getAllByRole("button", {
    name: /Tokyo GuestHouse/,
  })[1];

  fireEvent.click(activeTenantButton);

  expect(mockApi.switchTenant).not.toHaveBeenCalled();
  expect(screen.queryByText("Osaka GuestHouse")).toBeNull();
});


  it("should show error and keep current tenant when switching fails", async () => {
    mockApi.switchTenant.mockRejectedValue(
      new Error("Switch failed")
    );

    render(<TenantSwitcher />);

    fireEvent.click(screen.getByRole("button", {
      name: /Tokyo GuestHouse/,
    }));

    fireEvent.click(screen.getByRole("button", {
      name: /Osaka GuestHouse/,
    }));

    await waitFor(() => {
      expect(screen.getByText("Switch failed")).toBeTruthy();
    });

    expect(useTenantStore.getState().activeTenantId).toBe("tenant-1");
    expect(mockApollo.refetchQueries).not.toHaveBeenCalled();
  });



it("should apply dark mode styles when dark is true", () => {
  const { container } = render(<TenantSwitcher dark />);

  const button = screen.getByRole("button", {
    name: /Tokyo GuestHouse/,
  });

  expect(button.className).toContain("text-white");
  expect(button.className).toContain("hover:bg-gray-700");

  fireEvent.click(button);

  const dropdown = container.querySelector(".absolute.right-0.mt-1.w-56");

  expect(dropdown).not.toBeNull();
  expect(dropdown?.className).toContain("bg-gray-800");
  expect(dropdown?.className).toContain("border-gray-700");

  const osakaButton = screen.getByRole("button", {
    name: /Osaka GuestHouse/,
  });

  expect(osakaButton.className).toContain("hover:bg-gray-700");
});


it("should show switching state and disable buttons while API is pending", async () => {
  let resolveSwitch!: (value: boolean) => void;

  mockApi.switchTenant.mockReturnValue(
    new Promise((resolve) => {
      resolveSwitch = resolve;
    })
  );

  render(<TenantSwitcher />);

  fireEvent.click(screen.getByRole("button", {
    name: /Tokyo GuestHouse/,
  }));

  fireEvent.click(screen.getByRole("button", {
    name: /Osaka GuestHouse/,
  }));

  expect(screen.getByText("Switching...")).toBeTruthy();

  expect(screen.getByRole("button", {
    name: /Switching/,
  }).hasAttribute("disabled")).toBe(true);

  expect(screen.getAllByRole("button").every(
    (button) => button.hasAttribute("disabled")
  )).toBe(true);

  resolveSwitch(true);

  await waitFor(() => {
    expect(useTenantStore.getState().activeTenantId).toBe("tenant-2");
  });
});

});
