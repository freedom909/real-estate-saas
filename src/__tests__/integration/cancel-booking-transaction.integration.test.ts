// cancel-booking-transaction.integration.test.ts


/**
 * Integration tests for atomic Booking cancellation and Calendar release.
 *
 * Uses:
 * - Real SQLite temporary database
 * - Real BookingModel and CalendarSlotModel
 * - Real SequelizeBookingRepository
 * - Real CalendarRepository
 * - Real CancelBookingUseCase
 * - Real Sequelize transactions with AsyncLocalStorage context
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

import { ReleaseSlotUseCase } from "@/core/calendar/application/usecases/release-slot.usecase";

import { CancelBookingUseCase } from "@/core/booking/application/usecases/cancel-booking.usecase";

import { Booking } from "@/core/booking/domain/entities/booking.entity";

import { DateRange } from "@/core/booking/domain/value-objects/date-range.vo";

import { BookingStatus } from "@/core/booking/domain/value-objects/booking-status";

import { BookingLifecycleStatus } from "@/core/booking/domain/value-objects/booking-lifecycle.status";

import { SlotStatus } from "@/core/calendar/domain/value-objects/slot-status";

import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

import { runWithSequelizeTransaction } from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

import { ICalendarRepository } from "@/core/calendar/domain/repositories/i-calendar.repository";
import { CalendarSlot } from "@/core/calendar/domain/entities/calendar-slot";

let sequelize: Sequelize;

let dbFile: string;

let bookingRepository: SequelizeBookingRepository;

let calendarRepository: CalendarRepository;

const BOOKING_ID = "cancel-transaction-booking-001";

const LISTING_ID = "cancel-transaction-listing-001";

const CUSTOMER_ID = "cancel-transaction-customer-001";

const TENANT_ID = "cancel-transaction-tenant-001";

const RESERVATION_NUMBER = "CANCEL-TEST-001";

const CHECK_IN = new Date("2026-12-01T00:00:00.000Z");

const CHECK_OUT = new Date("2026-12-02T00:00:00.000Z");

const CALENDAR_DATE = new Date("2026-12-01T00:00:00.000Z");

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

function createBooking(): Booking {
  return Booking.rehydrate({
    id: BOOKING_ID,
    reservationNumber: RESERVATION_NUMBER,
    listingId: LISTING_ID,
    customerId: CUSTOMER_ID,
    tenantId: TENANT_ID,
    dateRange: new DateRange(CHECK_IN, CHECK_OUT),
    price: 5000,
    status: BookingStatus.CONFIRMED,
    lifecycleStatus: BookingLifecycleStatus.UPCOMING,
    createdAt: new Date("2026-11-20T00:00:00.000Z"),
  });
}

function createEventBus() {
  return {
    publish: jest.fn(async (_event: unknown) => undefined),
  };
}

function createCancelUseCase(
  releaseUseCase: ReleaseSlotUseCase,
  eventBus: ReturnType<typeof createEventBus>
): CancelBookingUseCase {
  return new CancelBookingUseCase(
    bookingRepository,
    eventBus as any,
    releaseUseCase,
    createTransactionManager()
  );
}

async function seedTestData(): Promise<void> {
  await bookingRepository.save(createBooking());

  await CalendarSlotModel.create({
    id: "cancel-transaction-slot-001",
    listingId: LISTING_ID,
    date: CALENDAR_DATE,
    status: SlotStatus.RESERVED,
    bookingId: BOOKING_ID,
  });
}

beforeAll(async () => {
  dbFile = path.join(
    os.tmpdir(),
    `cancel-booking-transaction-${Date.now()}-${process.pid}.sqlite`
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

  await sequelize.sync({ force: true });

  bookingRepository = new SequelizeBookingRepository();
  calendarRepository = new CalendarRepository();
}, 30000);

beforeEach(async () => {
  await BookingModel.destroy({
    where: {},
    truncate: true,
  });

  await CalendarSlotModel.destroy({
    where: {},
    truncate: true,
  });

  await seedTestData();
});

afterAll(async () => {
  await sequelize.close();

  try {
    fs.unlinkSync(dbFile);
  } catch {
    // Ignore temporary SQLite cleanup errors.
  }
});

describe("CancelBookingUseCase transaction integration", () => {

  it("should cancel Booking and release Calendar atomically", async () => {
    const eventBus = createEventBus();

    const releaseUseCase = new ReleaseSlotUseCase(
      calendarRepository
    );

    const useCase = createCancelUseCase(
      releaseUseCase,
      eventBus
    );

    await useCase.execute(
      BOOKING_ID,
      "Customer requested cancellation"
    );

    const savedBooking = await BookingModel.findByPk(
      BOOKING_ID
    );

    const savedSlot = await CalendarSlotModel.findOne({
      where: {
        listingId: LISTING_ID,
      },
    });

    expect(savedBooking).not.toBeNull();

    expect(savedBooking?.status).toBe(
      BookingStatus.CANCELLED
    );

    expect(savedBooking?.cancelReason).toBe(
      "Customer requested cancellation"
    );

    expect(savedSlot).not.toBeNull();

    expect(savedSlot?.status).toBe(
      SlotStatus.AVAILABLE
    );

    expect(savedSlot?.bookingId).toBeNull();

    expect(eventBus.publish).toHaveBeenCalledTimes(1);
  });

  it("should rollback Booking and Calendar when release fails after Calendar update", async () => {
    const eventBus = createEventBus();

    /**
     * Important:
     * First execute the REAL CalendarRepository release.
     * Then inject an error.
     *
     * Both database updates have therefore occurred inside
     * the same transaction before the error is thrown.
     */
    const failingCalendarRepository: ICalendarRepository = {
        ...calendarRepository,

        releaseByBookingId: async (bookingId: string) => {
            await calendarRepository.releaseByBookingId(
                bookingId
            );

            throw new Error(
                "Injected failure after Calendar release"
            );
        },
        findSlots: function (listingId: string, checkIn: Date, checkOut: Date): Promise<CalendarSlot[]> {
            throw new Error("Function not implemented.");
        },
        findAllByListing: function (listingId: string): Promise<CalendarSlot[]> {
            throw new Error("Function not implemented.");
        },
        findByBookingId: function (bookingId: string): Promise<CalendarSlot[]> {
            throw new Error("Function not implemented.");
        },
        findByListingAndDate: function (listingId: string, date: Date): Promise<CalendarSlot | null> {
            throw new Error("Function not implemented.");
        },
        saveAll: function (slots: CalendarSlot[]): Promise<void> {
            throw new Error("Function not implemented.");
        },
        tryReserve: function (slotId: string, bookingId: string): Promise<boolean> {
            throw new Error("Function not implemented.");
        },
        findConflicts: function (listingId: string, checkIn: Date, checkOut: Date): Promise<CalendarSlot[]> {
            throw new Error("Function not implemented.");
        },
        deleteByListing: function (listingId: string): Promise<void> {
            throw new Error("Function not implemented.");
        },
        reserveRange: function (listingId: string, bookingId: string, checkIn: Date, checkOut: Date): Promise<number> {
            throw new Error("Function not implemented.");
        },
        blockRange: function (listingId: string, userId: string, checkIn: Date, checkOut: Date): Promise<number> {
            throw new Error("Function not implemented.");
        },
        rescheduleRange: function (listingId: string, bookingId: string, oldCheckIn: Date, oldCheckOut: Date, newCheckIn: Date, newCheckOut: Date): Promise<number> {
            throw new Error("Function not implemented.");
        }
    };

    const releaseUseCase = new ReleaseSlotUseCase(
      failingCalendarRepository
    );

    const useCase = createCancelUseCase(
      releaseUseCase,
      eventBus
    );

    await expect(
      useCase.execute(
        BOOKING_ID,
        "Customer requested cancellation"
      )
    ).rejects.toThrow(
      "Injected failure after Calendar release"
    );

    /**
     * Re-read from the database after the failed transaction.
     * These are fresh queries, not the in-memory Domain object.
     */
    const savedBooking = await BookingModel.findByPk(
      BOOKING_ID
    );

    const savedSlot = await CalendarSlotModel.findOne({
      where: {
        listingId: LISTING_ID,
      },
    });

    // Booking update must have rolled back.
    expect(savedBooking).not.toBeNull();

    expect(savedBooking?.status).toBe(
      BookingStatus.CONFIRMED
    );

    expect(savedBooking?.cancelReason).toBeNull();

    expect(savedBooking?.canceledAt).toBeNull();

    // Calendar release must also have rolled back.
    expect(savedSlot).not.toBeNull();

    expect(savedSlot?.status).toBe(
      SlotStatus.RESERVED
    );

    expect(savedSlot?.bookingId).toBe(
      BOOKING_ID
    );

    // Event must not be published after a failed transaction.
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

});
