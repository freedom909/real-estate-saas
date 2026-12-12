/**
 * Integration tests for booking rules against a REAL SQLite database
 * (real CalendarRepository + real Reserve/Release use cases).
 *
 * Covers the 3 business scenarios:
 *  1. Re-booking the same listing with overlapping dates must FAIL
 *  2. Two clients booking the same dates concurrently — only ONE succeeds
 *  3. Slot reserved but booking save fails → calendar dates must be RELEASED
 *
 * Run: npx jest src/__tests__/integration/calendar-booking-rules.integration.test.ts --no-cache
 */



/**
 * Integration tests for Calendar and Booking rules.
 *
 * Uses a real temporary SQLite database.
 * No production MySQL connection.
 *
 * Booking creation uses:
 * - Real BookingModel
 * - Real SequelizeBookingRepository
 * - Real CalendarRepository
 * - Real Sequelize transaction + AsyncLocalStorage
 */

process.env.TZ = "UTC";

import "reflect-metadata";

import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  afterEach,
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

import { ReserveSlotUseCase } from "@/core/calendar/application/usecases/reserve-slot.usecase";

import { ReleaseSlotUseCase } from "@/core/calendar/application/usecases/release-slot.usecase";

import { BlockDatesUseCase } from "@/core/calendar/application/usecases/block-dates.usecase";

import { SlotStatus } from "@/core/calendar/domain/value-objects/slot-status";

import { CreateBookingUseCase } from "@/core/booking/application/usecases/create-booking.usecase";

import { Booking } from "@/core/booking/domain/entities/booking.entity";

import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

import { runWithSequelizeTransaction } from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";
import { OutboxEventInput } from "@/core/shared/infrastructure/outbox/outbox.types";

// ------------------------------------------------------------
// SQLite test database
// ------------------------------------------------------------

let sequelize: Sequelize;
let dbFile: string;

let calendarRepository: CalendarRepository;
let bookingRepository: SequelizeBookingRepository;

let reserveUseCase: ReserveSlotUseCase;
let releaseUseCase: ReleaseSlotUseCase;

const LISTING = "listing-1";
const TENANT = "tenant-1";
const mockOutboxWriter = {
  write: jest.fn<(event: OutboxEventInput) => Promise<void>>().mockResolvedValue(undefined),
};
const NIGHTLY_PRICE = 5000;

function createTransactionManager(): ITransactionManager {
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      return sequelize.transaction(async (transaction) => {
        return runWithSequelizeTransaction(transaction, work);
      });
    },
  };
}

function createListingGateway() {
  return {
    getBookableListing: jest.fn(async (listingId: string) => {
      if (listingId !== LISTING) {
        return null;
      }

      return {
        id: LISTING,
        tenantId: TENANT,
        nightlyPrice: NIGHTLY_PRICE,
        isBookable: true,
      };
    }),
  };
}

function createEventBus() {
  return {
    publish: jest.fn(async (_event: unknown) => undefined),
  };
}

function makeBookingUseCase(eventBus = createEventBus()) {
  const useCase = new CreateBookingUseCase(
    bookingRepository,
    eventBus as any,
    createListingGateway() as any,
    calendarRepository,
    createTransactionManager(),
    mockOutboxWriter as any,
  );

  return {
    useCase,
    eventBus,
  };
}

function bookingInput(
  checkInDate = "2026-07-10",
  checkOutDate = "2026-07-13"
) {
  return {
    listingId: LISTING,
    checkInDate,
    checkOutDate,
  };
}

async function slotsFor(checkIn: string, checkOut: string) {
  return calendarRepository.findSlots(
    LISTING,
    new Date(checkIn),
    new Date(checkOut)
  );
}

async function getSavedBookings() {
  return BookingModel.findAll({
    where: {
      listingId: LISTING,
    },
  });
}

async function getCalendarRows() {
  return CalendarSlotModel.findAll({
    where: {
      listingId: LISTING,
    },
    order: [["date", "ASC"]],
  });
}

