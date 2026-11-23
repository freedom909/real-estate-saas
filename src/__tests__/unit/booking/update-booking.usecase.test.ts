// FILE: src/__tests__/unit/booking/update-booking.usecase.test.ts

import "reflect-metadata";
import { UpdateBookingUseCase } from "@/core/booking/application/usecases/update-booking.usecase";

import { Booking } from "@/core/booking/domain/entities/booking.entity";
import { BookingStatus } from "@/core/booking/domain/value-objects/booking-status";
import { DateRange } from "@/core/booking/domain/value-objects/date-range.vo";

import { IBookingRepository } from "@/core/booking/domain/repositories/i-booking.repository";
import { ICalendarRepository } from "@/core/calendar/domain/repositories/i-calendar.repository";
import { IListingGateway } from "@/core/booking/domain/gateways/i-listing.gateway";
import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

describe("UpdateBookingUseCase", () => {
  const oldDateRange = new DateRange(
    new Date("2026-11-25T00:00:00.000Z"),
    new Date("2026-11-27T00:00:00.000Z")
  );

  const newDateRange = new DateRange(
    new Date("2026-12-01T00:00:00.000Z"),
    new Date("2026-12-04T00:00:00.000Z")
  );

  let booking: Booking;
  let bookingRepository: IBookingRepository;
  let calendarRepository: ICalendarRepository;
  let listingGateway: IListingGateway;
  let transactionManager: ITransactionManager;

  let useCase: UpdateBookingUseCase;

  beforeEach(() => {
    jest.clearAllMocks();

    booking = {
      id: "booking-001",
      listingId: "listing-001",
      tenantId: "tenant-001",
      customerId: "customer-001",
      status: BookingStatus.PENDING,
      dateRange: oldDateRange,
      price: 10000,

      updateDates: jest.fn(),
      updatePrice: jest.fn(),
      toJSON: jest.fn().mockReturnValue({
        id: "booking-001",
        status: BookingStatus.PENDING,
      }),
    } as unknown as Booking;

    bookingRepository = {
      findByIdForUpdateById: jest.fn().mockResolvedValue(booking),
      save: jest.fn().mockResolvedValue(undefined),
    } as unknown as IBookingRepository;

    calendarRepository = {
      rescheduleRange: jest.fn().mockResolvedValue(3),
    } as unknown as ICalendarRepository;

    listingGateway = {
      getBookableListing: jest.fn().mockResolvedValue({
        id: "listing-001",
        tenantId: "tenant-001",
        nightlyPrice: 5000,
        isBookable: true,
      }),
    } as unknown as IListingGateway;

    transactionManager = {
      run: jest.fn(
        async <T>(work: () => Promise<T>): Promise<T> => work()
      ),
    } as ITransactionManager;

    useCase = new UpdateBookingUseCase(
      bookingRepository,
      listingGateway,
      calendarRepository,
      transactionManager
    );
  });

  it("updates a PENDING booking and recalculates the price on the server", async () => {
    const result = await useCase.execute({
      id: "booking-001",
      checkInDate: "2026-12-01",
      checkOutDate: "2026-12-04",
    });

    expect(bookingRepository.findByIdForUpdateById).toHaveBeenCalledWith(
      "booking-001"
    );

    expect(calendarRepository.rescheduleRange).toHaveBeenCalledWith(
      "listing-001",
      "booking-001",
      oldDateRange.checkInDate,
      oldDateRange.checkOutDate,
      newDateRange.checkInDate,
      newDateRange.checkOutDate
    );

    expect(booking.updateDates).toHaveBeenCalledWith(
      expect.objectContaining({
        checkInDate: newDateRange.checkInDate,
        checkOutDate: newDateRange.checkOutDate,
      })
    );

    // 3 nights x 5000 = 15000
    expect(booking.updatePrice).toHaveBeenCalledWith(15000);

    expect(bookingRepository.save).toHaveBeenCalledWith(booking);
    expect(result).toEqual({
      id: "booking-001",
      status: BookingStatus.PENDING,
    });

    // The status must not be changed.
    expect(booking.status).toBe(BookingStatus.PENDING);
  });

  it("allows CONFIRMED bookings to change dates without changing status", async () => {
    (booking as any).status = BookingStatus.CONFIRMED;

    await useCase.execute({
      id: "booking-001",
      checkInDate: "2026-12-01",
      checkOutDate: "2026-12-04",
    });

    expect(booking.updateDates).toHaveBeenCalled();
    expect(booking.updatePrice).toHaveBeenCalledWith(15000);
    expect(bookingRepository.save).toHaveBeenCalledWith(booking);
    expect(booking.status).toBe(BookingStatus.CONFIRMED);
  });

  it("rejects a client-supplied price", async () => {
    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
        price: 1,
      })
    ).rejects.toThrow("Booking price must be calculated by the server");

    expect(transactionManager.run).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
  });

  it("rejects an update with only a check-in date", async () => {
    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
      })
    ).rejects.toThrow(
      "Check-in date and check-out date must be provided together"
    );

    expect(transactionManager.run).not.toHaveBeenCalled();
  });

  it("rejects an update with only a check-out date", async () => {
    await expect(
      useCase.execute({
        id: "booking-001",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow(
      "Check-in date and check-out date must be provided together"
    );

    expect(transactionManager.run).not.toHaveBeenCalled();
  });

  it("rejects invalid date formats", async () => {
    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026/12/01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow("Invalid date format");

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects an invalid calendar date", async () => {
    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-02-30",
        checkOutDate: "2026-03-04",
      })
    ).rejects.toThrow("Invalid calendar date");

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects CHECKED_IN bookings", async () => {
    (booking as any).status = BookingStatus.CHECKED_IN;

    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow(
      "Cannot update booking dates in CHECKED_IN status"
    );

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects CANCELLED bookings", async () => {
    (booking as any).status = BookingStatus.CANCELLED;

    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow(
      "Cannot update booking dates in CANCELLED status"
    );

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects COMPLETED bookings", async () => {
    (booking as any).status = BookingStatus.COMPLETED;

    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow(
      "Cannot update booking dates in COMPLETED status"
    );

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects when the booking does not exist", async () => {
    (bookingRepository.findByIdForUpdateById as jest.Mock)
      .mockResolvedValue(null);

    await expect(
      useCase.execute({
        id: "missing-booking",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow("Booking not found");

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects when the listing does not exist", async () => {
    (listingGateway.getBookableListing as jest.Mock)
      .mockResolvedValue(null);

    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow("Listing not found");

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects when the listing is not bookable", async () => {
    (listingGateway.getBookableListing as jest.Mock)
      .mockResolvedValue({
        id: "listing-001",
        tenantId: "tenant-001",
        nightlyPrice: 5000,
        isBookable: false,
      });

    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow("Listing is not available for booking");

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("rejects when listing and booking tenants do not match", async () => {
    (listingGateway.getBookableListing as jest.Mock)
      .mockResolvedValue({
        id: "listing-001",
        tenantId: "another-tenant",
        nightlyPrice: 5000,
        isBookable: true,
      });

    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow("Booking and listing tenant mismatch");

    expect(calendarRepository.rescheduleRange).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("does not save Booking when Calendar rescheduling fails", async () => {
    (calendarRepository.rescheduleRange as jest.Mock)
      .mockRejectedValue(new Error("Calendar date conflict"));

    await expect(
      useCase.execute({
        id: "booking-001",
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-04",
      })
    ).rejects.toThrow("Calendar date conflict");

    expect(calendarRepository.rescheduleRange).toHaveBeenCalled();
    expect(booking.updateDates).not.toHaveBeenCalled();
    expect(booking.updatePrice).not.toHaveBeenCalled();
    expect(bookingRepository.save).not.toHaveBeenCalled();
  });

  it("runs the update inside the transaction manager", async () => {
    await useCase.execute({
      id: "booking-001",
      checkInDate: "2026-12-01",
      checkOutDate: "2026-12-04",
    });

    expect(transactionManager.run).toHaveBeenCalledTimes(1);
  });
});
