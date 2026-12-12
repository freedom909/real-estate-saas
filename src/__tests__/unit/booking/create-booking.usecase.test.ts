// FILE: src/__tests__/unit/booking/create-booking.usecase.test.ts


import "reflect-metadata";
import { describe, it, expect, beforeEach, jest } from "@jest/globals";

jest.mock("uuid", () => ({
  v4: () => "test-uuid-123",
}));

jest.mock("@/modules/tokens/booking.tokens", () => ({
  TOKENS_BOOKING: {
    repository: { bookingRepository: Symbol("BookingRepository") },
    gateway: { listingGateway: Symbol("ListingGateway") },
    eventBus: { eventBus: Symbol("EventBus") },
    acl: { calendarClient: Symbol("CalendarClient") },
  },
}));

jest.mock("@/modules/tokens/event.bus.token", () => ({
  TOKENS_EVENT_BUS: {
    eventBus: Symbol("EventBus"),
  },
}));

jest.mock("@/modules/tokens/calendar.tokens", () => ({
  TOKENS_CALENDAR: {
    repos: { calendarRepository: Symbol("CalendarRepository") },
    usecase: { reserveSlotUseCase: Symbol("ReserveSlotUseCase") },
  },
}));

jest.mock("@/shared/eventbus/in-memory-event-bus", () => ({
  InMemoryEventBus: class {},
}));

jest.mock("@/core/calendar/application/usecases/reserve-slot.usecase", () => ({
  ReserveSlotUseCase: class {
    execute = jest.fn();
  },
}));

import { CreateBookingUseCase } from "@/core/booking/application/usecases/create-booking.usecase";
import { BookingPricingService } from "@/core/booking/domain/service/booking-pricing.service";

// ------------------------------------------------------
// Mocks
// ------------------------------------------------------

const mockRepo = {
  save: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
  findById: jest.fn(),
  findByCustomerId: jest.fn(),
  delete: jest.fn(),
  findByLatestByCustomerId: jest.fn(),
};

const mockOutboxWriter = {
  write: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
};

const mockEventBus = {
  publish: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
};

const mockListingGateway = {
  getBookableListing: jest.fn<
    (listingId: string) => Promise<{
      id: string;
      tenantId: string;
      nightlyPrice: number;
      isBookable: boolean;
    } | null>
  >(),
};


const mockCalendarRepository = {
  reserveRange: jest.fn<
    (
      listingId: string,
      bookingId: string,
      checkIn: Date,
      checkOut: Date
    ) => Promise<number>
  >().mockResolvedValue(3),
};

const mockTransactionManager = {
  run: jest.fn(
    async (work: () => Promise<unknown>) => work()
  ),
};


// ------------------------------------------------------
// Test data
// ------------------------------------------------------

const actor = {
  customerId: "customer-1",
};

const validListing = {
  id: "listing-1",
  tenantId: "tenant-of-listing",
  nightlyPrice: 500,
  isActive: true,
};

const validInput = {
  listingId: "listing-1",
  checkInDate: "2024-06-01",
  checkOutDate: "2024-06-04",
};

// ------------------------------------------------------
// Tests
// ------------------------------------------------------

