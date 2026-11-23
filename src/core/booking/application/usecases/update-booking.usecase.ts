// FILE: src/core/booking/application/usecases/update-booking.usecase.ts



import { injectable, inject } from "tsyringe";

import { TOKENS_BOOKING } from "@/modules/tokens/booking.tokens";
import { TOKENS_CALENDAR } from "@/modules/tokens/calendar.tokens";
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";

import { IBookingRepository } from "@/core/booking/domain/repositories/i-booking.repository";
import { ICalendarRepository } from "@/core/calendar/domain/repositories/i-calendar.repository";
import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

import { Booking } from "@/core/booking/domain/entities/booking.entity";
import { BookingStatus } from "@/core/booking/domain/value-objects/booking-status";
import { DateRange } from "@/core/booking/domain/value-objects/date-range.vo";
import { BookingPricingService } from "@/core/booking/domain/service/booking-pricing.service";

import { IListingGateway } from "@/core/booking/domain/gateways/i-listing.gateway";
import { parseDateOnly } from "@/infrastructure/utils/parseDateOnly";

@injectable()
export class UpdateBookingUseCase {
  constructor(
    @inject(TOKENS_BOOKING.repository.bookingRepository)
    private readonly bookingRepository: IBookingRepository,

    @inject(TOKENS_BOOKING.gateway.listingGateway)
    private readonly listingGateway: IListingGateway,

    @inject(TOKENS_CALENDAR.repos.calendarRepository)
    private readonly calendarRepository: ICalendarRepository,

    @inject(TOKENS_SHARED.sequelizeTransactionManager)
    private readonly transactionManager: ITransactionManager
  ) {}

  async execute(input: {
    id: string;
    checkInDate?: string;
    checkOutDate?: string;
    price?: number;
  }) {
    if (!input?.id?.trim()) {
      throw new Error("Booking id is required");
    }

    // The server is the only authority for the final booking price.
    if (input.price !== undefined) {
      throw new Error("Booking price must be calculated by the server");
    }

    const hasCheckIn = input.checkInDate !== undefined;
    const hasCheckOut = input.checkOutDate !== undefined;

    // Both dates must be supplied together.
    if (hasCheckIn !== hasCheckOut) {
      throw new Error(
        "Check-in date and check-out date must be provided together"
      );
    }

    if (!hasCheckIn || !hasCheckOut) {
      throw new Error("New booking dates are required");
    }

    return this.transactionManager.run(async () => {
      // Lock the Booking row before checking or updating it.
      const booking =
        await this.bookingRepository.findByIdForUpdateById(input.id);

      if (!booking) {
        throw new Error("Booking not found");
      }

      // Only PENDING and CONFIRMED bookings can change dates.
      if (
        booking.status !== BookingStatus.PENDING &&
        booking.status !== BookingStatus.CONFIRMED
      ) {
        throw new Error(
          `Cannot update booking dates in ${booking.status} status`
        );
      }

      // Parse strict YYYY-MM-DD date-only values.
      const checkIn = parseDateOnly(input.checkInDate!);
      const checkOut = parseDateOnly(input.checkOutDate!);

      const newDateRange = new DateRange(checkIn, checkOut);

      if (newDateRange.nights <= 0) {
        throw new Error("Invalid booking duration");
      }

      // Retrieve the current listing data from the server.
      const listing = await this.listingGateway.getBookableListing(
        booking.listingId
      );

      if (!listing) {
        throw new Error("Listing not found");
      }

      if (!listing.isBookable) {
        throw new Error("Listing is not available for booking");
      }

      if (
        !Number.isFinite(listing.nightlyPrice) ||
        listing.nightlyPrice < 0
      ) {
        throw new Error("Invalid listing nightly price");
      }

      if (listing.tenantId !== booking.tenantId) {
        throw new Error("Booking and listing tenant mismatch");
      }

      // Always calculate the price on the server.
      const newPrice = BookingPricingService.calculatePrice(
        listing.nightlyPrice,
        newDateRange
      );

      const oldDateRange = booking.dateRange;

      if (!oldDateRange) {
        throw new Error("Existing booking dates are missing");
      }

      // Reschedule Calendar within the same Sequelize transaction.
      // Any conflict or failure must roll back the entire operation.
      await this.calendarRepository.rescheduleRange(
        booking.listingId,
        booking.id,
        oldDateRange.checkInDate,
        oldDateRange.checkOutDate,
        newDateRange.checkInDate,
        newDateRange.checkOutDate
      );

      // Update Booking only after Calendar rescheduling succeeds.
      // Do not change the original booking status.
      booking.updateDates(newDateRange);
      booking.updatePrice(newPrice);

      await this.bookingRepository.save(booking);

      return booking.toJSON();
    });
  }
}
