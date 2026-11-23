// src/__tests__/integration/calendar-reschedule.integration.test.ts


/**
 * Integration tests for CalendarRepository.rescheduleRange().
 *
 * Uses a real SQLite database and the real CalendarRepository.
 *
 * Covers:
 * 1. Extend a reservation.
 * 2. Shorten a reservation.
 * 3. Move a reservation to different dates.
 * 4. Reschedule to the same dates.
 * 5. Reject RESERVED / OCCUPIED / BLOCKED conflicts atomically.
 * 6. Reject old dates not owned by this booking.
 * 7. Reuse an outer transaction and roll back on failure.
 *
 * Run:
 * npx jest src/__tests__/integration/calendar-reschedule.integration.test.ts --runInBand --no-cache
 */

process.env.TZ = "UTC";

import "reflect-metadata";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import { Sequelize } from "sequelize";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import {
  initCalendarSlotModel,
  CalendarSlotModel,
} from "@/core/calendar/infrastructure/models/calendar-slot.model";

import { CalendarRepository } from "@/core/calendar/infrastructure/persistence/calendar.repository";

import { SlotStatus } from "@/core/calendar/domain/value-objects/slot-status";

import {
  runWithSequelizeTransaction,
} from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

let sequelize: Sequelize;
let dbFile: string;
let repo: CalendarRepository;

const LISTING_ID = "listing-reschedule-test";
const BOOKING_ID = "booking-reschedule-test";