describe("CreateBookingUseCase", () => {
  let useCase: CreateBookingUseCase;

  beforeEach(() => {
    jest.clearAllMocks();

    mockRepo.save.mockResolvedValue(undefined);

    mockEventBus.publish.mockResolvedValue(undefined);

    mockListingGateway.getBookableListing.mockResolvedValue({
      ...validListing,
      isBookable: true,
    })


mockCalendarRepository.reserveRange.mockResolvedValue(3);

mockTransactionManager.run.mockImplementation(
  async (work: () => Promise<unknown>) => work()
);

useCase = new CreateBookingUseCase(
  mockRepo as any,
  mockEventBus as any,
  mockListingGateway as any,
  mockCalendarRepository as any,
  mockTransactionManager as any,
  mockOutboxWriter as any,
);

  });

  // ----------------------------------------------------
  // 1. Price calculation
  // ----------------------------------------------------

  it("should calculate price from listing nightly rate x nights", async () => {
    const result = await useCase.execute(validInput, actor);

    // 3 nights x 500 = 1500
    expect(result.price).toBe(1500);

    expect(
      mockListingGateway.getBookableListing
    ).toHaveBeenCalledWith("listing-1");
  });

  it("should always use listing price, not customer input", async () => {
    mockListingGateway.getBookableListing.mockResolvedValue({
      ...validListing,
      nightlyPrice: 800,
      isBookable: true,
    });

    const result = await useCase.execute(
      {
        ...validInput,
        checkOutDate: "2024-06-03",
      },
      actor
    );

    // 2 nights x 800 = 1600
    expect(result.price).toBe(1600);
  });

  // ----------------------------------------------------
  // 2. Listing validation
  // ----------------------------------------------------

  it("should throw if listing is not found", async () => {
    mockListingGateway.getBookableListing.mockResolvedValue(null);

    await expect(
      useCase.execute(
        {
          ...validInput,
          listingId: "listing-999",
        },
        actor
      )
    ).rejects.toThrow("Listing not found");

    expect(mockRepo.save).not.toHaveBeenCalled();
  });

  it("should throw if listing has no tenant", async () => {
    mockListingGateway.getBookableListing.mockResolvedValue({
      ...validListing,
      tenantId: "",
      isBookable: true,
    });

    await expect(
      useCase.execute(validInput, actor)
    ).rejects.toThrow("Listing has no tenant");

    expect(mockRepo.save).not.toHaveBeenCalled();
  });

  it("should throw if listing is inactive", async () => {
    mockListingGateway.getBookableListing.mockResolvedValue({
      ...validListing,
      isBookable: false,
    });

    await expect(
      useCase.execute(validInput, actor)
    ).rejects.toThrow("Listing is not available for booking");

    expect(mockRepo.save).not.toHaveBeenCalled();
  });

  it("should throw if listing nightly price is invalid", async () => {
    mockListingGateway.getBookableListing.mockResolvedValue({
      ...validListing,
      nightlyPrice: Number.NaN,
      isBookable: true,
    });

    await expect(
      useCase.execute(validInput, actor)
    ).rejects.toThrow("Invalid listing price");

    expect(mockRepo.save).not.toHaveBeenCalled();
  });

  it("should throw if listing nightly price is negative", async () => {
    mockListingGateway.getBookableListing.mockResolvedValue({
      ...validListing,
      nightlyPrice: -100,
      isBookable: true,
    });

    await expect(
      useCase.execute(validInput, actor)
    ).rejects.toThrow("Invalid listing price");
  });

  // ----------------------------------------------------
  // 3. Date validation
  // ----------------------------------------------------

  it("should throw if checkInDate is after checkOutDate", async () => {
    await expect(
      useCase.execute(
        {
          ...validInput,
          checkInDate: "2024-06-05",
          checkOutDate: "2024-06-04",
        },
        actor
      )
    ).rejects.toThrow("Check-out must be after check-in");

    expect(
      mockListingGateway.getBookableListing
    ).not.toHaveBeenCalled();
  });

  it("should throw if checkInDate equals checkOutDate", async () => {
    await expect(
      useCase.execute(
        {
          ...validInput,
          checkInDate: "2024-06-04",
          checkOutDate: "2024-06-04",
        },
        actor
      )
    ).rejects.toThrow("Check-out must be after check-in");
  });

  it("should throw if date format is invalid", async () => {
    await expect(
      useCase.execute(
        {
          ...validInput,
          checkInDate: "2024/06/01",
        },
        actor
      )
    ).rejects.toThrow("Invalid date format");
  });

  it("should throw if calendar date is invalid", async () => {
    await expect(
      useCase.execute(
        {
          ...validInput,
          checkInDate: "2024-02-30",
        },
        actor
      )
    ).rejects.toThrow("Invalid calendar date");
  });

  // ----------------------------------------------------
  // 4. Required input and authentication
  // ----------------------------------------------------

  it("should throw if required fields are missing", async () => {
    await expect(
      useCase.execute(
        {
          listingId: "listing-1",
        } as any,
        actor
      )
    ).rejects.toThrow("Missing required booking information");
  });

  it("should throw if customerId is missing from actor", async () => {
    await expect(
      useCase.execute(
        validInput,
        {} as any
      )
    ).rejects.toThrow(
      "Missing required authentication: customerId"
    );
  });

  // ----------------------------------------------------
  // 5. Booking creation
  // ----------------------------------------------------

  it("should save booking and publish event", async () => {
    const result = await useCase.execute(validInput, actor);

    expect(mockRepo.save).toHaveBeenCalledTimes(1);
    expect(mockEventBus.publish).toHaveBeenCalledTimes(1);

    expect(result).toBeDefined();
    expect(result.price).toBe(1500);
  });

  it("should assign booking to the listing's tenant", async () => {
    const result = await useCase.execute(validInput, actor);

    // Tenant ownership must come from Listing,
    // never from the customer's identity.
    expect(result.tenantId).toBe("tenant-of-listing");
  });

  it("should use the authenticated customerId", async () => {
    const result = await useCase.execute(validInput, actor);

    expect(result.customerId).toBe("customer-1");
  });

  // ----------------------------------------------------
  // 6. Calendar reservation
  // ----------------------------------------------------

it("should reserve calendar dates using the local repository", async () => {
  await useCase.execute(validInput, actor);

  expect(mockCalendarRepository.reserveRange).toHaveBeenCalledTimes(1);

  const [listingId, bookingId, checkIn, checkOut] =
    mockCalendarRepository.reserveRange.mock.calls[0];

  expect(listingId).toBe("listing-1");
  expect(bookingId).toBe("test-uuid-123");
  expect(checkIn.toISOString().slice(0, 10)).toBe("2024-06-01");
  expect(checkOut.toISOString().slice(0, 10)).toBe("2024-06-04");
});

it("should not save booking if calendar reservation fails", async () => {
  mockCalendarRepository.reserveRange.mockRejectedValue(
    new Error("Calendar reservation conflict")
  );

  await expect(
    useCase.execute(validInput, actor)
  ).rejects.toThrow("Calendar reservation conflict");

  expect(mockRepo.save).not.toHaveBeenCalled();
  expect(mockEventBus.publish).not.toHaveBeenCalled();
});

it("should propagate booking save failure from the transaction", async () => {
  mockRepo.save.mockRejectedValue(
    new Error("Database save failed")
  );

  await expect(
    useCase.execute(validInput, actor)
  ).rejects.toThrow("Database save failed");

  expect(mockCalendarRepository.reserveRange).toHaveBeenCalledTimes(1);
  expect(mockRepo.save).toHaveBeenCalledTimes(1);
  expect(mockEventBus.publish).not.toHaveBeenCalled();
  expect(mockTransactionManager.run).toHaveBeenCalledTimes(1);
});


  // ----------------------------------------------------
  // 7. Event publishing failure
  // ----------------------------------------------------

  it("should keep saved booking if event publishing fails", async () => {
    mockEventBus.publish.mockRejectedValue(
      new Error("Event bus unavailable")
    );

    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      const result = await useCase.execute(validInput, actor);

      expect(result).toBeDefined();
      expect(mockRepo.save).toHaveBeenCalledTimes(1);
      expect(mockEventBus.publish).toHaveBeenCalledTimes(1);

expect(mockCalendarRepository.reserveRange).toHaveBeenCalledTimes(1);
expect(mockTransactionManager.run).toHaveBeenCalledTimes(1);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
