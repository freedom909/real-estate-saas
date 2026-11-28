// migrations/20261128150000-align-payment-amount-jpy.ts

import { QueryInterface, DataTypes } from "sequelize";

/**
 * Align payment amount storage with the JPY domain rule.
 *
 * JPY payments must be positive integers.
 * Reject fractional legacy values rather than silently rounding them.
 */

export async function up(queryInterface: QueryInterface): Promise<void> {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS count
     FROM payments
     WHERE amount <> ROUND(amount, 0)`
  );

  const fractionalCount = Number(
    (rows as Array<{ count: string | number }>)[0]?.count ?? 0
  );

  if (fractionalCount > 0) {
    throw new Error(
      `Payment amount migration blocked: ${fractionalCount} fractional amount(s) exist. Review them before migration.`
    );
  }

  await queryInterface.changeColumn("payments", "amount", {
    type: DataTypes.DECIMAL(10, 0),
    allowNull: false,
    defaultValue: 0,
  });

  console.log("[migration] payments.amount aligned to DECIMAL(10,0)");
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.changeColumn("payments", "amount", {
    type: DataTypes.FLOAT,
    allowNull: false,
    defaultValue: 0,
  });

  console.log("[migration] payments.amount reverted to FLOAT");
}