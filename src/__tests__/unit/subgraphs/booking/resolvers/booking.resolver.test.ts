import "reflect-metadata";
import { describe, it, expect, beforeEach, jest } from "@jest/globals";

// Mock tokens
jest.mock("@/modules/tokens/booking.tokens", () => ({
  TOKENS_BOOKING: {
    repository: { bookingRepository: Symbol.for("BookingRepository") },
    usecase: {
      getBookingUseCase: Symbol.for("GetBookingUseCase"),
      cancelBookingUseCase: Symbol.for("CancelBookingUseCase"),
      confirmBookingUseCase: Symbol.for("ConfirmBookingUseCase"),
      createBookingUseCase: Symbol.for("CreateBookingUseCase"),
      completeBookingUseCase: Symbol.for("CompleteBookingUseCase"),
      updateBookingUseCase: Symbol.for("UpdateBookingUseCase"),
      checkInBookingUseCase: Symbol.for("CheckInBookingUseCase"),
    },
  },
}));

jest.mock("@/modules/tokens/event.bus.token", () => ({
  TOKENS_EVENT_BUS: { eventBus: Symbol.for("EventBus") },
}));

jest.mock("@/modules/tokens/calendar.tokens", () => ({
  TOKENS_CALENDAR: {
    usecase: {
      releaseSlotUseCase: Symbol.for("ReleaseSlotUseCase"),
      reserveSlotUseCase: Symbol.for("ReserveSlotUseCase"),
    },
  },
}));

jest.mock("tsyringe", () => ({
  container: {
    resolve: jest.fn(),
  },
}));



// Mock withAuthorization to pass through directly to resolver
// This lets us test the resolver logic without the RBAC layer
const mockAuthorizationConfigs: Array<{
  action: unknown;
  resource: unknown;
  options: any;
}> = [];

jest.mock("@/infrastructure/auth/withAuthorization", () => ({
  withAuthorization: jest.fn(
    (action, resource, resolverFn, options) => {
      mockAuthorizationConfigs.push({
        action,
        resource,
        options,
      });

      return resolverFn;
    }
  ),
}));

jest.mock("@/infrastructure/auth/require.auth", () => ({
  requireAuth: jest.fn(),
}));

const mockListingModel = {
  findAll: jest.fn<(...args: any[]) => Promise<any[]>>(),
};

jest.mock("@/core/listing/infrastructure/models/listing.model", () => {
  return {
    __esModule: true,
    default: mockListingModel,
  };
});

import { resolvers } from "@/subgraphs/booking/resolvers";
import { container } from "tsyringe";
import { requireAuth } from "@/infrastructure/auth/require.auth";
import { withAuthorization } from "@/infrastructure/auth/withAuthorization";
import { Action, Resource } from "@/rbac/types";

const mockedRequireAuth = requireAuth as unknown as jest.MockedFunction<
    (...args: any[]) => Promise<any>
  >;
  const mockedWithAuthorization = withAuthorization as unknown as jest.Mock;
