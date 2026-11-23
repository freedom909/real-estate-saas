//migrations/20261122130000-enforce-booking-required-fields.ts


import { QueryInterface, DataTypes } from "sequelize";

const TABLE = "bookings";

export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log("[migration] enforcing required booking fields...");

  await queryInterface.changeColumn(TABLE, "reservationNumber", {
    type: DataTypes.STRING,
    allowNull: false,
  });

  await queryInterface.changeColumn(TABLE, "listingId", {
    type: DataTypes.STRING,
    allowNull: false,
  });

  await queryInterface.changeColumn(TABLE, "customerId", {
    type: DataTypes.STRING,
    allowNull: false,
  });

  await queryInterface.changeColumn(TABLE, "tenantId", {
    type: DataTypes.STRING,
    allowNull: false,
  });

  console.log("[migration] booking required fields updated.");
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  console.log("[migration] reverting booking required fields...");

  await queryInterface.changeColumn(TABLE, "tenantId", {
    type: DataTypes.STRING,
    allowNull: true,
  });

  await queryInterface.changeColumn(TABLE, "customerId", {
    type: DataTypes.STRING,
    allowNull: true,
  });

  await queryInterface.changeColumn(TABLE, "listingId", {
    type: DataTypes.STRING,
    allowNull: true,
  });

  await queryInterface.changeColumn(TABLE, "reservationNumber", {
    type: DataTypes.STRING,
    allowNull: true,
  });

  console.log("[migration] booking required fields reverted.");
}
