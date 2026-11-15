//frontend/__test__/app/bookings/booking-detail.test.tsx


import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import BookingDetailPage from "@/app/bookings/[id]/page";

const mockState = vi.hoisted(() => ({
  query: {
    data: undefined as any,
    loading: true,
    error: undefined as any,
    refetch: vi.fn(),
  },
  mutations: {
    cancelBooking: vi.fn(),
    confirmBooking: vi.fn(),
    checkInBooking: vi.fn(),
    completeBooking: vi.fn(),
    processPayment: vi.fn(),
  },
  auth: {
    user: {
      id: "user-1",
      role: "OWNER",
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
        membershipRole: "OWNER",
      },
    ],
  },
  params: {
    id: "booking-123",
  },
}));

vi.mock("next/navigation", () => ({
  useParams: () => mockState.params,
}));

vi.mock("@/app/components/navbar", () => ({
  default: () => <div>Mock Navbar</div>,
}));

vi.mock("@/app/store/auth.store", () => ({
  useAuthStore: () => mockState.auth,
}));

vi.mock("@/app/store/tenant.store", () => ({
  useTenantStore: (selector: (state: any) => any) =>
    selector(mockState.tenant),
}));

vi.mock("@/app/payments/paymentStatus.badge", () => ({
  default: ({ status }: { status: string }) => (
    <div>Payment Status: {status}</div>
  ),
}));

vi.mock("@apollo/client/react", () => ({
  useQuery: () => mockState.query,
  useMutation: (mutation: any) => {
    const mutationMap = [
      ["CancelBooking", mockState.mutations.cancelBooking],
      ["ConfirmBooking", mockState.mutations.confirmBooking],
      ["CheckInBooking", mockState.mutations.checkInBooking],
      ["CompleteBooking", mockState.mutations.completeBooking],
      ["ProcessPayment", mockState.mutations.processPayment],
    ];

    const matched = mutationMap.find(([name]) => {
      return (mutation as any)?.definitions?.[0]?.name?.value === name;
    });

    return [matched?.[1] ?? vi.fn()];
  },
}));

const mockBooking = {
  id: "booking-123",
  price: 20000,
  status: "PENDING",
  checkInDate: "2026-12-01T00:00:00.000Z",
  checkOutDate: "2026-12-03T00:00:00.000Z",
  listing: {
    title: "Tokyo Guest House",
    pricePerNight: 10000,
    pictures: [
      {
        url: "https://example.com/house.jpg",
        sortOrder: 0,
      },
    ],
  },
  payment: {
    id: "payment-123",
    status: "PENDING",
    amount: 20000,
  },
};

describe("BookingDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockState.query.data = undefined;
    mockState.query.loading = true;
    mockState.query.error = undefined;

    mockState.auth.user.role = "OWNER";

    mockState.tenant.activeTenantId = "tenant-1";
    mockState.tenant.availableTenants[0].membershipRole = "OWNER";
  });

  it("should display loading state", () => {
    mockState.query.loading = true;

    render(<BookingDetailPage />);

    expect(screen.getByText("Booking Detail")).not.toBeNull();
    expect(screen.getByText("Mock Navbar")).not.toBeNull();
  });

  it("should check in booking when OWNER clicks Check In", async () => {
  mockState.query.loading = false;
  mockState.query.data = {
    booking: {
      ...mockBooking,
      status: "PAID",
    },
  };

  mockState.mutations.checkInBooking.mockResolvedValue({
    data: {
      checkInBooking: {
        id: "booking-123",
        status: "CHECKED_IN",
        price: 20000,
        checkInDate: "2026-12-01T00:00:00.000Z",
        checkOutDate: "2026-12-03T00:00:00.000Z",
      },
    },
  });

  const { getByRole } = render(<BookingDetailPage />);

  const checkInButton = getByRole("button", {
    name: "Check In",
  });

  checkInButton.click();

  expect(mockState.mutations.checkInBooking).toHaveBeenCalledWith({
    variables: {
      id: "booking-123",
    },
  });
});

