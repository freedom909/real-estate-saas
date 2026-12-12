/**
 * Integration test for the full booking creation flow.
 * Tests: Resolver → CreateBookingUseCase → ListingGateway → BookingPricingService → Repository
 *
 * Covers business step 1: a guest submits a booking → system creates a
 * Booking with status PENDING.
 *
 * Run: npx jest src/__tests__/integration/booking-flow.integration.test.ts --no-cache
 */

// ── Mocks ──────────────────────────────────────────────────────────────────
import "reflect-metadata";
import { describe, it, expect, beforeEach, jest } from "@jest/globals";

jest.mock("uuid", () => ({ v4: () => "test-uuid-001" }));

jest.mock("@/modules/tokens/booking.tokens", () => ({
  TOKENS_BOOKING: {
    repository: { bookingRepository: Symbol("BookingRepository") },
    gateway: { listingGateway: Symbol("ListingGateway") },
    acl: { calendarClient: Symbol("CalendarClient") },
  },
}));

jest.mock("@/modules/tokens/event.bus.token", () => ({
  TOKENS_EVENT_BUS: { eventBus: Symbol("EventBus") },
}));

jest.mock("@/shared/eventbus/in-memory-event-bus", () => ({
  InMemoryEventBus: class {},
}));

// ── Imports ────────────────────────────────────────────────────────────────
import { CreateBookingUseCase } from "@/core/booking/application/usecases/create-booking.usecase";
import { BookingPricingService } from "@/core/booking/domain/service/booking-pricing.service";
import { DateRange } from "@/core/booking/domain/value-objects/date-range.vo";
import { OutboxEventInput } from "@/core/shared/infrastructure/outbox/outbox.types";

// ── Helpers ────────────────────────────────────────────────────────────────

function createMocks() {
  const savedBookings: any[] = [];

  const repo = {
    save: jest.fn<(b: any) => Promise<void>>().mockImplementation(async (b) => {
      savedBookings.push(b);
    }),
    findById: jest.fn(),
    findByCustomerId: jest.fn(),
    delete: jest.fn(),
    findByLatestByCustomerId: jest.fn(),
  };

  const eventBus = {
    publish: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };

const listingGateway = {
  getBookableListing: jest.fn<
    (listingId: string) => Promise<{
      id: string;
      tenantId: string;
      nightlyPrice: number;
      isBookable: boolean;
    } | null>
  >(),
};


const calendarRepository = {
  reserveRange: jest.fn<
    (
      listingId: string,
      bookingId: string,
      checkIn: Date,
      checkOut: Date
    ) => Promise<number>
  >().mockResolvedValue(3),
};

const transactionManager = {
  run: jest.fn(
    async (work: () => Promise<unknown>) => work()
  ),
};


  return {
    repo,
    eventBus,
    listingGateway,
    calendarRepository,
    transactionManager,
  };
}


