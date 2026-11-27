//src/core/payment/infra/repository/payment.repository.ts


import { injectable } from "tsyringe";
import { IPaymentRepository } from "../../domain/repository/i-payment.repository";
import { Payment } from "../../domain/entity/payment.entity";
import PaymentModel from "../model/payment.model";
import { PaymentMapper } from "./payment.mapper";

import {
  getSequelizeTransaction,
} from "@/core/shared/infrastructure/transaction/sequelize-transaction-context";

@injectable()
export class PaymentRepository implements IPaymentRepository {
 async findByIdForUpdate(id: string): Promise<Payment | null> {
   const transaction = getSequelizeTransaction();

  if (!transaction) {
    throw new Error(
      "findByIdForUpdate must run inside a transaction"
    );
  }

  const model = await PaymentModel.findByPk(id, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  return model
    ? PaymentMapper.toDomain(model)
    : null;
}

  /**
   * 根据 PayPay merchantPaymentId 查询支付记录。
   */
  async findByMerchantPaymentId(
    merchantPaymentId: string
  ): Promise<Payment | null> {
    const transaction = getSequelizeTransaction();

    const model = await PaymentModel.findOne({
      where: { merchantPaymentId },
      ...(transaction ? { transaction } : {}),
    });

    return model ? PaymentMapper.toDomain(model) : null;
  }

  /**
   * 保存 PayPay 创建付款后返回的元数据。
   */
async updatePayPayMetadata(
  paymentId: string,
  metadata: {
    merchantPaymentId?: string;
    paypayCodeId?: string | null;
    redirectUrl?: string | null;
  }
): Promise<void> {
  const transaction = getSequelizeTransaction();

  const updateData: Record<string, unknown> = {};

  if (metadata.merchantPaymentId !== undefined) {
    updateData.merchantPaymentId = metadata.merchantPaymentId;
  }

  if (metadata.paypayCodeId !== undefined) {
    updateData.paypayCodeId = metadata.paypayCodeId;
  }

  if (metadata.redirectUrl !== undefined) {
    updateData.redirectUrl = metadata.redirectUrl;
  }

  if (Object.keys(updateData).length === 0) {
    throw new Error("No PayPay metadata provided");
  }

  const [affectedRows] = await PaymentModel.update(
    updateData,
    {
      where: { id: paymentId },
      transaction,
    }
  );

  if (affectedRows === 0) {
    throw new Error(
      `Payment not found while updating PayPay metadata: ${paymentId}`
    );
  }
}

  async findAllByBookingId(bookingId: string): Promise<Payment[]> {
    const transaction = getSequelizeTransaction();

    const models = await PaymentModel.findAll({
      where: { bookingId },
      order: [["createdAt", "DESC"]],
      ...(transaction ? { transaction } : {}),
    });

    return models.map(m => PaymentMapper.toDomain(m));
  }

  async findById(id: string): Promise<Payment | null> {
    const transaction = getSequelizeTransaction();

    const model = await PaymentModel.findByPk(id, {
      ...(transaction ? { transaction } : {}),
    });

    return model ? PaymentMapper.toDomain(model) : null;
  }

  async save(payment: Payment): Promise<void> {
    const transaction = getSequelizeTransaction();
    const data = PaymentMapper.toPersistence(payment);

    const existing = await PaymentModel.findByPk(data.id, {
      ...(transaction ? { transaction } : {}),
    });

    if (existing) {
      await existing.update(
        {
          ...data,
          updatedAt: new Date(),
        },
        {
          ...(transaction ? { transaction } : {}),
        }
      );
      return;
    }

    await PaymentModel.create(
      {
        ...data,
        updatedAt: new Date(),
      },
      {
        ...(transaction ? { transaction } : {}),
      }
    );
  }

  async findByBookingId(bookingId: string): Promise<Payment | null> {
    const transaction = getSequelizeTransaction();

    const model = await PaymentModel.findOne({
      where: { bookingId },
      order: [["createdAt", "DESC"]],
      ...(transaction ? { transaction } : {}),
    });

    return model ? PaymentMapper.toDomain(model) : null;
  }

  async findByCustomerId(customerId: string): Promise<Payment[]> {
    const transaction = getSequelizeTransaction();

    const models = await PaymentModel.findAll({
      where: { customerId },
      ...(transaction ? { transaction } : {}),
    });

    return models.map(m => PaymentMapper.toDomain(m));
  }

  async delete(id: string): Promise<void> {
    const transaction = getSequelizeTransaction();

    await PaymentModel.destroy({
      where: { id },
      ...(transaction ? { transaction } : {}),
    });
  }
}
