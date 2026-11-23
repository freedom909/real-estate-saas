// FILE: src/core/booking/infrastructure/repos/sequelizeBookingRepository.ts

import { injectable } from "tsyringe";
import { IBookingRepository, BookingPaginatedResult, BookingQuery } from "../../domain/repositories/i-booking.repository";
import { Booking } from "../../domain/entities/booking.entity";
import { BookingModel } from "../models/booking.model";
import { DateRange } from "../../domain/value-objects/date-range.vo";
import { BookingLifecycleStatus } from "../../domain/value-objects/booking-lifecycle.status";
import { BookingStatus } from "../../domain/value-objects/booking-status";
import { Op } from "sequelize";
import { getSequelizeTransaction } from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

@injectable()
export class SequelizeBookingRepository implements IBookingRepository {
  async findByIdForUpdateById(id: string): Promise<Booking | null> {
    const transaction = getSequelizeTransaction();
        if (!transaction) {
      throw new Error(
        "findByIdForUpdateById requires an active Sequelize transaction"
      );
    }
    const model = await BookingModel.findOne({
      where: { id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!model) return null;
    return this.toDomain(model);
  }

  async findByIdForUpdate(id: string, tenantId: string): Promise<Booking | null> {
    const transaction = await getSequelizeTransaction();
    const model = await BookingModel.findOne({
      transaction,
      where: {
        id,
        tenantId,
      },
      lock: transaction.LOCK.UPDATE,
    });
    if (!model) return null;
    return this.toDomain(model);
  }
  async findByCustomerIdAndReservationNumber(customerId: string, reservationNumber: string): Promise<Booking | null> {
    const model = await BookingModel.findOne({
      where: { customerId, reservationNumber },
    });

    if (!model) return null;

    return this.toDomain(model);
  }

  async findByListingIdsAndTenantId(
    listingIds: string[],
    tenantId: string
  ): Promise<Booking[]> {
    if (!listingIds || listingIds.length === 0 || !tenantId) {
      return [];
    }

    const models = await BookingModel.findAll({
      where: {
        listingId: {
          [Op.in]: listingIds,
        },
        tenantId,
      },
      order: [["createdAt", "DESC"]],
    });

    return models.map((m) => this.toDomain(m));
  }

  async findLatestBookingByCustomerId(
    customerId: string
  ): Promise<Booking | null> {
    const model = await BookingModel.findOne({
      where: { customerId },
      order: [["createdAt", "DESC"]],
    });

    if (!model) return null;

    return this.toDomain(model);
  }


  async findById(id: string): Promise<Booking | null> {
    const model = await BookingModel.findByPk(id);

    if (!model) return null;

    return this.toDomain(model);
  }

  async save(booking: Booking): Promise<void> {
    const data = booking.toJSON();
    const transaction = getSequelizeTransaction();
    const options = transaction ? { transaction } : {};

    const values = {
      reservationNumber: data.reservationNumber,
      listingId: data.listingId,
      customerId: data.customerId,
      tenantId: data.tenantId,
      checkInDate: data.dateRange.checkInDate,
      checkOutDate: data.dateRange.checkOutDate,
      price: data.price,
      status: data.status,
      cancelReason: data.cancelReason,
      createdAt: data.createdAt,
      updatedAt: new Date(),
      confirmedAt: data.confirmedAt,
      canceledAt: data.canceledAt,
      completedAt: data.completedAt,
      bookingLifecycleStatus: data.lifecycleStatus,
    };

    // Only update an existing booking by its primary key.
    const existing = await BookingModel.findByPk(data.id, options);

    if (existing) {
      await existing.update(values, options);
      return;
    }

    // A reservationNumber collision must throw a unique constraint error.
    // It must never update another booking.
    await BookingModel.create(
      {
        id: data.id,
        ...values,
      },
      options
    );
  }
  async findByCustomerId(customerId: string): Promise<Booking[]> {
    const transaction = await getSequelizeTransaction();
    const models = await BookingModel.findAll({
      transaction,
      where: { customerId },
      order: [["createdAt", "DESC"]],
    });

    return models.map((m) => this.toDomain(m));
  }

  async findByListingIds(listingIds: string[]): Promise<Booking[]> {
    if (!listingIds || listingIds.length === 0) return [];
    const models = await BookingModel.findAll({
      where: { listingId: { [Op.in]: listingIds } },
      order: [["createdAt", "DESC"]],
    });
    return models.map((m) => this.toDomain(m));
  }

  async findByListingOwnerId(ownerId: string): Promise<Booking[]> {
    if (!ownerId) return [];
    // This requires a join with listings table — implemented in resolvers instead
    // Fallback: return all (filtered in resolver layer)
    const models = await BookingModel.findAll({
      order: [["createdAt", "DESC"]],
    });
    return models.map((m) => this.toDomain(m));
  }

  async findAll(query: BookingQuery): Promise<BookingPaginatedResult> {
    const result = await BookingModel.findAndCountAll({
      limit: query.limit,
      offset: (query.page - 1) * query.limit,
      order: [[query.sortBy ?? "createdAt", query.sortOrder ?? "DESC"]],
    });
    return {
      items: result.rows.map((m) => this.toDomain(m)),
      total: result.count,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(result.count / query.limit),
    };
  }

  async findByTenantId(tenantId: string): Promise<Booking[]> {
    const models = await BookingModel.findAll({
      where: { tenantId },
      order: [["createdAt", "DESC"]],
    });
    return models.map((m) => this.toDomain(m));
  }

  async delete(id: string): Promise<void> {
    await BookingModel.destroy({
      where: { id },
    });
  }

  // =========================
  // 🔥 Mapper（关键！）
  // =========================

  private toDomain(model: any): Booking {
    return Booking.rehydrate({
      id: model.id,
      reservationNumber: model.reservationNumber,
      listingId: model.listingId,
      customerId: model.customerId,
      dateRange: new DateRange(
        new Date(model.checkInDate),
        new Date(model.checkOutDate)
      ),
      tenantId: model.tenantId,
      price: Number(model.price),
      status: model.status as BookingStatus, // Explicitly cast to BookingStatus
      cancelReason: model.cancelReason,
      createdAt: model.createdAt,
      updatedAt: model.updatedAt,
      lifecycleStatus: model.bookingLifecycleStatus as BookingLifecycleStatus,
      confirmedAt: model.confirmedAt,
      canceledAt: model.canceledAt,
      completedAt: model.completedAt,
    });
  }
}