// ── Tests ──────────────────────────────────────────────────────────────────
describe("Booking creation flow (integration)", () => {
  let mocks: ReturnType<typeof createMocks>;
  let useCase: CreateBookingUseCase;
  const mockOutboxWriter = {
  write: jest.fn<(event: OutboxEventInput) => Promise<void>>()
    .mockResolvedValue(undefined),
};
  beforeEach(() => {
    jest.clearAllMocks();
    mocks = createMocks();
    useCase = new CreateBookingUseCase(
      mocks.repo as any,
      mocks.eventBus as any,
      mocks.listingGateway as any,
      mocks.calendarRepository as any,
      mocks.transactionManager as any,
      mockOutboxWriter as any,
    );
  });


it("reserves calendar and saves booking inside the transaction", async () => {
  mocks.listingGateway.getBookableListing.mockResolvedValue({
    id: "listing-transaction",
    tenantId: "tenant-1",
    nightlyPrice: 1000,
    isBookable: true,
  });

  const result = await useCase.execute(
    {
      listingId: "listing-transaction",
      checkInDate: "2024-11-01",
      checkOutDate: "2024-11-04",
    },
    { customerId: "customer-1" }
  );

  expect(mocks.transactionManager.run).toHaveBeenCalledTimes(1);
  expect(mocks.calendarRepository.reserveRange).toHaveBeenCalledTimes(1);
  expect(mocks.repo.save).toHaveBeenCalledTimes(1);
  expect(mocks.eventBus.publish).toHaveBeenCalledTimes(1);

  expect(result.price).toBe(3000);
});


  it("3 nights at ¥5000/night → total ¥15000", async () => {
    mocks.listingGateway.getBookableListing.mockResolvedValue({
      id: "listing-abc",
      tenantId: "tenant-1",
      nightlyPrice: 5000,
      isBookable: true,
    });
    const result = await useCase.execute(
      {
        listingId: "listing-abc",
        customerId: "user-1",
        checkInDate: "2024-07-01",
        checkOutDate: "2024-07-04",
      } as any,
      { customerId: "user-1" }
    );

    expect(mocks.listingGateway.getBookableListing).toHaveBeenCalledWith("listing-abc");
    expect(result.price).toBe(15000);
    expect(mocks.repo.save).toHaveBeenCalledTimes(1);
    expect(mocks.eventBus.publish).toHaveBeenCalledTimes(1);
  });

  it("created booking starts in PENDING status (business step 1)", async () => {
    mocks.listingGateway.getBookableListing.mockResolvedValue({
      id: "listing-abc",
      tenantId: "tenant-1",
      nightlyPrice: 5000,
      isBookable: true,
    });

    const result = await useCase.execute(
      {
        listingId: "listing-abc",
        customerId: "user-1",
        checkInDate: "2024-07-01",
        checkOutDate: "2024-07-04",
      } as any,
      { customerId: "user-1" }
    );

    expect(result.status).toBe("PENDING");
  });

  it("input.price is completely ignored — server always uses listing price", async () => {
    mocks.listingGateway.getBookableListing.mockResolvedValue({
      id: "listing-xyz",
      tenantId: "tenant-2",
      nightlyPrice: 3000,
      isBookable: true,
    });

    const result = await useCase.execute(
      {
        listingId: "listing-xyz",
        customerId: "user-2",
        checkInDate: "2024-08-01",
        checkOutDate: "2024-08-06",
        price: 0, // should be ignored
      } as any,
      { customerId: "user-2" }
    );

    // 5 nights × 3000 = 15000
    expect(result.price).toBe(15000);
  });

  it("1 night at ¥800/night → total ¥800", async () => {
    mocks.listingGateway.getBookableListing.mockResolvedValue({
      id: "listing-short",
      tenantId: "tenant-3",
      nightlyPrice: 800,
      isBookable: true,
    });

    const result = await useCase.execute(
      {
        listingId: "listing-short",
        customerId: "user-3",
        checkInDate: "2024-09-10",
        checkOutDate: "2024-09-11",
      } as any,
      { customerId: "user-3" }
    );

    expect(result.price).toBe(800);
  });

  it("propagates listing-not-found error", async () => {
    mocks.listingGateway.getBookableListing.mockRejectedValue(
      new Error("Listing missing-listing not found")
    );

    await expect(
      useCase.execute(
        {
          listingId: "missing-listing",
          customerId: "user-4",
          checkInDate: "2024-10-01",
          checkOutDate: "2024-10-03",
        } as any,
        { customerId: "user-4" }
      )
    ).rejects.toThrow("Listing missing-listing not found");

    expect(mocks.repo.save).not.toHaveBeenCalled();
  });

  it("rejects checkInDate after checkOutDate", async () => {
    mocks.listingGateway.getBookableListing.mockResolvedValue({
      id: "listing-1",
      tenantId: "tenant-1",
      nightlyPrice: 1000,
      isBookable: true,
    });

    await expect(
      useCase.execute(
        {
          listingId: "listing-1",
          customerId: "user-5",
          checkInDate: "2024-12-05",
          checkOutDate: "2024-12-01",
        } as any,
        { customerId: "user-5" }
      )
   ).rejects.toThrow("Check-out must be after check-in");
  });

  it("rejects missing required fields", async () => {
    await expect(
      useCase.execute({ listingId: "listing-1" } as any, {} as any)
    ).rejects.toThrow("Missing required booking information");
  });

  it("saved booking entity has correct price and date range", async () => {
    mocks.listingGateway.getBookableListing.mockResolvedValue({
      id: "listing-save",
      tenantId: "tenant-1",
      nightlyPrice: 2000,
      isBookable: true,
    });

    await useCase.execute(
      {
        listingId: "listing-save",
        customerId: "user-6",
        checkInDate: "2024-11-01",
        checkOutDate: "2024-11-04",
      } as any,
      { customerId: "user-6" }
    );

    const saved = mocks.repo.save.mock.calls[0][0];
    expect(saved.price).toBe(6000);
    expect(saved.listingId).toBe("listing-save");
  });

  it("booking belongs to the listing's tenant (host visibility)", async () => {
    mocks.listingGateway.getBookableListing.mockResolvedValue({
      id: "listing-save",
      tenantId: "tenant-1",
      nightlyPrice: 2000,
      isBookable: true,
    });

    const result = await useCase.execute(
      {
        listingId: "listing-save",
        customerId: "user-6",
        checkInDate: "2024-11-01",
        checkOutDate: "2024-11-04",
      } as any,
      { customerId: "user-6"}
    );

    // tenantId must come from the LISTING's tenant, not the customer's session
    expect(result.tenantId).toBe("tenant-1");
  });

const dateRange = new DateRange(
  new Date("2024-07-01"),
  new Date("2024-07-04")
);
  it("BookingPricingService.calculatePrice matches manual calculation", () => {
    const price = BookingPricingService.calculatePrice(
      5000,
      dateRange
    );
    expect(price).toBe(5000 * 3);
  });
});
