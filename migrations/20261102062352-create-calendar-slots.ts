import { QueryInterface, DataTypes } from "sequelize";

const TABLE = "calendar_slots";
const UNIQUE_INDEX = "uq_calendar_listing_date";

export async function up(queryInterface: QueryInterface): Promise<void> {
  // 1. Create the table only when it does not exist.
  const tableExists = await queryInterface.tableExists(TABLE);

  if (!tableExists) {
    await queryInterface.createTable(TABLE, {
      id: {
        type: DataTypes.STRING,
        primaryKey: true,
        allowNull: false,
      },
      listingId: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      date: {
        type: DataTypes.DATEONLY,
        allowNull: false,
      },
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "AVAILABLE",
      },
      bookingId: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      blockedBy: {
        type: DataTypes.STRING,
        allowNull: true,
      },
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

  // 2. Check the unique index independently.
  // This allows retrying when table creation succeeded
  // but index creation failed.
  const indexes =(await queryInterface.showIndex(TABLE)) as Array<{
    name: string;
    fields: string[];
  }>;

  const indexExists = indexes.some(   //プロパティ 'some' は型 'object' に存在しません。
    (index) => index.name === UNIQUE_INDEX // パラメーター 'index' の型は暗黙的に 'any' になります。
  );

  if (!indexExists) {
    await queryInterface.addIndex(
      TABLE,
      ["listingId", "date"],
      {
        unique: true,
        name: UNIQUE_INDEX,
      }
    );
  }
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.dropTable(TABLE);
}