it("should complete stay when OWNER clicks Complete Stay", async () => {
  mockState.query.loading = false;
  mockState.query.data = {
    booking: {
      ...mockBooking,
      status: "CHECKED_IN",
    },
  };

  mockState.mutations.completeBooking.mockResolvedValue({
    data: {
      completeBooking: {
        id: "booking-123",
        status: "COMPLETED",
        price: 20000,
        checkInDate: "2026-12-01T00:00:00.000Z",
        checkOutDate: "2026-12-03T00:00:00.000Z",
      },
    },
  });

  const { getByRole } = render(<BookingDetailPage />);

  const completeButton = getByRole("button", {
    name: "Complete Stay",
  });

  completeButton.click();

  expect(mockState.mutations.completeBooking).toHaveBeenCalledWith({
    variables: {
      id: "booking-123",
    },
  });
});

it("should hide host actions from CUSTOMER", () => {
  mockState.query.loading = false;
  mockState.query.data = {
    booking: mockBooking,
  };

  mockState.auth.user.role = "CUSTOMER";
  mockState.tenant.activeTenantId = "tenant";

  const { queryByRole } = render(<BookingDetailPage />);

  expect(
    queryByRole("button", { name: "Confirm Booking" })
  ).toBeNull();

  expect(
    queryByRole("button", { name: "Check In" })
  ).toBeNull();

  expect(
    queryByRole("button", { name: "Complete Stay" })
  ).toBeNull();
});

  it("should display booking not found when booking is missing", () => {
    mockState.query.loading = false;
    mockState.query.data = undefined;

    render(<BookingDetailPage />);

    expect(screen.getByText("Booking not found.")).not.toBeNull();
  });

  it("should display booking details correctly", () => {
    mockState.query.loading = false;
    mockState.query.data = {
      booking: mockBooking,
    };

    render(<BookingDetailPage />);

    expect(screen.getByText("Tokyo Guest House")).not.toBeNull();
    expect(screen.getByText("PENDING")).not.toBeNull();
    expect(screen.getByText("booking-123")).not.toBeNull();

    expect(screen.getByText("Total Amount")).not.toBeNull();
    expect(screen.getByText("¥20,000")).not.toBeNull();
    expect(screen.getByText("2 nights")).not.toBeNull();
  });

  it("should cancel booking when OWNER confirms cancellation", async () => {
  mockState.query.loading = false;
  mockState.query.data = {
    booking: mockBooking,
  };

  mockState.mutations.cancelBooking.mockResolvedValue({
    data: {
      cancelBooking: {
        code: "SUCCESS",
        success: true,
        message: "Booking cancelled",
        booking: {
          id: "booking-123",
          status: "CANCELLED",
          price: 20000,
          checkInDate: "2026-12-01T00:00:00.000Z",
          checkOutDate: "2026-12-03T00:00:00.000Z",
        },
      },
    },
  });

  const confirmSpy = vi
    .spyOn(window, "confirm")
    .mockReturnValue(true);

  const { getByRole } = render(<BookingDetailPage />);

  const cancelButton = getByRole("button", {
    name: "Cancel Booking",
  });

  cancelButton.click();

  expect(confirmSpy).toHaveBeenCalledWith(
    "Are you sure you want to cancel this booking?"
  );

  expect(mockState.mutations.cancelBooking).toHaveBeenCalledWith({
    variables: {
      id: "booking-123",
    },
  });

  confirmSpy.mockRestore();
});

it("should not cancel booking when OWNER rejects cancellation", () => {
  mockState.query.loading = false;
  mockState.query.data = {
    booking: mockBooking,
  };

  const confirmSpy = vi
    .spyOn(window, "confirm")
    .mockReturnValue(false);

  const { getByRole } = render(<BookingDetailPage />);

  const cancelButton = getByRole("button", {
    name: "Cancel Booking",
  });

  cancelButton.click();

  expect(confirmSpy).toHaveBeenCalledWith(
    "Are you sure you want to cancel this booking?"
  );

  expect(
    mockState.mutations.cancelBooking
  ).not.toHaveBeenCalled();

  confirmSpy.mockRestore();
});

it("should confirm booking when OWNER clicks Confirm Booking", async () => {
  mockState.query.loading = false;
  mockState.query.data = {
    booking: mockBooking,
  };

  mockState.mutations.confirmBooking.mockResolvedValue({
    data: {
      confirmBooking: {
        id: "booking-123",
        status: "CONFIRMED",
      },
    },
  });

  const { getByRole } = render(<BookingDetailPage />);

  const confirmButton = getByRole("button", {
    name: "Confirm Booking",
  });

  confirmButton.click();

  expect(
    mockState.mutations.confirmBooking
  ).toHaveBeenCalledWith({
    variables: {
      id: "booking-123",
    },
  });
});
});
