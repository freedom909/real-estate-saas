//src/core/booking/application/usecases/create-booking.usecase.ts


import { injectable, inject } from "tsyringe";
import { v4 as uuidv4 } from "uuid";

import { TOKENS_BOOKING } from "@/modules/tokens/booking.tokens";
import { TOKENS_EVENT_BUS } from "@/modules/tokens/event.bus.token";
import { TOKENS_CALENDAR } from "@/modules/tokens/calendar.tokens";
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";

import { IBookingRepository } from "@/core/booking/domain/repositories/i-booking.repository";
import { Booking } from "@/core/booking/domain/entities/booking.entity";
import { DateRange } from "@/core/booking/domain/value-objects/date-range.vo";
import { BookingCreatedEvent } from "@/core/booking/domain/events/booking-created.event";

import { BookingLifecycleStatus } from "../../domain/value-objects/booking-lifecycle.status";
import { BookingPricingService } from "../../domain/service/booking-pricing.service";
import { IListingGateway } from "../../domain/gateways/i-listing.gateway";

import { ICalendarRepository } from "@/core/calendar/domain/repositories/i-calendar.repository";
import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

import { InMemoryEventBus } from "@/shared/eventbus/in-memory-event-bus";
import { generateReservationNumber } from "../reservation.number";
import { parseDateOnly } from "@/infrastructure/utils/parseDateOnly";
import { OutboxWriter } from "@/core/shared/infrastructure/outbox/outbox.writer";

export interface BookingActor {
  customerId: string;
}

export interface CreateBookingInput {
  listingId: string;
  checkInDate: string;
  checkOutDate: string;
  guests?: number;
}

@injectable()
export class CreateBookingUseCase {
  constructor(
    @inject(TOKENS_BOOKING.repository.bookingRepository)
    private repo: IBookingRepository,

    @inject(TOKENS_EVENT_BUS.eventBus)
    private eventBus: InMemoryEventBus,

    @inject(TOKENS_BOOKING.gateway.listingGateway)
    private listingGateway: IListingGateway,

    @inject(TOKENS_CALENDAR.repos.calendarRepository)
    private calendarRepository: ICalendarRepository,

    @inject(TOKENS_SHARED.sequelizeTransactionManager)
    private transactionManager: ITransactionManager,

    @inject(TOKENS_SHARED.services.outboxWriter)
    private outboxWriter: OutboxWriter
  ) {}

  async execute(input: CreateBookingInput, actor: BookingActor) {
    // 1. Validate required input.
    const missingInput: string[] = [];

    if (!input.listingId) missingInput.push("listingId");
    if (!input.checkInDate) missingInput.push("checkInDate");
    if (!input.checkOutDate) missingInput.push("checkOutDate");

    if (missingInput.length > 0) {
      throw new Error(
        `Missing required booking information: ${missingInput.join(", ")}`
      );
    }

    if (!actor?.customerId) {
      throw new Error("Missing required authentication: customerId");
    }

    // 2. Parse and validate dates.
    const checkIn = parseDateOnly(input.checkInDate);
    const checkOut = parseDateOnly(input.checkOutDate);

    const dateRange = new DateRange(checkIn, checkOut);

    // 3. Get trusted listing information.
    // This external call stays outside the SQL transaction.
    const listing = await this.listingGateway.getBookableListing(
      input.listingId
    );

    if (!listing) {
      throw new Error("Listing not found");
    }

    if (!listing.tenantId) {
      throw new Error("Listing has no tenant");
    }

    if (!listing.isBookable) {
      throw new Error("Listing is not available for booking");
    }

    if (
      !Number.isFinite(listing.nightlyPrice) ||
      listing.nightlyPrice < 0
    ) {
      throw new Error("Invalid listing price");
    }

    // Tenant ownership comes from the trusted Listing.
    const tenantId = listing.tenantId;

    // 4. Calculate price on the server.
    const price = BookingPricingService.calculatePrice(
      listing.nightlyPrice,
      dateRange
    );

    // 5. Create the Booking entity.
    const bookingId = uuidv4();
    const reservationNumber = generateReservationNumber();

    const booking = Booking.create({
      id: bookingId,
      listingId: input.listingId,
      reservationNumber,
      customerId: actor.customerId,
      tenantId,
      dateRange,
      price,
      lifecycleStatus: BookingLifecycleStatus.UPCOMING,
      cancelReason: null,
    });

    // 6. Reserve Calendar and save Booking in ONE SQL transaction.
    await this.transactionManager.run(async () => {
      await this.calendarRepository.reserveRange(
        input.listingId,
        bookingId,
        checkIn,
        checkOut
      );

      await this.repo.save(booking);
      await this.outboxWriter.write({
        eventId: uuidv4(),
    aggregateType: "BOOKING",
    aggregateId: booking.id,
    eventType: "BOOKING_CREATED",

    tenantId: booking.tenantId,
    customerId: booking.customerId,

    payload: {
      bookingId: booking.id,
      reservationNumber: booking.reservationNumber,
      listingId: booking.listingId,
      customerId: booking.customerId,
      tenantId: booking.tenantId,
      checkInDate: booking.dateRange.checkInDate,
      checkOutDate: booking.dateRange.checkOutDate,
      price: booking.price,
      status: booking.status,
      lifecycleStatus: booking.lifecycleStatus,
      },
    });
  });
    // 7. Publish the event only after the transaction commits.
    // Event failure must not roll back an already-created booking.
    try {
      await this.eventBus.publish(
        new BookingCreatedEvent(
          booking.id,
          booking.customerId,
          booking.tenantId,
          booking.listingId,
          booking.price,
          booking.dateRange.checkInDate,
          booking.dateRange.checkOutDate
        )
      );
    } catch (eventError) {
      console.error(
        "Booking saved, but event publishing failed:",
        eventError
      );
    }

    return booking.toJSON();
  }
}
