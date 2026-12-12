//src/__tests__/integration/create-booking-transaction.integration.test.ts


/**
 * Integration tests for atomic Booking creation and Calendar reservation.
 *
 * Uses:
 * - Real temporary SQLite database
 * - Real BookingModel and CalendarSlotModel
 * - Real SequelizeBookingRepository
 * - Real CalendarRepository
 * - Real CreateBookingUseCase
 * - Real Sequelize transactions with AsyncLocalStorage
 *
 * Does NOT connect to the production MySQL database.
 */

process.env.TZ = "UTC";

import "reflect-metadata";

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

import { Sequelize } from "sequelize";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import {
  initBookingModel,
  BookingModel,
} from "@/core/booking/infrastructure/models/booking.model";

import {
  initCalendarSlotModel,
  CalendarSlotModel,
} from "@/core/calendar/infrastructure/models/calendar-slot.model";

import { SequelizeBookingRepository } from "@/core/booking/infrastructure/repos/sequelizeBookingRepository";

import { CalendarRepository } from "@/core/calendar/infrastructure/persistence/calendar.repository";

import { CreateBookingUseCase } from "@/core/booking/application/usecases/create-booking.usecase";

import { IBookingRepository } from "@/core/booking/domain/repositories/i-booking.repository";

import { IListingGateway } from "@/core/booking/domain/gateways/i-listing.gateway";

import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

import { runWithSequelizeTransaction } from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

import { SlotStatus } from "@/core/calendar/domain/value-objects/slot-status";

import { BookingStatus } from "@/core/booking/domain/value-objects/booking-status";
import { Booking } from "@/core/booking/domain/entities/booking.entity";
import { OutboxEventInput } from "@/core/shared/infrastructure/outbox/outbox.types";
import { OutboxWriter } from "@/core/shared/infrastructure/outbox/outbox.writer";
import { OutboxRepository } from "@/core/shared/infrastructure/outbox/outbox.repository";
import OutboxEventModel, { initOutboxEventModel } from "@/core/shared/infrastructure/outbox/outbox-event.model";

let sequelize: Sequelize;
let dbFile: string;

let bookingRepository: SequelizeBookingRepository;
let calendarRepository: CalendarRepository;

const LISTING_ID = "create-transaction-listing-001";
const CUSTOMER_ID = "create-transaction-customer-001";
const TENANT_ID = "create-transaction-tenant-001";

const CHECK_IN = "2026-12-01";
const CHECK_OUT = "2026-12-04";

let outboxWriter: OutboxWriter;

const NIGHTLY_PRICE = 5000;
const EXPECTED_PRICE = 15000;

function createTransactionManager(): ITransactionManager {
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      return sequelize.transaction(async (transaction) => {
        return runWithSequelizeTransaction(
          transaction,
          work
        );
      });
    },
  };
}

function createListingGateway(): IListingGateway {
  return {
    getBookableListing: jest.fn(async () => ({
      id: LISTING_ID,
      tenantId: TENANT_ID,
      nightlyPrice: NIGHTLY_PRICE,
      isBookable: true,
    })),
  };
}

function createEventBus() {
  return {
    publish: jest.fn(async (_event: unknown) => undefined),
  };
}

function createUseCase(
  eventBus = createEventBus(),
  writer: OutboxWriter = outboxWriter
): CreateBookingUseCase {
  return new CreateBookingUseCase(
    bookingRepository,
    eventBus as any,
    createListingGateway(),
    calendarRepository,
    createTransactionManager(),
    writer,
  );
}

function createInput() {
  return {
    listingId: LISTING_ID,
    checkInDate: CHECK_IN,
    checkOutDate: CHECK_OUT,
  };
}

function dateKey(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  return String(value).slice(0, 10);
}

async function getSavedBookings() {
  return BookingModel.findAll({
    where: {
      listingId: LISTING_ID,
    },
  });
}

async function getSavedCalendarSlots() {
  return CalendarSlotModel.findAll({
    where: {
      listingId: LISTING_ID,
    },
    order: [["date", "ASC"]],
  });
}
async function getSavedOutboxEvents() {
  return OutboxEventModel.findAll({
    where: {
      aggregateType: "BOOKING",
      tenantId: TENANT_ID,
    },
  });
}
beforeAll(async () => {
  dbFile = path.join(
    os.tmpdir(),
    `create-booking-transaction-${Date.now()}-${process.pid}.sqlite`
  );

  sequelize = new Sequelize({
    dialect: "sqlite",
    storage: dbFile,
    logging: false,
    pool: {
      max: 1,
      min: 0,
      idle: 10000,
    },
  });

  initBookingModel(sequelize);
  initCalendarSlotModel(sequelize);

  // Outbox also uses this test SQLite connection.
  initOutboxEventModel(sequelize);

  await sequelize.sync({
    force: true,
  });

  bookingRepository = new SequelizeBookingRepository();
  calendarRepository = new CalendarRepository();

  outboxWriter = new OutboxWriter(
    new OutboxRepository()
  );
})