function date(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

async function seedSlot(input: {
  date: string;
  status: SlotStatus;
  bookingId?: string;
}) {
  await CalendarSlotModel.create({
    id: `slot-${input.date}-${Math.random().toString(36).slice(2, 8)}`,
    listingId: LISTING_ID,
    date: date(input.date),
    status: input.status,
    ...(input.bookingId ? { bookingId: input.bookingId } : {}),
  });
}

async function seedReservation(
  bookingId: string,
  checkIn: string,
  checkOut: string
) {
  const cursor = date(checkIn);
  const end = date(checkOut);

  while (cursor.getTime() < end.getTime()) {
    const key = cursor.toISOString().slice(0, 10);

    await seedSlot({
      date: key,
      status: SlotStatus.RESERVED,
      bookingId,
    });

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
}

async function getRows() {
  const models = await CalendarSlotModel.findAll({
    where: { listingId: LISTING_ID },
    order: [["date", "ASC"]],
  });

  return models.map((model) => ({
    date: new Date(model.date).toISOString().slice(0, 10),
    status: model.status,
    bookingId: model.bookingId ?? null,
  }));
}

beforeAll(async () => {
  dbFile = path.join(
    os.tmpdir(),
    `calendar-reschedule-test-${Date.now()}-${process.pid}.sqlite`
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

  initCalendarSlotModel(sequelize);

  await sequelize.sync({ force: true });

  repo = new CalendarRepository();
});

afterAll(async () => {
  await sequelize.close();

  try {
    fs.unlinkSync(dbFile);
  } catch {
    // Ignore temporary database cleanup errors.
  }
});

beforeEach(async () => {
  await CalendarSlotModel.destroy({
    where: {},
  });
});

describe("CalendarRepository.rescheduleRange()", () => {
  it("extends a reservation and keeps overlapping dates reserved", async () => {
    await seedReservation(
      BOOKING_ID,
      "2026-07-10",
      "2026-07-13"
    );

    // Existing AVAILABLE date should be reusable.
    await seedSlot({
      date: "2026-07-13",
      status: SlotStatus.AVAILABLE,
    });

    const nights = await repo.rescheduleRange(
      LISTING_ID,
      BOOKING_ID,
      date("2026-07-10"),
      date("2026-07-13"),
      date("2026-07-10"),
      date("2026-07-15")
    );

    expect(nights).toBe(5);

    const rows = await getRows();

    expect(rows).toHaveLength(5);

    expect(
      rows.every(
        (row) =>
          row.status === SlotStatus.RESERVED &&
          row.bookingId === BOOKING_ID
      )
    ).toBe(true);

    expect(rows.map((row) => row.date)).toEqual([
      "2026-07-10",
      "2026-07-11",
      "2026-07-12",
      "2026-07-13",
      "2026-07-14",
    ]);
  });

  it("shortens a reservation and releases dates no longer needed", async () => {
    await seedReservation(
      BOOKING_ID,
      "2026-07-10",
      "2026-07-15"
    );

    const nights = await repo.rescheduleRange(
      LISTING_ID,
      BOOKING_ID,
      date("2026-07-10"),
      date("2026-07-15"),
      date("2026-07-10"),
      date("2026-07-12")
    );

    expect(nights).toBe(2);

    const rows = await getRows();

    expect(rows).toHaveLength(5);

    expect(rows[0]).toMatchObject({
      date: "2026-07-10",
      status: SlotStatus.RESERVED,
      bookingId: BOOKING_ID,
    });

    expect(rows[1]).toMatchObject({
      date: "2026-07-11",
      status: SlotStatus.RESERVED,
      bookingId: BOOKING_ID,
    });

    expect(
      rows.slice(2).every(
        (row) =>
          row.status === SlotStatus.AVAILABLE &&
          row.bookingId === null
      )
    ).toBe(true);
  });

  it("moves a reservation to a completely different date range", async () => {
    await seedReservation(
      BOOKING_ID,
      "2026-07-10",
      "2026-07-12"
    );

    const nights = await repo.rescheduleRange(
      LISTING_ID,
      BOOKING_ID,
      date("2026-07-10"),
      date("2026-07-12"),
      date("2026-07-20"),
      date("2026-07-23")
    );

    expect(nights).toBe(3);

    const rows = await getRows();

    expect(rows).toHaveLength(5);

    expect(rows.slice(0, 2)).toEqual([
      {
        date: "2026-07-10",
        status: SlotStatus.AVAILABLE,
        bookingId: null,
      },
      {
        date: "2026-07-11",
        status: SlotStatus.AVAILABLE,
        bookingId: null,
      },
    ]);

    expect(rows.slice(2).map((row) => ({
      date: row.date,
      status: row.status,
      bookingId: row.bookingId,
    }))).toEqual([
      {
        date: "2026-07-20",
        status: SlotStatus.RESERVED,
        bookingId: BOOKING_ID,
      },
      {
        date: "2026-07-21",
        status: SlotStatus.RESERVED,
        bookingId: BOOKING_ID,
      },
      {
        date: "2026-07-22",
        status: SlotStatus.RESERVED,
        bookingId: BOOKING_ID,
      },
    ]);
  });

  it("keeps the reservation unchanged when the date range is identical", async () => {
    await seedReservation(
      BOOKING_ID,
      "2026-07-10",
      "2026-07-13"
    );

    const before = await getRows();

    const nights = await repo.rescheduleRange(
      LISTING_ID,
      BOOKING_ID,
      date("2026-07-10"),
      date("2026-07-13"),
      date("2026-07-10"),
      date("2026-07-13")
    );

    const after = await getRows();

    expect(nights).toBe(3);
    expect(after).toEqual(before);
  });

  it.each([
    SlotStatus.RESERVED,
    SlotStatus.OCCUPIED,
    SlotStatus.BLOCKED,
  ])(
    "rejects a new date occupied by %s without changing the old reservation",
    async (conflictStatus) => {
      await seedReservation(
        BOOKING_ID,
        "2026-07-10",
        "2026-07-12"
      );

      await seedSlot({
        date: "2026-07-12",
        status: conflictStatus,
        ...(conflictStatus === SlotStatus.RESERVED
          ? { bookingId: "another-booking" }
          : {}),
      });

      const before = await getRows();

      await expect(
        repo.rescheduleRange(
          LISTING_ID,
          BOOKING_ID,
          date("2026-07-10"),
          date("2026-07-12"),
          date("2026-07-10"),
          date("2026-07-13")
        )
      ).rejects.toThrow(/New dates are unavailable/);

      const after = await getRows();

      expect(after).toEqual(before);
    }
  );

  it("rejects old dates that are missing or do not belong to this booking", async () => {
    await seedSlot({
      date: "2026-07-10",
      status: SlotStatus.RESERVED,
      bookingId: BOOKING_ID,
    });

    await seedSlot({
      date: "2026-07-11",
      status: SlotStatus.RESERVED,
      bookingId: "another-booking",
    });

    const before = await getRows();

    await expect(
      repo.rescheduleRange(
        LISTING_ID,
        BOOKING_ID,
        date("2026-07-10"),
        date("2026-07-12"),
        date("2026-07-20"),
        date("2026-07-22")
      )
    ).rejects.toThrow(/Old reservation is inconsistent/);

    const after = await getRows();

    expect(after).toEqual(before);
  });

  it("reuses an outer transaction and rolls back Calendar changes when it fails", async () => {
    await seedReservation(
      BOOKING_ID,
      "2026-07-10",
      "2026-07-12"
    );

    const before = await getRows();

    await expect(
      sequelize.transaction(async (transaction) => {
        await runWithSequelizeTransaction(
          transaction,
          async () => {
            await repo.rescheduleRange(
              LISTING_ID,
              BOOKING_ID,
              date("2026-07-10"),
              date("2026-07-12"),
              date("2026-07-20"),
              date("2026-07-22")
            );

            throw new Error("Simulated outer transaction failure");
          }
        );
      })
    ).rejects.toThrow("Simulated outer transaction failure");

    const after = await getRows();

    expect(after).toEqual(before);
  });
});
