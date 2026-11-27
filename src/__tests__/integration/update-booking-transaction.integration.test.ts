// FILE: src/__tests__/integration/update-booking-transaction.integration.test.ts


/**
 * Integration tests for atomic Booking date rescheduling.
 *
 * Uses:
 * - Real temporary SQLite database
 * - Real BookingModel and CalendarSlotModel
 * - Real SequelizeBookingRepository
 * - Real CalendarRepository
 * - Real UpdateBookingUseCase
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

import { UpdateBookingUseCase } from "@/core/booking/application/usecases/update-booking.usecase";

import { Booking } from "@/core/booking/domain/entities/booking.entity";

import { DateRange } from "@/core/booking/domain/value-objects/date-range.vo";

import { BookingStatus } from "@/core/booking/domain/value-objects/booking-status";

import { BookingLifecycleStatus } from "@/core/booking/domain/value-objects/booking-lifecycle.status";

import { SlotStatus } from "@/core/calendar/domain/value-objects/slot-status";

import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

import { runWithSequelizeTransaction } from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

import { IListingGateway } from "@/core/booking/domain/gateways/i-listing.gateway";

let sequelize: Sequelize;
let dbFile: string;

let bookingRepository: SequelizeBookingRepository;
let calendarRepository: CalendarRepository;

const BOOKING_ID = "update-transaction-booking-001";
const LISTING_ID = "update-transaction-listing-001";
const CUSTOMER_ID = "update-transaction-customer-001";
const TENANT_ID = "update-transaction-tenant-001";
const RESERVATION_NUMBER = "UPDATE-TEST-001";

const OLD_CHECK_IN = new Date("2026-12-01T00:00:00.000Z");
const OLD_CHECK_OUT = new Date("2026-12-03T00:00:00.000Z");

const NEW_CHECK_IN = new Date("2026-12-02T00:00:00.000Z");
const NEW_CHECK_OUT = new Date("2026-12-05T00:00:00.000Z");

function createTransactionManager(): ITransactionManager {
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      return sequelize.transaction(async (transaction) => {
        return runWithSequelizeTransaction(transaction, work);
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
    dateRange: new DateRange(
      OLD_CHECK_IN,
      OLD_CHECK_OUT
    ),
    price: 10000,
    status: BookingStatus.CONFIRMED,
    lifecycleStatus: BookingLifecycleStatus.UPCOMING,
    createdAt: new Date("2026-11-20T00:00:00.000Z"),
  });
}

function createListingGateway(): IListingGateway {
  return {
    getBookableListing: jest.fn(async () => ({
      id: LISTING_ID,
      tenantId: TENANT_ID,
      nightlyPrice: 5000,
      isBookable: true,
    })),
  };
}

function createUseCase(): UpdateBookingUseCase {
  return new UpdateBookingUseCase(
    bookingRepository,
    createListingGateway(),
    calendarRepository,
    createTransactionManager()
  );
}

function dateKey(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  return String(value).slice(0, 10);
}

async function seedTestData(): Promise<void> {
  await bookingRepository.save(createBooking());

  // Original reservation occupies December 1 and December 2.
  await CalendarSlotModel.bulkCreate([
    {
      id: "update-transaction-slot-001",
      listingId: LISTING_ID,
      date: OLD_CHECK_IN,
      status: SlotStatus.RESERVED,
      bookingId: BOOKING_ID,
    },
    {
      id: "update-transaction-slot-002",
      listingId: LISTING_ID,
      date: new Date("2026-12-02T00:00:00.000Z"),
      status: SlotStatus.RESERVED,
      bookingId: BOOKING_ID,
    },
  ]);
}

beforeAll(async () => {
  dbFile = path.join(
    os.tmpdir(),
    `update-booking-transaction-${Date.now()}-${process.pid}.sqlite`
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

describe("UpdateBookingUseCase transaction integration", () => {
  it("should update Booking and Calendar dates atomically", async () => {
    const useCase = createUseCase();

    await useCase.execute({
      id: BOOKING_ID,
      checkInDate: "2026-12-02",
      checkOutDate: "2026-12-05",
    });

    // Read fresh records directly from the database.
    const savedBooking = await BookingModel.findByPk(BOOKING_ID);

    const savedSlots = await CalendarSlotModel.findAll({
      where: {
        listingId: LISTING_ID,
      },
      order: [["date", "ASC"]],
    });

    expect(savedBooking).not.toBeNull();

    expect(dateKey(savedBooking!.checkInDate)).toBe("2026-12-02");
    expect(dateKey(savedBooking!.checkOutDate)).toBe("2026-12-05");

    // Three nights x 5000 = 15000.
    expect(Number(savedBooking!.price)).toBe(15000);

    // CONFIRMED must remain CONFIRMED.
    expect(savedBooking!.status).toBe(BookingStatus.CONFIRMED);

    // Three dates must now be reserved.
    // Four calendar records exist: one released date and three reserved dates.
expect(savedSlots).toHaveLength(4);

const reservedSlots = savedSlots.filter(
  (slot) => slot.status === "RESERVED"
);

// Exactly three dates must now be reserved.
expect(reservedSlots).toHaveLength(3);

    const slotMap = new Map(
      savedSlots.map((slot) => [
        dateKey(slot.date),
        slot,
      ])
    );

    // December 1 is no longer part of the reservation.
    const releasedSlot = slotMap.get("2026-12-01");

    expect(releasedSlot).toBeDefined();
    expect(releasedSlot!.status).toBe(SlotStatus.AVAILABLE);
    expect(releasedSlot!.bookingId).toBeNull();

    // December 2 remains reserved.
    const overlappingSlot = slotMap.get("2026-12-02");

    expect(overlappingSlot).toBeDefined();
    expect(overlappingSlot!.status).toBe(SlotStatus.RESERVED);
    expect(overlappingSlot!.bookingId).toBe(BOOKING_ID);

    // December 3 and December 4 are newly reserved.
    for (const date of ["2026-12-03", "2026-12-04"]) {
      const slot = slotMap.get(date);

      expect(slot).toBeDefined();
      expect(slot!.status).toBe(SlotStatus.RESERVED);
      expect(slot!.bookingId).toBe(BOOKING_ID);
    }
  });

  it("should rollback Booking and Calendar when Booking save fails after the database update", async () => {
    const useCase = createUseCase();

    /**
     * Execute the REAL repository save first.
     * Then inject an error.
     *
     * This proves that even when the Booking UPDATE SQL
     * has already executed, the transaction rolls back
     * both Booking and Calendar changes.
     */
    const originalSave = bookingRepository.save.bind(
      bookingRepository
    );

    const saveSpy = jest
      .spyOn(bookingRepository, "save")
      .mockImplementation(async (updatedBooking: Booking) => {
        await originalSave(updatedBooking);

        throw new Error(
          "Injected failure after Booking database update"
        );
      });

    await expect(
      useCase.execute({
        id: BOOKING_ID,
        checkInDate: "2026-12-02",
        checkOutDate: "2026-12-05",
      })
    ).rejects.toThrow(
      "Injected failure after Booking database update"
    );

    saveSpy.mockRestore();

    // Read fresh records after transaction rollback.
    const savedBooking = await BookingModel.findByPk(BOOKING_ID);

    const savedSlots = await CalendarSlotModel.findAll({
      where: {
        listingId: LISTING_ID,
      },
      order: [["date", "ASC"]],
    });

    // Booking must retain its original dates and price.
    expect(savedBooking).not.toBeNull();

    expect(dateKey(savedBooking!.checkInDate)).toBe("2026-12-01");
    expect(dateKey(savedBooking!.checkOutDate)).toBe("2026-12-03");

    expect(Number(savedBooking!.price)).toBe(10000);

    expect(savedBooking!.status).toBe(BookingStatus.CONFIRMED);

    // Calendar must retain exactly the original two reserved dates.
    expect(savedSlots).toHaveLength(2);

    for (const slot of savedSlots) {
      expect(slot.status).toBe(SlotStatus.RESERVED);
      expect(slot.bookingId).toBe(BOOKING_ID);
    }

    const dates = savedSlots.map((slot) => dateKey(slot.date));

    expect(dates).toContain("2026-12-01");
    expect(dates).toContain("2026-12-02");

    // New dates must not remain after rollback.
    expect(dates).not.toContain("2026-12-03");
    expect(dates).not.toContain("2026-12-04");
  });
});