beforeAll(async () => {
  // File-based SQLite avoids sharing an in-memory connection
  // between concurrent transaction attempts.
  dbFile = path.join(
    os.tmpdir(),
    `calendar-booking-rules-${Date.now()}-${process.pid}.sqlite`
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

  await sequelize.sync({
    force: true,
  });

  bookingRepository = new SequelizeBookingRepository();
  calendarRepository = new CalendarRepository();

  reserveUseCase = new ReserveSlotUseCase(calendarRepository);
  releaseUseCase = new ReleaseSlotUseCase(calendarRepository);
},30000);

beforeEach(async () => {
  await BookingModel.destroy({
    where: {},
    truncate: true,
  });

  await CalendarSlotModel.destroy({
    where: {},
    truncate: true,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await sequelize.close();

  try {
    fs.unlinkSync(dbFile);
  } catch {
    // Ignore temporary SQLite cleanup errors.
  }
},30000);

// ------------------------------------------------------------
// Scenario 1: overlapping reservations
// ------------------------------------------------------------

describe("Scenario 1: overlapping reservations", () => {
  it("rejects a second reservation with overlapping dates", async () => {
    const first = await reserveUseCase.execute({
      listingId: LISTING,
      bookingId: "booking-A",
      checkIn: "2026-07-10",
      checkOut: "2026-07-13",
    });

    expect(first.reserved).toBe(3);

    await expect(
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-B",
        checkIn: "2026-07-12",
        checkOut: "2026-07-15",
      })
    ).rejects.toThrow(/Some dates are unavailable/);

    const slots = await calendarRepository.findAllByListing(LISTING);

    expect(slots).toHaveLength(3);

    expect(
      slots.every(
        (slot) =>
          slot.status === SlotStatus.RESERVED &&
          slot.bookingId === "booking-A"
      )
    ).toBe(true);
  });

  it("rejects exactly the same dates", async () => {
    await reserveUseCase.execute({
      listingId: LISTING,
      bookingId: "booking-A",
      checkIn: "2026-07-10",
      checkOut: "2026-07-13",
    });

    await expect(
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-B",
        checkIn: "2026-07-10",
        checkOut: "2026-07-13",
      })
    ).rejects.toThrow(/Some dates are unavailable/);
  });

  it("rejects a partially overlapping range", async () => {
    await reserveUseCase.execute({
      listingId: LISTING,
      bookingId: "booking-A",
      checkIn: "2026-07-10",
      checkOut: "2026-07-13",
    });

    await expect(
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-B",
        checkIn: "2026-07-11",
        checkOut: "2026-07-12",
      })
    ).rejects.toThrow(/Some dates are unavailable/);
  });

  it("allows adjacent dates", async () => {
    await reserveUseCase.execute({
      listingId: LISTING,
      bookingId: "booking-A",
      checkIn: "2026-07-10",
      checkOut: "2026-07-13",
    });

    const adjacent = await reserveUseCase.execute({
      listingId: LISTING,
      bookingId: "booking-B",
      checkIn: "2026-07-13",
      checkOut: "2026-07-15",
    });

    expect(adjacent.reserved).toBe(2);
  });

  it("does not allow host-blocked dates to be reserved", async () => {
    const { CalendarSlot } = await import(
      "@/core/calendar/domain/entities/calendar-slot"
    );

    await calendarRepository.saveAll([
      CalendarSlot.create({
        id: "slot-blocked",
        listingId: LISTING,
        date: new Date("2026-07-11"),
        status: SlotStatus.BLOCKED,
        blockedBy: "host-1",
      }),
    ]);

    await expect(
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-A",
        checkIn: "2026-07-10",
        checkOut: "2026-07-12",
      })
    ).rejects.toThrow(/Some dates are unavailable/);
  });

  it("CreateBookingUseCase rejects an overlapping second booking", async () => {
    const a = makeBookingUseCase();
    const b = makeBookingUseCase();

    const bookingA = await a.useCase.execute(
      bookingInput("2026-07-10", "2026-07-13"),
      { customerId: "guest-1" }
    );

    expect(bookingA).toBeTruthy();

    await expect(
      b.useCase.execute(
        bookingInput("2026-07-12", "2026-07-15"),
        { customerId: "guest-2" }
      )
    ).rejects.toThrow(/Some dates are unavailable/);

    const savedBookings = await getSavedBookings();
    const slots = await calendarRepository.findAllByListing(LISTING);

    expect(savedBookings).toHaveLength(1);
    expect(savedBookings[0].id).toBe(bookingA.id);

    expect(slots).toHaveLength(3);
    expect(slots.every((slot) => slot.bookingId === bookingA.id)).toBe(true);
  });
});

// ------------------------------------------------------------
// Scenario 2: concurrent double booking
// ------------------------------------------------------------