beforeEach(async () => {
  await BookingModel.destroy({
    where: {},
    truncate: true,
  });

  await CalendarSlotModel.destroy({
    where: {},
    truncate: true,
  });

  await OutboxEventModel.destroy({
    where: {},
    truncate: true,
  });
});

afterAll(async () => {
  await sequelize.close();

  try {
    fs.unlinkSync(dbFile);
  } catch {
    // Ignore temporary SQLite cleanup errors.
  }
});

describe("CreateBookingUseCase transaction integration", () => {

  it("should create Booking and reserve Calendar atomically", async () => {
    let bookingCountAtEventPublish = -1;
    let reservedSlotCountAtEventPublish = -1;

    const eventBus = {
      publish: jest.fn(async (_event: unknown) => {
        // These queries run when the event is published.
        // The transaction must already have committed.
        bookingCountAtEventPublish = await BookingModel.count({
          where: {
            listingId: LISTING_ID,
          },
        });

        reservedSlotCountAtEventPublish = await CalendarSlotModel.count({
          where: {
            listingId: LISTING_ID,
            status: SlotStatus.RESERVED,
          },
        });
      }),
    };

    const useCase = createUseCase(eventBus);

    const result = await useCase.execute(
      createInput(),
      {
        customerId: CUSTOMER_ID,
      }
    );

    const savedBookings = await getSavedBookings();
    const savedSlots = await getSavedCalendarSlots();


    // Booking must be saved.
    const savedOutboxEvents = await getSavedOutboxEvents();

    expect(savedOutboxEvents).toHaveLength(1);

    expect(savedOutboxEvents[0].aggregateType).toBe("BOOKING");
    expect(savedOutboxEvents[0].aggregateId).toBe(result.id);
    expect(savedOutboxEvents[0].eventType).toBe("BOOKING_CREATED");
    expect(savedOutboxEvents[0].tenantId).toBe(TENANT_ID);
    expect(savedOutboxEvents[0].customerId).toBe(CUSTOMER_ID);
    expect(savedOutboxEvents[0].status).toBe("PENDING");

    const savedBooking = savedBookings[0];

    expect(savedBooking.id).toBe(result.id);
    expect(savedBooking.listingId).toBe(LISTING_ID);
    expect(savedBooking.customerId).toBe(CUSTOMER_ID);
    expect(savedBooking.tenantId).toBe(TENANT_ID);

    // Server-side price: 3 nights x 5000.
    expect(Number(savedBooking.price)).toBe(EXPECTED_PRICE);

    // New Booking must start as PENDING.
    expect(savedBooking.status).toBe(BookingStatus.PENDING);

    expect(dateKey(savedBooking.checkInDate)).toBe(CHECK_IN);
    expect(dateKey(savedBooking.checkOutDate)).toBe(CHECK_OUT);
   
    // Calendar must reserve December 1, 2 and 3.
    // Checkout date December 4 is excluded.
    expect(savedSlots).toHaveLength(3);

    for (const slot of savedSlots) {
      expect(slot.status).toBe(SlotStatus.RESERVED);
      expect(slot.bookingId).toBe(savedBooking.id);
    }

    const reservedDates = savedSlots.map(
      (slot) => dateKey(slot.date)
    );

    expect(reservedDates).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]);

    // Event is published exactly once.
    expect(eventBus.publish).toHaveBeenCalledTimes(1);

    // Both records must already be visible when the event is published.
    expect(bookingCountAtEventPublish).toBe(1);
    expect(reservedSlotCountAtEventPublish).toBe(3);
  });

  it("should rollback Calendar reservation when Calendar operation fails after database writes", async () => {
    const eventBus = createEventBus();

    const useCase = createUseCase(eventBus);

    /**
     * Execute the REAL CalendarRepository reservation first.
     * Then inject an error.
     *
     * This ensures Calendar database writes have occurred
     * before the outer transaction is forced to fail.
     */
    const originalReserveRange =
      calendarRepository.reserveRange.bind(calendarRepository);

    const reserveSpy = jest
      .spyOn(calendarRepository, "reserveRange")
      .mockImplementation(
        async (
          listingId: string,
          bookingId: string,
          checkIn: Date,
          checkOut: Date
        ) => {
          await originalReserveRange(
            listingId,
            bookingId,
            checkIn,
            checkOut
          );

          throw new Error(
            "Injected failure after Calendar reservation"
          );
        }
      );

    try {
      await expect(
        useCase.execute(
          createInput(),
          {
            customerId: CUSTOMER_ID,
          }
        )
      ).rejects.toThrow(
        "Injected failure after Calendar reservation"
      );
    } finally {
      reserveSpy.mockRestore();
    }

    // Booking must not be saved.
    const savedBookings = await getSavedBookings();

    expect(savedBookings).toHaveLength(0);

    // Calendar reservation must also be rolled back.
    const savedSlots = await getSavedCalendarSlots();

    expect(savedSlots).toHaveLength(0);
    const savedOutboxEvents = await getSavedOutboxEvents();

    expect(savedOutboxEvents).toHaveLength(0);
    // Event must not be published.
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should rollback Calendar and Booking when Booking save fails after the database INSERT", async () => {
    const eventBus = createEventBus();

    const useCase = createUseCase(eventBus);

    /**
     * Execute the REAL Booking repository save first.
     * This performs the actual Booking INSERT.
     *
     * Then inject an error before the transaction commits.
     */
    const originalSave = bookingRepository.save.bind(
      bookingRepository
    );

    const saveSpy = jest
      .spyOn(bookingRepository, "save")
      .mockImplementation(async (booking: Booking) => {
        await originalSave(booking);

        throw new Error(
          "Injected failure after Booking database INSERT"
        );
      });

    try {
      await expect(
        useCase.execute(
          createInput(),
          {
            customerId: CUSTOMER_ID,
          }
        )
      ).rejects.toThrow(
        "Injected failure after Booking database INSERT"
      );
    } finally {
      saveSpy.mockRestore();
    }

    // Re-read fresh database records after rollback.
    const savedBookings = await getSavedBookings();
    const savedSlots = await getSavedCalendarSlots();

    // Booking INSERT must have rolled back.
    expect(savedBookings).toHaveLength(0);

    // Calendar reservation must also have rolled back.
    expect(savedSlots).toHaveLength(0);
    const savedOutboxEvents = await getSavedOutboxEvents();

    expect(savedOutboxEvents).toHaveLength(0);
    
    // Event must not be published after failed transaction.
    expect(eventBus.publish).not.toHaveBeenCalled();
  });


