//migrations/20261125200000-add-paypay-payment-fields.ts


import { QueryInterface, DataTypes } from "sequelize";

/**
 * Adds PayPay payment metadata to the existing payments table.
 *
 * Existing MOCK payments remain compatible:
 * - New fields are nullable.
 * - Existing payment records are preserved.
 * - merchant_payment_id has a unique index.
 */

const INDEX_NAME = "uq_payments_merchant_payment_id";

export async function up(queryInterface: QueryInterface): Promise<void> {
  const columns = await queryInterface.describeTable("payments");

  if (!columns.merchant_payment_id) {
    await queryInterface.addColumn("payments", "merchant_payment_id", {
      type: DataTypes.STRING(100),
      allowNull: true,
    });

    console.log("[migration] added merchant_payment_id");
  }

  if (!columns.paypay_code_id) {
    await queryInterface.addColumn("payments", "paypay_code_id", {
      type: DataTypes.STRING(255),
      allowNull: true,
    });

    console.log("[migration] added paypay_code_id");
  }

  if (!columns.redirect_url) {
    await queryInterface.addColumn("payments", "redirect_url", {
      type: DataTypes.TEXT,
      allowNull: true,
    });

    console.log("[migration] added redirect_url");
  }
const indexes = (await queryInterface.showIndex(
  "payments"
)) as Array<{ name: string }>;

const merchantPaymentIndexExists = indexes.some(
  (index) => index.name === INDEX_NAME
);

  if (!merchantPaymentIndexExists) {
    await queryInterface.addIndex(
      "payments",
      ["merchant_payment_id"],
      {
        name: INDEX_NAME,
        unique: true,
      }
    );

    console.log("[migration] added unique merchant_payment_id index");
  }

  console.log("[migration] PayPay payment fields migration completed");
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  const columns = await queryInterface.describeTable("payments");

const indexes = (await queryInterface.showIndex(
  "payments"
)) as Array<{ name: string }>;

if (indexes.some((index) => index.name === INDEX_NAME)) {
  await queryInterface.removeIndex("payments", INDEX_NAME);
}

  if (columns.redirect_url) {
    await queryInterface.removeColumn("payments", "redirect_url");
  }

  if (columns.paypay_code_id) {
    await queryInterface.removeColumn("payments", "paypay_code_id");
  }

  if (columns.merchant_payment_id) {
    await queryInterface.removeColumn("payments", "merchant_payment_id");
  }

  console.log("[migration] PayPay payment fields rollback completed");
}