describe("Scenario 2: concurrent double booking", () => {
  it("unique index prevents duplicate slots when conflict checks race", async () => {
    jest.spyOn(calendarRepository, "findConflicts").mockResolvedValue([]);

    const attempts = await Promise.allSettled([
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-A",
        checkIn: "2026-07-10",
        checkOut: "2026-07-13",
      }),
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-B",
        checkIn: "2026-07-10",
        checkOut: "2026-07-13",
      }),
    ]);

    expect(
      attempts.filter((attempt) => attempt.status === "fulfilled")
    ).toHaveLength(1);

    expect(
      attempts.filter((attempt) => attempt.status === "rejected")
    ).toHaveLength(1);

    const slots = await calendarRepository.findAllByListing(LISTING);

    expect(slots).toHaveLength(3);

    expect(
      new Set(slots.map((slot) => slot.bookingId)).size
    ).toBe(1);
  });

  it("only one normal concurrent reservation succeeds", async () => {
    const attempts = await Promise.allSettled([
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-A",
        checkIn: "2026-07-10",
        checkOut: "2026-07-13",
      }),
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-B",
        checkIn: "2026-07-10",
        checkOut: "2026-07-13",
      }),
    ]);

    expect(
      attempts.filter((attempt) => attempt.status === "fulfilled")
    ).toHaveLength(1);

    expect(
      attempts.filter((attempt) => attempt.status === "rejected")
    ).toHaveLength(1);

    const slots = await calendarRepository.findAllByListing(LISTING);

    expect(slots).toHaveLength(3);
  });

  it("concurrent partially overlapping ranges do not double-book a night", async () => {
    const attempts = await Promise.allSettled([
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-A",
        checkIn: "2026-07-10",
        checkOut: "2026-07-13",
      }),
      reserveUseCase.execute({
        listingId: LISTING,
        bookingId: "booking-B",
        checkIn: "2026-07-12",
        checkOut: "2026-07-15",
      }),
    ]);

    expect(
      attempts.filter((attempt) => attempt.status === "fulfilled")
    ).toHaveLength(1);

    expect(
      attempts.filter((attempt) => attempt.status === "rejected")
    ).toHaveLength(1);

    const slots = await calendarRepository.findAllByListing(LISTING);

    const dates = slots.map((slot) =>
      slot.date instanceof Date
        ? slot.date.toISOString().slice(0, 10)
        : String(slot.date).slice(0, 10)
    );

    expect(new Set(dates).size).toBe(dates.length);
  });

  it("only one CreateBookingUseCase request wins a concurrent booking race", async () => {
    const a = makeBookingUseCase();
    const b = makeBookingUseCase();

    const attempts = await Promise.allSettled([
      a.useCase.execute(
        bookingInput("2026-07-10", "2026-07-13"),
        { customerId: "guest-1" }
      ),
      b.useCase.execute(
        bookingInput("2026-07-10", "2026-07-13"),
        { customerId: "guest-2" }
      ),
    ]);

    const fulfilled = attempts.filter(
      (attempt): attempt is PromiseFulfilledResult<any> =>
        attempt.status === "fulfilled"
    );

    const rejected = attempts.filter(
      (attempt) => attempt.status === "rejected"
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const savedBookings = await getSavedBookings();

    expect(savedBookings).toHaveLength(1);

    const winnerId = fulfilled[0].value.id;

    expect(savedBookings[0].id).toBe(winnerId);

    const slots = await calendarRepository.findAllByListing(LISTING);

    expect(slots).toHaveLength(3);

    expect(
      slots.every(
        (slot) =>
          slot.bookingId === winnerId &&
          slot.status === SlotStatus.RESERVED
      )
    ).toBe(true);
  });
});

// ------------------------------------------------------------
// Scenario 3: atomic Booking + Calendar transaction
// ------------------------------------------------------------

