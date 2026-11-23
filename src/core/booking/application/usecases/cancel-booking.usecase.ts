import { injectable, inject } from "tsyringe";

import { TOKENS_BOOKING } from "@/modules/tokens/booking.tokens";
import { IBookingRepository } from "../../domain/repositories/i-booking.repository";
import { TOKENS_EVENT_BUS } from "@/modules/tokens/event.bus.token";
import { IEventBus } from "@/shared/eventbus/IEventBus";
import { BookingCancelledEvent } from "../../domain/events/booking-cancelled.event";

// ── Calendar Integration ──
import { TOKENS_CALENDAR } from "@/modules/tokens/calendar.tokens";
import { ReleaseSlotUseCase } from "@/core/calendar/application/usecases/release-slot.usecase";
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";
import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

@injectable()
export class CancelBookingUseCase {
  constructor(
    @inject(TOKENS_BOOKING.repository.bookingRepository)
    private readonly bookingRepository: IBookingRepository,

    @inject(TOKENS_EVENT_BUS.eventBus)
    private readonly eventBus: IEventBus,

    @inject(TOKENS_CALENDAR.usecase.releaseSlotUseCase)
    private readonly releaseSlotUseCase: ReleaseSlotUseCase,

    @inject(TOKENS_SHARED.sequelizeTransactionManager)
    private readonly transactionManager: ITransactionManager
  ) {}

  async execute(bookingId: string, reason: string) {
    if (!bookingId?.trim()) {
      throw new Error("bookingId is required");
    }

    // Booking cancellation and Calendar release must commit or rollback together.
    const booking = await this.transactionManager.run(async () => {
      // Lock the Booking row to prevent concurrent cancellation.
      const currentBooking =
        await this.bookingRepository.findByIdForUpdateById(bookingId);

      if (!currentBooking) {
        throw new Error("Booking not found");
      }

      try {
        currentBooking.cancel(reason);
      } catch {
        if (currentBooking.status === "CANCELLED") {
          throw new Error("Booking is already cancelled");
        }

        if (currentBooking.status === "COMPLETED") {
          throw new Error("Cannot cancel a completed booking");
        }

        throw new Error(
          `Cannot cancel a booking in ${currentBooking.status} status`
        );
      }

      // Save Booking inside the active SQL transaction.
      await this.bookingRepository.save(currentBooking);

      // Release Calendar RESERVED slots inside the same SQL transaction.
      // Any failure must propagate and roll back the Booking update.
      await this.releaseSlotUseCase.execute({
        bookingId: currentBooking.id,
        reason,
      });

      return currentBooking;
    });

    // Publish only after the SQL transaction has committed.
    await this.eventBus.publish(
      new BookingCancelledEvent(
        booking.id,
        booking.customerId,
        booking.tenantId,
        booking.listingId,
        booking.price,
        booking.dateRange.checkInDate,
        booking.dateRange.checkOutDate,
        reason
      )
    );

    return booking;
  }
}
