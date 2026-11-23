//migrations/20261123160000-align-booking-schema.ts


import { QueryInterface, DataTypes } from "sequelize";

const TABLE = "bookings";


async function validateExistingBookings(
  queryInterface: QueryInterface
): Promise<void> {
  const [rows] = await queryInterface.sequelize.query(`
    SELECT
      COALESCE(
        SUM(
          CASE
            WHEN checkInDate IS NULL
              OR checkOutDate IS NULL
              OR checkOutDate <= checkInDate
            THEN 1
            ELSE 0
          END
        ),
        0
      ) AS invalidDateRows,

      COALESCE(
        SUM(
          CASE
            WHEN price IS NULL
            THEN 1
            ELSE 0
          END
        ),
        0
      ) AS nullPriceRows,

      COALESCE(
        SUM(
          CASE
            WHEN status IS NULL
              OR status NOT IN (
                'PENDING',
                'CONFIRMED',
                'CHECKED_IN',
                'CANCELLED',
                'COMPLETED'
              )
            THEN 1
            ELSE 0
          END
        ),
        0
      ) AS invalidStatusRows,

      COALESCE(
        SUM(
          CASE
            WHEN bookingLifecycleStatus IS NULL
              OR bookingLifecycleStatus NOT IN (
                'UPCOMING',
                'ACTIVE',
                'FINISHED'
              )
            THEN 1
            ELSE 0
          END
        ),
        0
      ) AS invalidLifecycleRows

    FROM bookings
  `);

  const result = (rows as Array<Record<string, unknown>>)[0];

  const invalidDateRows = Number(result.invalidDateRows);
  const nullPriceRows = Number(result.nullPriceRows);
  const invalidStatusRows = Number(result.invalidStatusRows);
  const invalidLifecycleRows = Number(result.invalidLifecycleRows);

  if (
    invalidDateRows > 0 ||
    nullPriceRows > 0 ||
    invalidStatusRows > 0 ||
    invalidLifecycleRows > 0
  ) {
    throw new Error(
      [
        "[migration] Cannot align bookings schema.",
        `Invalid date rows: ${invalidDateRows}`,
        `Null price rows: ${nullPriceRows}`,
        `Invalid status rows: ${invalidStatusRows}`,
        `Invalid lifecycle rows: ${invalidLifecycleRows}`,
        "Please inspect existing booking data before retrying.",
      ].join("\n")
    );
  }
}

export async function up(
  queryInterface: QueryInterface
): Promise<void> {
  console.log("[migration] aligning bookings schema...");

  const tableExists = await queryInterface.tableExists(TABLE);

  if (!tableExists) {
    throw new Error(
      "[migration] bookings table does not exist."
    );
  }

  // Never silently overwrite or backfill existing booking data.
  await validateExistingBookings(queryInterface);

  await queryInterface.changeColumn(TABLE, "checkInDate", {
    type: DataTypes.DATE,
    allowNull: false,
  });

  await queryInterface.changeColumn(TABLE, "checkOutDate", {
    type: DataTypes.DATE,
    allowNull: false,
  });

  await queryInterface.changeColumn(TABLE, "price", {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 1000,
  });

  await queryInterface.changeColumn(TABLE, "status", {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: "PENDING",
  });

  await queryInterface.changeColumn(
    TABLE,
    "bookingLifecycleStatus",
    {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "UPCOMING",
    }
  );

  console.log("[migration] bookings schema aligned.");
}

export async function down(
  queryInterface: QueryInterface
): Promise<void> {
  console.log("[migration] reverting bookings schema alignment...");

  await queryInterface.changeColumn(TABLE, "bookingLifecycleStatus", {
    type: DataTypes.STRING,
    allowNull: true,
    defaultValue: null,
  });

  await queryInterface.changeColumn(TABLE, "status", {
    type: DataTypes.STRING,
    allowNull: true,
    defaultValue: null,
  });

  await queryInterface.changeColumn(TABLE, "price", {
    type: DataTypes.FLOAT,
    allowNull: true,
    defaultValue: null,
  });

  await queryInterface.changeColumn(TABLE, "checkOutDate", {
    type: DataTypes.DATE,
    allowNull: true,
  });

  await queryInterface.changeColumn(TABLE, "checkInDate", {
    type: DataTypes.DATE,
    allowNull: true,
  });

  console.log("[migration] bookings schema reverted.");
}
