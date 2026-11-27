// src/core/calendar/infrastructure/persistence/calendar.repository.ts

import { injectable } from "tsyringe";
import { Op, Transaction } from "sequelize";
import { ICalendarRepository } from "../../domain/repositories/i-calendar.repository";
import { CalendarSlot } from "../../domain/entities/calendar-slot";
import { CalendarSlotModel } from "../models/calendar-slot.model";
import { SlotStatus } from "../../domain/value-objects/slot-status";
import { v4 as uuidv4 } from "uuid";
import { getSequelizeTransaction } from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildNights(checkIn: Date, checkOut: Date): Date[] {
  if (
    !Number.isFinite(checkIn.getTime()) ||
    !Number.isFinite(checkOut.getTime()) ||
    checkIn >= checkOut
  ) {
    throw new Error("Invalid date range");
  }

  const cursor = new Date(
    Date.UTC(
      checkIn.getUTCFullYear(),
      checkIn.getUTCMonth(),
      checkIn.getUTCDate()
    )
  );

  const end = Date.UTC(
    checkOut.getUTCFullYear(),
    checkOut.getUTCMonth(),
    checkOut.getUTCDate()
  );

  const nights: Date[] = [];

  while (cursor.getTime() < end) {
    nights.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  if (nights.length === 0) {
    throw new Error("Date range must contain at least one night");
  }

  return nights;
}

@injectable()
export class CalendarRepository implements ICalendarRepository {
  async rescheduleRange(listingId: string, bookingId: string, oldCheckIn: Date, oldCheckOut: Date, newCheckIn: Date, newCheckOut: Date): Promise<number> {
    if (!listingId?.trim() || !bookingId?.trim()) {
      throw new Error("listingId and bookingId are required");
    }

    // Build both date ranges and validate them.
    const oldNights = buildNights(oldCheckIn, oldCheckOut);
    const newNights = buildNights(newCheckIn, newCheckOut);

    const oldDateKeys = new Set(oldNights.map(toDateKey));
    const newDateKeys = new Set(newNights.map(toDateKey));

    // Dates shared by both ranges remain reserved.
    const oldOnly = oldNights.filter(
      (date) => !newDateKeys.has(toDateKey(date))
    );

    const newOnly = newNights.filter(
      (date) => !oldDateKeys.has(toDateKey(date))
    );

    return this.withTransaction(async (transaction) => {
      // Read and lock existing rows in both ranges.
      const existing = await CalendarSlotModel.findAll({
        where: {
          listingId,
          [Op.or]: [
            {
              date: {
                [Op.gte]: oldNights[0],
                [Op.lt]: new Date(
                  Date.UTC(
                    oldCheckOut.getUTCFullYear(),
                    oldCheckOut.getUTCMonth(),
                    oldCheckOut.getUTCDate()
                  )
                ),
              },
            },
            {
              date: {
                [Op.gte]: newNights[0],
                [Op.lt]: new Date(
                  Date.UTC(
                    newCheckOut.getUTCFullYear(),
                    newCheckOut.getUTCMonth(),
                    newCheckOut.getUTCDate()
                  )
                ),
              },
            },
          ],
        },
        order: [["date", "ASC"]],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const byDate = new Map(
        existing.map((model) => [
          toDateKey(new Date(model.date)),
          model,
        ])
      );

      // Step 1: Verify every old date still belongs to this booking.
      // Never release dates owned by another booking.
      const invalidOldDates = oldNights.filter((date) => {
        const model = byDate.get(toDateKey(date));

        return (
          !model ||
          model.status !== SlotStatus.RESERVED ||
          model.bookingId !== bookingId
        );
      });

      if (invalidOldDates.length > 0) {
        throw new Error(
          `Old reservation is inconsistent: ${invalidOldDates
            .map(toDateKey)
            .join(", ")}`
        );
      }

      // Step 2: Validate every newly requested date before mutations.
      // Existing AVAILABLE rows are reusable.
      // Missing rows will be inserted later.
      const conflicts = newOnly.filter((date) => {
        const model = byDate.get(toDateKey(date));

        return (
          model !== undefined &&
          (
            model.status !== SlotStatus.AVAILABLE ||
            model.bookingId != null
          )
        );
      });

      if (conflicts.length > 0) {
        throw new Error(
          `New dates are unavailable: ${conflicts
            .map(toDateKey)
            .join(", ")}`
        );
      }

      // Step 3: Release dates that exist only in the old range.
      for (const date of oldOnly) {
        const key = toDateKey(date);
        const model = byDate.get(key);

        if (!model) {
          throw new Error(`Old reservation date is missing: ${key}`);
        }

        const [affected] = await CalendarSlotModel.update(
          {
            status: SlotStatus.AVAILABLE,
            bookingId: null,
            updatedAt: new Date(),
          },
          {
            where: {
              id: model.id,
              status: SlotStatus.RESERVED,
              bookingId,
            },
            transaction,
          }
        );

        if (affected !== 1) {
          throw new Error(`Failed to release old reservation date: ${key}`);
        }
      }

      // Step 4: Reserve newly requested dates that already have AVAILABLE rows.
      for (const date of newOnly) {
        const key = toDateKey(date);
        const model = byDate.get(key);

        if (!model) {
          continue;
        }

        const [affected] = await CalendarSlotModel.update(
          {
            status: SlotStatus.RESERVED,
            bookingId,
            blockedBy: null,
            updatedAt: new Date(),
          },
          {
            where: {
              id: model.id,
              status: SlotStatus.AVAILABLE,
              bookingId: null,
            },
            transaction,
          }
        );

        if (affected !== 1) {
          throw new Error(`Failed to reserve new date: ${key}`);
        }
      }

      // Step 5: Insert newly requested dates that have no row yet.
      const missing = newOnly.filter(
        (date) => !byDate.has(toDateKey(date))
      );

      if (missing.length > 0) {
        await CalendarSlotModel.bulkCreate(
          missing.map((date) => ({
            id: uuidv4(),
            listingId,
            date,
            status: SlotStatus.RESERVED,
            bookingId,
            blockedBy: null,
          })),
          { transaction }
        );
      }

      // Overlapping dates were deliberately left untouched.
      return newNights.length;
    });
  }

  /**
 * Reuse the transaction opened by an outer use case.
 * Otherwise create a transaction for this repository operation.
 */
  private async withTransaction<T>(
    work: (transaction: Transaction) => Promise<T>
  ): Promise<T> {
    const existingTransaction = getSequelizeTransaction();

    if (existingTransaction) {
      return work(existingTransaction);
    }

    const sequelize = CalendarSlotModel.sequelize;

    if (!sequelize) {
      throw new Error("Calendar database is not configured");
    }

    return sequelize.transaction(work);
  }


  async reserveRange(
    listingId: string,
    bookingId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<number> {
    if (!listingId || !bookingId) {
      throw new Error("listingId and bookingId are required");
    }

    const nights = buildNights(checkIn, checkOut);

    return this.withTransaction(async (transaction) => {
      const existing = await CalendarSlotModel.findAll({
        where: {
          listingId,
          date: {
            [Op.gte]: checkIn,
            [Op.lt]: checkOut,
          },
        },
        order: [["date", "ASC"]],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const byDate = new Map(
        existing.map((model) => [
          toDateKey(new Date(model.date)),
          model,
        ])
      );

      const conflicts = nights.filter((night) => {
        const model = byDate.get(toDateKey(night));

        return (
          model !== undefined &&
          (
            model.status !== SlotStatus.AVAILABLE ||
            model.bookingId != null
          )
        );
      });

      if (conflicts.length > 0) {
        throw new Error(
          `Some dates are unavailable: ${conflicts
            .map(toDateKey)
            .join(", ")}`
        );
      }

      // Claim existing AVAILABLE rows with compare-and-set updates.
      for (const night of nights) {
        const key = toDateKey(night);
        const model = byDate.get(key);

        if (!model) {
          continue;
        }

        const [affected] = await CalendarSlotModel.update(
          {
            status: SlotStatus.RESERVED,
            bookingId,
            blockedBy: null,
            updatedAt: new Date(),
          },
          {
            where: {
              id: model.id,
              status: SlotStatus.AVAILABLE,
              bookingId: null,
            },
            transaction,
          }
        );

        if (affected !== 1) {
          throw new Error(`Reservation conflict on ${key}`);
        }
      }

      // Insert nights that do not have a row yet.
      const missing = nights.filter(
        (night) => !byDate.has(toDateKey(night))
      );

      if (missing.length > 0) {
        await CalendarSlotModel.bulkCreate(
          missing.map((date) => ({
            id: uuidv4(),
            listingId,
            date,
            status: SlotStatus.RESERVED,
            bookingId,
            blockedBy: null,
          })),
          { transaction }
        );
      }

      return nights.length;
    });
  }


  async releaseByBookingId(bookingId: string): Promise<number> {
    if (!bookingId?.trim()) {
      throw new Error("bookingId is required");
    }

    return this.withTransaction(async (transaction) => {
      const [affected] = await CalendarSlotModel.update(
        {
          status: SlotStatus.AVAILABLE,
          bookingId: null,
          updatedAt: new Date(),
        },
        {
          where: {
            bookingId,
            status: SlotStatus.RESERVED,
          },
          transaction,
        }
      );

      return affected;
    });
  }

  async blockRange(
    listingId: string,
    userId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<number> {
    if (!listingId?.trim() || !userId?.trim()) {
      throw new Error("listingId and userId are required");
    }

    const nights = buildNights(checkIn, checkOut);

    return this.withTransaction(async (transaction) => {
      // Read and lock existing rows in the target date range.
      const existing = await CalendarSlotModel.findAll({
        where: {
          listingId,
          date: {
            [Op.gte]: checkIn,
            [Op.lt]: checkOut,
          },
        },
        order: [["date", "ASC"]],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const byDate = new Map(
        existing.map((model) => [toDateKey(new Date(model.date)), model])
      );

      // Validate the entire range before changing any row.
      const conflicts = nights.filter((night) => {
        const model = byDate.get(toDateKey(night));

        return (
          model !== undefined &&
          (
            model.status !== SlotStatus.AVAILABLE ||
            model.bookingId != null
          )
        );
      });

      if (conflicts.length > 0) {
        throw new Error(
          `Cannot block unavailable dates: ${conflicts
            .map(toDateKey)
            .join(", ")}`
        );
      }

      // Atomically update existing AVAILABLE rows.
      for (const night of nights) {
        const key = toDateKey(night);
        const model = byDate.get(key);

        if (!model) {
          continue;
        }

        const [affected] = await CalendarSlotModel.update(
          {
            status: SlotStatus.BLOCKED,
            bookingId: null,
            blockedBy: userId,
            updatedAt: new Date(),
          },
          {
            where: {
              id: model.id,
              status: SlotStatus.AVAILABLE,
              bookingId: null,
            },
            transaction,
          }
        );

        if (affected !== 1) {
          throw new Error(`Calendar block conflict on ${key}`);
        }
      }

      // Insert missing dates. The unique index on (listingId, date)
      // remains the final database-level protection against duplicate rows.
      const missing = nights.filter(
        (night) => !byDate.has(toDateKey(night))
      );

      if (missing.length > 0) {
        await CalendarSlotModel.bulkCreate(
          missing.map((date) => ({
            id: uuidv4(),
            listingId,
            date,
            status: SlotStatus.BLOCKED,
            bookingId: null,
            blockedBy: userId,
          })),
          { transaction }
        );
      }

      return nights.length;
    });
  }

  async findSlots(
    listingId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<CalendarSlot[]> {
    const models = await CalendarSlotModel.findAll({
      where: {
        listingId,
        date: {
          [Op.gte]: checkIn,
          [Op.lt]: checkOut,
        },
      },
      order: [["date", "ASC"]],
    });

    return models.map((model) => this.toDomain(model));
  }

  async findAllByListing(listingId: string): Promise<CalendarSlot[]> {
    const models = await CalendarSlotModel.findAll({
      where: { listingId },
      order: [["date", "ASC"]],
    });

    return models.map((model) => this.toDomain(model));
  }

  async findByBookingId(bookingId: string): Promise<CalendarSlot[]> {
    const models = await CalendarSlotModel.findAll({
      where: { bookingId },
      order: [["date", "ASC"]],
    });

    return models.map((model) => this.toDomain(model));
  }

  async findByListingAndDate(
    listingId: string,
    date: Date
  ): Promise<CalendarSlot | null> {
    const model = await CalendarSlotModel.findOne({
      where: {
        listingId,
        date,
      },
    });

    return model ? this.toDomain(model) : null;
  }

  async findConflicts(
    listingId: string,
    checkIn: Date,
    checkOut: Date
  ): Promise<CalendarSlot[]> {
    const models = await CalendarSlotModel.findAll({
      where: {
        listingId,
        date: {
          [Op.gte]: checkIn,
          [Op.lt]: checkOut,
        },
        status: {
          [Op.ne]: SlotStatus.AVAILABLE,
        },
      },
      order: [["date", "ASC"]],
    });

    return models.map((model) => this.toDomain(model));
  }

  /**
   * Generic persistence method.
   *
   * Do not use this method for reservation, release, or blocking state
   * transitions. Those operations must use their atomic repository methods.
   */
  async saveAll(slots: CalendarSlot[]): Promise<void> {
    await this.withTransaction(async (transaction) => {
      const data = slots.map((slot) => {
        const json = slot.toJSON();

        return {
          id: json.id,
          listingId: json.listingId,
          date: json.date,
          status: json.status,
          bookingId: json.bookingId ?? null,
          blockedBy: json.blockedBy ?? null,
          createdAt: json.createdAt,
          updatedAt: json.updatedAt,
        };
      });

      const existing =
        data.length > 0
          ? await CalendarSlotModel.findAll({
            where: {
              id: {
                [Op.in]: data.map((row) => row.id),
              },
            },
            attributes: ["id"],
            transaction,
          })
          : [];

      const existingIds = new Set(existing.map((model) => model.id));

      const toInsert = data.filter((row) => !existingIds.has(row.id));
      const toUpdate = data.filter((row) => existingIds.has(row.id));

      if (toInsert.length > 0) {
        await CalendarSlotModel.bulkCreate(toInsert, { transaction });
      }

      for (const row of toUpdate) {
        await CalendarSlotModel.update(
          {
            status: row.status,
            bookingId: row.bookingId,
            blockedBy: row.blockedBy,
            updatedAt: row.updatedAt,
          },
          {
            where: { id: row.id },
            transaction,
          }
        );
      }
    });
  }

  async tryReserve(
    slotId: string,
    bookingId: string
  ): Promise<boolean> {
    if (!slotId?.trim() || !bookingId?.trim()) {
      throw new Error("slotId and bookingId are required");
    }

    return this.withTransaction(async (transaction) => {
      const [affectedCount] = await CalendarSlotModel.update(
        {
          status: SlotStatus.RESERVED,
          bookingId,
          blockedBy: null,
          updatedAt: new Date(),
        },
        {
          where: {
            id: slotId,
            status: SlotStatus.AVAILABLE,
            bookingId: null,
          },
          transaction,
        }
      );

      return affectedCount === 1;
    });
  }

  async deleteByListing(listingId: string): Promise<void> {
    await CalendarSlotModel.destroy({
      where: { listingId },
    });
  }

  private toDomain(model: CalendarSlotModel): CalendarSlot {
    return CalendarSlot.rehydrate({
      id: model.id,
      listingId: model.listingId,
      date: new Date(model.date),
      status: model.status as SlotStatus,
      bookingId: model.bookingId ?? undefined,
      blockedBy: model.blockedBy ?? undefined,
      createdAt: model.createdAt,
      updatedAt: model.updatedAt,
    });
  }
}