describe("Booking Resolvers", () => {
  let mockBookingRepo: any;
  let mockGetBookingUseCase: any;
  let mockCancelBookingUseCase: any;

  beforeEach(() => {
    jest.clearAllMocks();

    mockBookingRepo = {
      findById: jest.fn(),
      save: jest.fn(),
      findByCustomerId: jest.fn(),
      findByListingIds: jest.fn(),
      findByTenantId: jest.fn(),
      findAll: jest.fn(),
    };
    mockGetBookingUseCase = { execute: jest.fn() };
    mockCancelBookingUseCase = { execute: jest.fn() };

    (container.resolve as jest.Mock).mockImplementation((token: symbol) => {
      if (token === Symbol.for("BookingRepository")) return mockBookingRepo;
      if (token === Symbol.for("GetBookingUseCase")) return mockGetBookingUseCase;
      if (token === Symbol.for("CancelBookingUseCase")) return mockCancelBookingUseCase;
      return null;
    });
  });

  describe("cancelBooking resolver", () => {
    it("should call cancelBookingUseCase with correct args", async () => {
      const mockBooking = {
        id: "booking-1",
        listingId: "listing-1",
        customerId: "customer-1",
        status: "CONFIRMED",
      };
      mockCancelBookingUseCase.execute.mockResolvedValue({ ...mockBooking, status: "CANCELLED" });

      const context = {
        user: { userId: "customer-1", role: "CUSTOMER" },
      };

      const result = await (resolvers as any).Mutation.cancelBooking(
        null,
        { id: "booking-1", reason: "change of plans" },
        context
      );

      expect(mockCancelBookingUseCase.execute).toHaveBeenCalledWith("booking-1", "change of plans");
      expect(result.success).toBe(true);
      expect(result.booking.status).toBe("CANCELLED");
    });
  });


describe("confirmBooking authorization ownership", () => {
  it("should use booking.customerId as the confirmation resource owner", async () => {
    const booking = {
      id: "booking-1",
      listingId: "listing-1",
      customerId: "customer-001",
    };

    mockBookingRepo.findById.mockResolvedValue(booking);

    // Find the CONFIRM + BOOKING authorization configuration.
    const authorizationConfig = mockAuthorizationConfigs.find(
      (config) =>
        config.action === Action.CONFIRM &&
        config.resource === Resource.BOOKING
    );

    expect(authorizationConfig).toBeDefined();

    const options = authorizationConfig!.options as {
      resolveOwnerId: (
        context: any,
        args: { id: string }
      ) => Promise<string | null>;
    };

    // Execute the actual ownership resolver callback.
    const ownerId = await options.resolveOwnerId(
      {},
      { id: "booking-1" }
    );

    expect(mockBookingRepo.findById).toHaveBeenCalledWith("booking-1");
    expect(ownerId).toBe("customer-001");
    expect(ownerId).not.toBe("listing-owner-001");
  });

  it("should return null when booking does not exist", async () => {
    mockBookingRepo.findById.mockResolvedValue(null);

const authorizationConfig = mockAuthorizationConfigs.find(
  (config) =>
    config.action === Action.CONFIRM &&
    config.resource === Resource.BOOKING
);

expect(authorizationConfig).toBeDefined();

const options = authorizationConfig!.options as {
  resolveOwnerId: (
    context: any,
    args: { id: string }
  ) => Promise<string | null>;
};

    const ownerId = await options.resolveOwnerId(
      {},
      { id: "missing-booking" }
    );

    expect(ownerId).toBeNull();
  });
});


  describe("booking query", () => {
    it("should return a booking by ID", async () => {
      const mockBooking = { id: "booking-1", status: "CONFIRMED" };
      mockGetBookingUseCase.execute.mockResolvedValue(mockBooking);

      const result = await (resolvers as any).Query.booking(
  null,
  { id: "booking-1" },
  {
    user: {
      userId: "customer-1",
      role: "CUSTOMER",
    },
  }
);

      expect(mockGetBookingUseCase.execute).toHaveBeenCalledWith("booking-1");
      expect(result).toEqual(mockBooking);
    });

    it("should return null when booking not found", async () => {
      mockGetBookingUseCase.execute.mockResolvedValue(null);

      const result = await (resolvers as any).Query.booking(
  null,
  { id: "missing" },
  {
    user: {
      userId: "customer-1",
      role: "CUSTOMER",
    },
  }
);

      expect(result).toBeNull();
    });
  });

  describe("myBookings query", () => {
    it("should return customer's own bookings", async () => {
      const mockBookings = [
        { id: "booking-1", customerId: "customer-1" },
        { id: "booking-2", customerId: "customer-1" },
      ];
      mockedRequireAuth.mockResolvedValue({
        userId: "customer-1",
        role: "CUSTOMER",
      });
      // New behavior: every non-admin also gets bookings on owned listings;
      // a pure customer owns no listings, so only their own bookings return.
      mockListingModel.findAll.mockResolvedValue([]);
      mockBookingRepo.findByListingIds.mockResolvedValue([]);
      mockBookingRepo.findByCustomerId.mockResolvedValue(mockBookings);

      const result = await (resolvers as any).Query.myBookings(
        null,
        {},
        { user: { userId: "customer-1", role: "CUSTOMER" } }
      );

      expect(result).toEqual(mockBookings);
    });

    it("should return listing-owner bookings even when global role is CUSTOMER", async () => {
      // Regression: host with globalRole CUSTOMER must still see bookings
      // on their listings (JWT role never reflects tenant membership role).
      const ownerBookings = [{ id: "booking-1", customerId: "guest-1" }];
      mockedRequireAuth.mockResolvedValue({
        userId: "gifu-1",
        role: "CUSTOMER",
      });
      mockListingModel.findAll.mockResolvedValue([{ id: "listing-1" }]);
      mockBookingRepo.findByListingIds.mockResolvedValue(ownerBookings);
      mockBookingRepo.findByCustomerId.mockResolvedValue([]);

      const result = await (resolvers as any).Query.myBookings(
        null,
        {},
        { user: { userId: "gifu-1", role: "CUSTOMER" } }
      );

      expect(result).toEqual(ownerBookings);
    });

    it("should return host's listings bookings + own bookings", async () => {
      const ownerBookings = [{ id: "booking-1", customerId: "guest-1" }];
      const customerBookings = [{ id: "booking-2", customerId: "host-1" }];
      mockedRequireAuth.mockResolvedValue({
        userId: "host-1",
        role: "HOST",
      });
      mockListingModel.findAll.mockResolvedValue([
        { id: "listing-1" },
        { id: "listing-2" },
      ]);
      mockBookingRepo.findByListingIds.mockResolvedValue(ownerBookings);
      mockBookingRepo.findByCustomerId.mockResolvedValue(customerBookings);

      const result = await (resolvers as any).Query.myBookings(
        null,
        {},
        { user: { userId: "host-1", role: "HOST" } }
      );

      expect(result).toHaveLength(2);
      expect(mockListingModel.findAll).toHaveBeenCalledWith({
        where: { ownerId: "host-1" },
        attributes: ["id"],
      });
    });

    it("should return all bookings for admin", async () => {
      const allBookings = [
        { id: "booking-1" },
        { id: "booking-2" },
        { id: "booking-3" },
      ];
      mockedRequireAuth.mockResolvedValue({
        userId: "admin-1",
        role: "ADMIN",
      });
      mockBookingRepo.findAll.mockResolvedValue({ items: allBookings });

      const result = await (resolvers as any).Query.myBookings(
        null,
        {},
        { user: { userId: "admin-1", role: "ADMIN" } }
      );

      expect(result).toEqual(allBookings);
      expect(mockBookingRepo.findAll).toHaveBeenCalledWith({ page: 1, limit: 1000 });
    });

    it("should deduplicate bookings when host is also a customer", async () => {
      const sharedBooking = { id: "booking-1", customerId: "host-1" };
      const ownerBookings = [sharedBooking];
      const customerBookings = [sharedBooking, { id: "booking-2", customerId: "host-1" }];
      mockedRequireAuth.mockResolvedValue({
        userId: "host-1",
        role: "HOST",
      });
      mockListingModel.findAll.mockResolvedValue([{ id: "listing-1" }]);
      mockBookingRepo.findByListingIds.mockResolvedValue(ownerBookings);
      mockBookingRepo.findByCustomerId.mockResolvedValue(customerBookings);

      const result = await (resolvers as any).Query.myBookings(
        null,
        {},
        { user: { userId: "host-1", role: "HOST" } }
      );

      // Should deduplicate booking-1
      expect(result).toHaveLength(2);
      const ids = result.map((b: any) => b.id);
      expect(ids.filter((id: string) => id === "booking-1")).toHaveLength(1);
    });
  });

  describe("bookingsForTenant query", () => {
    it("should return bookings for tenants of the caller's listings", async () => {
      const tenantBookings = [
        { id: "booking-1", status: "PENDING", tenantId: "tenant-1" },
        { id: "booking-2", status: "CONFIRMED", tenantId: "tenant-1" },
      ];
      mockedRequireAuth.mockResolvedValue({
        userId: "gifu-1",
        role: "CUSTOMER",
      });
      mockListingModel.findAll.mockResolvedValue([
        { id: "listing-1", tenantId: "tenant-1" },
      ]);
      mockBookingRepo.findByTenantId.mockResolvedValue(tenantBookings);

      const result = await (resolvers as any).Query.bookingsForTenant(
        null,
        {},
        { user: { userId: "gifu-1", role: "CUSTOMER" } }
      );

      expect(mockBookingRepo.findByTenantId).toHaveBeenCalledWith("tenant-1");
      expect(result).toEqual(tenantBookings);
    });

    it("should filter by status when provided", async () => {
      mockedRequireAuth.mockResolvedValue({
        userId: "gifu-1",
        role: "CUSTOMER",
      });
      mockListingModel.findAll.mockResolvedValue([
        { id: "listing-1", tenantId: "tenant-1" },
      ]);
      mockBookingRepo.findByTenantId.mockResolvedValue([
        { id: "booking-1", status: "PENDING" },
        { id: "booking-2", status: "CONFIRMED" },
      ]);

      const result = await (resolvers as any).Query.bookingsForTenant(
        null,
        { status: "PENDING" },
        { user: { userId: "gifu-1", role: "CUSTOMER" } }
      );

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("booking-1");
    });

    it("should throw when a non-admin queries a foreign tenant", async () => {
      mockedRequireAuth.mockResolvedValue({
        userId: "gifu-1",
        role: "CUSTOMER",
      });
      mockListingModel.findAll.mockResolvedValue([
        { id: "listing-1", tenantId: "tenant-1" },
      ]);

      await expect(
        (resolvers as any).Query.bookingsForTenant(
          null,
          { tenantId: "other-tenant" },
          { user: { userId: "gifu-1", role: "CUSTOMER" } }
        )
      ).rejects.toThrow(/Forbidden/);
      expect(mockBookingRepo.findByTenantId).not.toHaveBeenCalled();
    });

    it("should allow admin to query any tenant", async () => {
      mockedRequireAuth.mockResolvedValue({
        userId: "admin-1",
        role: "ADMIN",
      });
      mockListingModel.findAll.mockResolvedValue([]);
      mockBookingRepo.findByTenantId.mockResolvedValue([
        { id: "booking-1", tenantId: "tenant-1" },
      ]);

      const result = await (resolvers as any).Query.bookingsForTenant(
        null,
        { tenantId: "tenant-1" },
        { user: { userId: "admin-1", role: "ADMIN" } }
      );

      expect(result).toHaveLength(1);
    });
  });
});
