//src/__tests__/unit/booking/cancel-booking.usecase.test.ts

import "reflect-metadata";
import { describe, it, expect, beforeEach, jest } from "@jest/globals";

jest.mock("@/modules/tokens/booking.tokens", () => ({
  TOKENS_BOOKING: {
    repository: { bookingRepository: Symbol("BookingRepository") },
  },
}));

jest.mock("@/modules/tokens/event.bus.token", () => ({
  TOKENS_EVENT_BUS: { eventBus: Symbol("EventBus") },
}));

jest.mock("@/modules/tokens/calendar.tokens", () => ({
  TOKENS_CALENDAR: {
    usecase: { releaseSlotUseCase: Symbol("ReleaseSlotUseCase") },
    repos: { calendarRepository: Symbol("CalendarRepository") },
  },
}));

jest.mock("@/modules/tokens/shared.tokens", () => ({
  TOKENS_SHARED: {
    transactionManager: Symbol("TransactionManager"),
    sequelizeTransactionManager: Symbol("SequelizeTransactionManager"),
  },
}));

jest.mock("@/shared/eventbus/in-memory-event-bus", () => ({
  InMemoryEventBus: class {},
}));

jest.mock("@/core/calendar/application/usecases/release-slot.usecase", () => ({
  ReleaseSlotUseCase: class {
    execute = jest.fn();
  },
}));

import { CancelBookingUseCase } from "@/core/booking/application/usecases/cancel-booking.usecase";
import { Booking } from "@/core/booking/domain/entities/booking.entity";
import { DateRange } from "@/core/booking/domain/value-objects/date-range.vo";

function createConfirmedBooking(id = "booking-1"): Booking {
  const booking = Booking.rehydrate({
    id,
    listingId: "listing-1",
    customerId: "customer-1",
    tenantId: "tenant-1",
    reservationNumber: "reservation-1",
    dateRange: new DateRange(
      new Date("2099-08-01"),
      new Date("2099-08-04")
    ),
    price: 15000,
    status: "PENDING" as any,
    createdAt: new Date("2024-07-01"),
    lifecycleStatus: "UPCOMING" as any,
  });

  booking.confirm();

  return booking;
}

