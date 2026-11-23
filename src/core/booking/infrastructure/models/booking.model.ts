// FILE: src/core/booking/infrastructure/models/booking.model.ts


import {
  Model,
  DataTypes,
  Sequelize,
  Optional,
} from "sequelize";

import { BookingStatus } from "../../domain/value-objects/booking-status";
import { BookingLifecycleStatus } from "../../domain/value-objects/booking-lifecycle.status";

export interface BookingAttributes {
  id: string;
  reservationNumber: string;
  listingId: string;
  customerId: string;
  tenantId: string;
  checkInDate: Date;
  checkOutDate: Date;
  price: number;
  status: BookingStatus;
  bookingLifecycleStatus: BookingLifecycleStatus;

  createdAt?: Date;
  updatedAt?: Date;
  canceledAt?: Date;
  confirmedAt?: Date;
  cancelReason?: string;
  completedAt?: Date;
}

type BookingCreationAttributes = Optional<
  BookingAttributes,
  "id" | "createdAt" | "updatedAt"
>;

export class BookingModel
  extends Model<BookingAttributes, BookingCreationAttributes>
  implements BookingAttributes
{
  public id!: string;
  public reservationNumber!: string;
  public listingId!: string;
  public customerId!: string;
  public tenantId!: string;

  public checkInDate!: Date;
  public checkOutDate!: Date;

  public price!: number;
  public status!: BookingStatus;
  public bookingLifecycleStatus!: BookingLifecycleStatus;

  public cancelReason?: string;
  public canceledAt?: Date;
  public confirmedAt?: Date;
  public completedAt?: Date;

  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
}

export const initBookingModel = (sequelize: Sequelize) => {
  BookingModel.init(
    {
      id: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },

      reservationNumber: {
        type: DataTypes.STRING,
        allowNull: false,
      },

      listingId: {
        type: DataTypes.STRING,
        allowNull: false,
      },

      customerId: {
        type: DataTypes.STRING,
        allowNull: false,
      },

      tenantId: {
        type: DataTypes.STRING,
        allowNull: false,
      },

      checkInDate: {
        type: DataTypes.DATE,
        allowNull: false,
      },

      checkOutDate: {
        type: DataTypes.DATE,
        allowNull: false,
      },

      price: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 1000,
      },

      // Use STRING in MySQL.
      // Domain BookingStatus remains responsible for valid business values.
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: BookingStatus.PENDING,
      },

      canceledAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },

      confirmedAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },

      cancelReason: {
        type: DataTypes.STRING,
        allowNull: true,
      },

      completedAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },

      // Keep lifecycle status separate from BookingStatus.
      bookingLifecycleStatus: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: BookingLifecycleStatus.UPCOMING,
      },
    },
    {
      sequelize,
      tableName: "bookings",
      timestamps: true,
      indexes: [
        {
          unique: true,
          name: "uq_bookings_reservation_number",
          fields: ["reservationNumber"],
        },
      ],
    }
  );

  return BookingModel;
};