describe("Scenario 3: atomic Booking and Calendar transaction", () => {
  it("rolls back Calendar reservation when Booking save fails", async () => {
    const { useCase, eventBus } = makeBookingUseCase();

    const originalSave = bookingRepository.save.bind(bookingRepository);

    const saveSpy = jest
      .spyOn(bookingRepository, "save")
      .mockImplementation(async (booking: Booking) => {
        await originalSave(booking);

        // Simulate failure after the actual INSERT.
        throw new Error("DB save failed");
      });

    try {
      await expect(
        useCase.execute(
          bookingInput(),
          { customerId: "guest-1" }
        )
      ).rejects.toThrow("DB save failed");
    } finally {
      saveSpy.mockRestore();
    }

    const savedBookings = await getSavedBookings();
    const slots = await calendarRepository.findAllByListing(LISTING);

    // Both database operations must roll back.
    expect(savedBookings).toHaveLength(0);
    expect(slots).toHaveLength(0);

    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("allows another guest to book after a failed transaction", async () => {
    const failed = makeBookingUseCase();

    const originalSave = bookingRepository.save.bind(bookingRepository);

    const saveSpy = jest
      .spyOn(bookingRepository, "save")
      .mockImplementation(async (booking: Booking) => {
        await originalSave(booking);
        throw new Error("DB save failed");
      });

    try {
      await expect(
        failed.useCase.execute(
          bookingInput(),
          { customerId: "guest-1" }
        )
      ).rejects.toThrow("DB save failed");
    } finally {
      saveSpy.mockRestore();
    }

    // The failed transaction must leave no Booking or Calendar rows.
    expect(await getSavedBookings()).toHaveLength(0);
    expect(await calendarRepository.findAllByListing(LISTING)).toHaveLength(0);

    // A new guest can immediately book the same dates.
    const retry = makeBookingUseCase();

    const booking = await retry.useCase.execute(
      bookingInput(),
      { customerId: "guest-2" }
    );

    expect(booking).toBeTruthy();

    const savedBookings = await getSavedBookings();
    const slots = await calendarRepository.findAllByListing(LISTING);

    expect(savedBookings).toHaveLength(1);
    expect(savedBookings[0].id).toBe(booking.id);

    expect(slots).toHaveLength(3);

    expect(
      slots.every(
        (slot) =>
          slot.status === SlotStatus.RESERVED &&
          slot.bookingId === booking.id
      )
    ).toBe(true);
  });

  it("keeps Booking and Calendar committed when event publishing fails", async () => {
    const eventBus = {
      publish: jest.fn(async (_event: unknown) => {
        throw new Error("event bus down");
      }),
    };

    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      const { useCase } = makeBookingUseCase(eventBus);

      const booking = await useCase.execute(
        bookingInput(),
        { customerId: "guest-1" }
      );

      const savedBookings = await getSavedBookings();
      const slots = await calendarRepository.findAllByListing(LISTING);

      expect(savedBookings).toHaveLength(1);
      expect(savedBookings[0].id).toBe(booking.id);

      expect(slots).toHaveLength(3);

      expect(
        slots.every(
          (slot) =>
            slot.status === SlotStatus.RESERVED &&
            slot.bookingId === booking.id
        )
      ).toBe(true);

      expect(eventBus.publish).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("does not save Booking when Calendar reservation fails", async () => {
    await reserveUseCase.execute({
      listingId: LISTING,
      bookingId: "booking-existing",
      checkIn: "2026-07-10",
      checkOut: "2026-07-13",
    });

    const { useCase, eventBus } = makeBookingUseCase();

    const saveSpy = jest.spyOn(bookingRepository, "save");

    await expect(
      useCase.execute(
        bookingInput("2026-07-11", "2026-07-12"),
        { customerId: "guest-2" }
      )
    ).rejects.toThrow(/Some dates are unavailable/);

    expect(saveSpy).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();

    const savedBookings = await getSavedBookings();

    expect(savedBookings).toHaveLength(0);
  });
});

// ------------------------------------------------------------
// ReleaseSlotUseCase persistence
// ------------------------------------------------------------

describe("ReleaseSlotUseCase persistence", () => {
  it("updates existing reservation rows back to AVAILABLE", async () => {
    await reserveUseCase.execute({
      listingId: LISTING,
      bookingId: "booking-A",
      checkIn: "2026-07-10",
      checkOut: "2026-07-13",
    });

    const result = await releaseUseCase.execute({
      bookingId: "booking-A",
      reason: "test",
    });

    expect(result.released).toBe(3);

    const slots = await slotsFor("2026-07-10", "2026-07-13");

    expect(slots).toHaveLength(3);

    expect(
      slots.every(
        (slot) =>
          slot.status === SlotStatus.AVAILABLE &&
          !slot.bookingId
      )
    ).toBe(true);
  });

  it("is idempotent for unknown bookings", async () => {
    const result = await releaseUseCase.execute({
      bookingId: "ghost-booking",
    });

    expect(result.released).toBe(0);
  });
});

// ------------------------------------------------------------
// BlockDatesUseCase atomic persistence
// ------------------------------------------------------------

describe("BlockDatesUseCase atomic persistence", () => {
  function makeBlockUseCase() {
    return new BlockDatesUseCase(calendarRepository);
  }

  async function createExistingSlot(input: {
    id: string;
    date: string;
    status: SlotStatus;
    bookingId?: string;
    blockedBy?: string;
  }) {
    return CalendarSlotModel.create({
      id: input.id,
      listingId: LISTING,
      date: new Date(input.date),
      status: input.status,
      ...(input.bookingId ? { bookingId: input.bookingId } : {}),
      ...(input.blockedBy ? { blockedBy: input.blockedBy } : {}),
    });
  }

  async function getRows() {
    return CalendarSlotModel.findAll({
      where: {
        listingId: LISTING,
      },
      order: [["date", "ASC"]],
    });
  }

  it("blocks three consecutive dates", async () => {
    const result = await makeBlockUseCase().execute({
      listingId: LISTING,
      userId: "host-1",
      checkIn: "2026-08-10",
      checkOut: "2026-08-13",
    });

    expect(result.blocked).toBe(3);

    const rows = await getRows();

    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.status === SlotStatus.BLOCKED)).toBe(true);
    expect(rows.every((row) => row.blockedBy === "host-1")).toBe(true);
    expect(rows.every((row) => !row.bookingId)).toBe(true);
  });

  it("rejects the entire block operation when a date is RESERVED", async () => {
    await createExistingSlot({
      id: "reserved-slot",
      date: "2026-08-11",
      status: SlotStatus.RESERVED,
      bookingId: "booking-1",
    });

    await expect(
      makeBlockUseCase().execute({
        listingId: LISTING,
        userId: "host-1",
        checkIn: "2026-08-10",
        checkOut: "2026-08-13",
      })
    ).rejects.toThrow();

    const rows = await getRows();

    const reserved = rows.find((row) => {
      const date =
        row.date instanceof Date
          ? row.date.toISOString().slice(0, 10)
          : String(row.date).slice(0, 10);

      return date === "2026-08-11";
    });

    expect(reserved?.status).toBe(SlotStatus.RESERVED);
    expect(reserved?.bookingId).toBe("booking-1");

    expect(rows.some((row) => row.status === SlotStatus.BLOCKED)).toBe(false);
  });

  it("rejects the entire block operation when a date is OCCUPIED", async () => {
    await createExistingSlot({
      id: "occupied-slot",
      date: "2026-08-11",
      status: SlotStatus.OCCUPIED,
      bookingId: "booking-2",
    });

    await expect(
      makeBlockUseCase().execute({
        listingId: LISTING,
        userId: "host-1",
        checkIn: "2026-08-10",
        checkOut: "2026-08-13",
      })
    ).rejects.toThrow();

    const rows = await getRows();

    const occupied = rows.find((row) => {
      const date =
        row.date instanceof Date
          ? row.date.toISOString().slice(0, 10)
          : String(row.date).slice(0, 10);

      return date === "2026-08-11";
    });

    expect(occupied?.status).toBe(SlotStatus.OCCUPIED);
    expect(occupied?.bookingId).toBe("booking-2");

    expect(rows.some((row) => row.status === SlotStatus.BLOCKED)).toBe(false);
  });

  it("does not overwrite an existing BLOCKED date or its original blockedBy", async () => {
    await createExistingSlot({
      id: "blocked-slot",
      date: "2026-08-11",
      status: SlotStatus.BLOCKED,
      blockedBy: "host-original",
    });

    await expect(
      makeBlockUseCase().execute({
        listingId: LISTING,
        userId: "host-another",
        checkIn: "2026-08-10",
        checkOut: "2026-08-13",
      })
    ).rejects.toThrow();

    const rows = await getRows();

    const existing = rows.find((row) => {
      const date =
        row.date instanceof Date
          ? row.date.toISOString().slice(0, 10)
          : String(row.date).slice(0, 10);

      return date === "2026-08-11";
    });

    expect(existing?.status).toBe(SlotStatus.BLOCKED);
    expect(existing?.blockedBy).toBe("host-original");

    expect(
      rows.some((row) => row.blockedBy === "host-another")
    ).toBe(false);
  });

  it("blocks existing AVAILABLE dates without duplicate rows", async () => {
    await createExistingSlot({
      id: "available-slot",
      date: "2026-08-11",
      status: SlotStatus.AVAILABLE,
    });

    const result = await makeBlockUseCase().execute({
      listingId: LISTING,
      userId: "host-1",
      checkIn: "2026-08-10",
      checkOut: "2026-08-13",
    });

    expect(result.blocked).toBe(3);

    const rows = await getRows();

    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.status === SlotStatus.BLOCKED)).toBe(true);
    expect(rows.every((row) => row.blockedBy === "host-1")).toBe(true);

    const existing = rows.find((row) => {
      const date =
        row.date instanceof Date
          ? row.date.toISOString().slice(0, 10)
          : String(row.date).slice(0, 10);

      return date === "2026-08-11";
    });

    expect(existing?.id).toBe("available-slot");
  });
});