describe("CancelBookingUseCase", () => {
  let useCase: CancelBookingUseCase;
  let mockBookingRepo: any;
  let mockEventBus: any;
  let mockReleaseSlotUseCase: any;
  let mockTransactionManager: any;

  beforeEach(() => {
    jest.clearAllMocks();

    mockBookingRepo = {
      findByIdForUpdateById: jest.fn(),
      save: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };

    mockEventBus = {
      publish: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };

    mockReleaseSlotUseCase = {
      execute: jest.fn<() => Promise<any>>().mockResolvedValue({
        released: 3,
        bookingId: "booking-1",
      }),
    };

    // Simulate a transaction manager executing its callback.
    mockTransactionManager = {
      run: jest.fn(async (work: () => Promise<any>) => work()),
    };

    useCase = new CancelBookingUseCase(
      mockBookingRepo,
      mockEventBus,
      mockReleaseSlotUseCase,
      mockTransactionManager
    );
  });

  it("should cancel a booking successfully", async () => {
    const booking = createConfirmedBooking();

    mockBookingRepo.findByIdForUpdateById.mockResolvedValue(booking);

    const result = await useCase.execute(
      "booking-1",
      "change of plans"
    );

    expect(mockTransactionManager.run).toHaveBeenCalledTimes(1);

    expect(
      mockBookingRepo.findByIdForUpdateById
    ).toHaveBeenCalledWith("booking-1");

    expect(mockBookingRepo.save).toHaveBeenCalledTimes(1);

    expect(result.status).toBe("CANCELLED");
    expect(result.toJSON().cancelReason).toBe("change of plans");
  });

  it("should release Calendar slots inside the transaction", async () => {
    const booking = createConfirmedBooking();

    mockBookingRepo.findByIdForUpdateById.mockResolvedValue(booking);

    await useCase.execute("booking-1", "no longer needed");

    expect(mockReleaseSlotUseCase.execute).toHaveBeenCalledWith({
      bookingId: "booking-1",
      reason: "no longer needed",
    });

    expect(mockTransactionManager.run).toHaveBeenCalledTimes(1);
  });

  it("should not publish the event if Calendar release fails", async () => {
    const booking = createConfirmedBooking();

    mockBookingRepo.findByIdForUpdateById.mockResolvedValue(booking);

    mockReleaseSlotUseCase.execute.mockRejectedValue(
      new Error("Calendar service down")
    );

    await expect(
      useCase.execute("booking-1", "urgent cancel")
    ).rejects.toThrow("Calendar service down");

    expect(mockBookingRepo.save).toHaveBeenCalledTimes(1);

    expect(mockEventBus.publish).not.toHaveBeenCalled();
  });

  it("should not save or publish if Booking is not found", async () => {
    mockBookingRepo.findByIdForUpdateById.mockResolvedValue(null);

    await expect(
      useCase.execute("nonexistent", "reason")
    ).rejects.toThrow("Booking not found");

    expect(mockBookingRepo.save).not.toHaveBeenCalled();
    expect(mockReleaseSlotUseCase.execute).not.toHaveBeenCalled();
    expect(mockEventBus.publish).not.toHaveBeenCalled();
  });

  it("should reject an already cancelled Booking", async () => {
    const booking = createConfirmedBooking();
    booking.cancel("first cancel");

    mockBookingRepo.findByIdForUpdateById.mockResolvedValue(booking);

    await expect(
      useCase.execute("booking-1", "second cancel")
    ).rejects.toThrow("Booking is already cancelled");

    expect(mockBookingRepo.save).not.toHaveBeenCalled();
    expect(mockReleaseSlotUseCase.execute).not.toHaveBeenCalled();
    expect(mockEventBus.publish).not.toHaveBeenCalled();
  });

  it("should reject a completed Booking", async () => {
    const completedBooking = Booking.rehydrate({
      id: "booking-1",
      listingId: "listing-1",
      customerId: "customer-1",
      tenantId: "tenant-1",
      reservationNumber: "reservation-1",
      dateRange: new DateRange(
        new Date("2099-08-01"),
        new Date("2099-08-04")
      ),
      price: 15000,
      status: "COMPLETED" as any,
      createdAt: new Date("2024-07-01"),
      lifecycleStatus: "UPCOMING" as any,
      completedAt: new Date(),
    });

    mockBookingRepo.findByIdForUpdateById.mockResolvedValue(
      completedBooking
    );

    await expect(
      useCase.execute("booking-1", "too late")
    ).rejects.toThrow("Cannot cancel a completed booking");

    expect(mockBookingRepo.save).not.toHaveBeenCalled();
    expect(mockReleaseSlotUseCase.execute).not.toHaveBeenCalled();
    expect(mockEventBus.publish).not.toHaveBeenCalled();
  });

  it("should publish BookingCancelledEvent after successful transaction", async () => {
    const booking = createConfirmedBooking();

    mockBookingRepo.findByIdForUpdateById.mockResolvedValue(booking);

    await useCase.execute("booking-1", "test reason");

    expect(mockTransactionManager.run).toHaveBeenCalledTimes(1);
    expect(mockEventBus.publish).toHaveBeenCalledTimes(1);

    const event = mockEventBus.publish.mock.calls[0][0];

    expect(event).toBeDefined();
  });

  it("should not publish an event if the transaction fails", async () => {
    mockTransactionManager.run.mockRejectedValue(
      new Error("Database transaction failed")
    );

    await expect(
      useCase.execute("booking-1", "transaction failure")
    ).rejects.toThrow("Database transaction failed");

    expect(mockEventBus.publish).not.toHaveBeenCalled();
  });
});
