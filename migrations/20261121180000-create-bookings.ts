import { QueryInterface, DataTypes } from "sequelize";

const TABLE = "bookings";
const RESERVATION_INDEX = "uq_bookings_reservation_number";

export async function up(queryInterface: QueryInterface): Promise<void> {
  const tableExists = await queryInterface.tableExists(TABLE);

  if (!tableExists) {
    await queryInterface.createTable(TABLE, {
      id: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      reservationNumber: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      listingId: DataTypes.STRING,
      customerId: DataTypes.STRING,
      tenantId: DataTypes.STRING,
      checkInDate: DataTypes.DATE,
      checkOutDate: DataTypes.DATE,
      price: DataTypes.FLOAT,
      status: DataTypes.STRING,
      cancelReason: DataTypes.STRING,
      canceledAt: DataTypes.DATE,
      confirmedAt: DataTypes.DATE,
      completedAt: DataTypes.DATE,
      bookingLifecycleStatus: DataTypes.STRING,
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
      },
    });
  }

  // Check the index independently. This also allows a retry if table
  // creation succeeded but index creation failed.
  const indexes = await queryInterface.showIndex(TABLE);
  const indexExists = indexes.some(
    (index) => index.name === RESERVATION_INDEX
  );

  if (!indexExists) {
    await queryInterface.addIndex(
      TABLE,
      ["reservationNumber"],
      {
        unique: true,
        name: RESERVATION_INDEX,
      }
    );
  }
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.dropTable(TABLE);
}