it("should rollback Booking and Outbox when Outbox write fails after INSERT", async () => {
  const eventBus = createEventBus();

  const useCase = createUseCase(eventBus);

  /**
   * Execute the REAL OutboxWriter first.
   *
   * The real OutboxRepository performs the actual INSERT.
   * Then inject an error before the outer transaction commits.
   *
   * This verifies that the Booking and Outbox INSERTs
   * are rolled back together.
   */
  const originalWrite = outboxWriter.write.bind(outboxWriter);

  const writeSpy = jest
    .spyOn(outboxWriter, "write")
    .mockImplementation(async (event) => {
      // Execute the real Outbox INSERT first.
      await originalWrite(event);

      // Inject failure after the INSERT.
      throw new Error(
        "Injected failure after Outbox INSERT"
      );
    });

  try {
    await expect(
      useCase.execute(
        createInput(),
        {
          customerId: CUSTOMER_ID,
        }
      )
    ).rejects.toThrow(
      "Injected failure after Outbox INSERT"
    );
  } finally {
    writeSpy.mockRestore();
  }

  // Re-read database records after transaction rollback.
  const savedBookings = await getSavedBookings();
  const savedSlots = await getSavedCalendarSlots();
  const savedOutboxEvents = await getSavedOutboxEvents();

  // Booking INSERT must have rolled back.
  expect(savedBookings).toHaveLength(0);

  // No Calendar reservation may remain.
  expect(savedSlots).toHaveLength(0);

  // The actual Outbox INSERT must also have rolled back.
  expect(savedOutboxEvents).toHaveLength(0);

  // No domain event may be published after transaction failure.
  expect(eventBus.publish).not.toHaveBeenCalled();
});


  it("should keep Booking and Calendar committed when event publishing fails", async () => {
    const eventBus = {
      publish: jest.fn(async (_event: unknown) => {
        throw new Error("Injected event publishing failure");
      }),
    };

    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      const useCase = createUseCase(eventBus);

      // Event failure is intentionally swallowed by the UseCase.
      const result = await useCase.execute(
        createInput(),
        {
          customerId: CUSTOMER_ID,
        }
      );

      const savedBookings = await getSavedBookings();
      const savedSlots = await getSavedCalendarSlots();
     const savedOutboxEvents = await getSavedOutboxEvents();

expect(savedOutboxEvents).toHaveLength(1);
expect(savedOutboxEvents[0].aggregateType).toBe("BOOKING");
expect(savedOutboxEvents[0].aggregateId).toBe(result.id);
expect(savedOutboxEvents[0].eventType).toBe("BOOKING_CREATED");
      // Database transaction must remain committed.
      expect(savedBookings).toHaveLength(1);
      expect(savedBookings[0].id).toBe(result.id);

      expect(savedSlots).toHaveLength(3);

      for (const slot of savedSlots) {
        expect(slot.status).toBe(SlotStatus.RESERVED);
        expect(slot.bookingId).toBe(result.id);
      }

      expect(eventBus.publish).toHaveBeenCalledTimes(1);

      expect(consoleErrorSpy).toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

})
