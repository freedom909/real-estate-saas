// src/core/payment/infra/repository/payment.mapper.ts

import { Payment, PaymentProvider } from "../../domain/entity/payment.entity";

export class PaymentMapper {

  static toDomain(row: any): Payment {
    return Payment.rehydrate({
      id: row.id,
      bookingId: row.bookingId,
      customerId: row.customerId,
      tenantId: row.tenantId,

      dateRange: {
        checkInDate: row.checkInDate,
        checkOutDate: row.checkOutDate,
      },

      paymentProvider:
        row.paymentProvider ?? PaymentProvider.MOCK,

      transactionId: row.transactionId,

      amount: Number(row.amount),
      status: row.status,

      createdAt: row.createdAt,
      updatedAt: row.updatedAt,

      processedAt: row.processedAt,
      completedAt: row.completedAt,
      refundedAt: row.refundedAt,

      cancelReason: row.cancelReason,
      paymentIntentId: row.paymentIntentId,
      merchantPaymentId: row.merchantPaymentId,
      paypayCodeId: row.paypayCodeId,
      redirectUrl: row.redirectUrl,
    });
  }

  static toPersistence(payment: Payment) {
    const data = payment.toJSON();

    return {
      id: data.id,
      bookingId: data.bookingId,
      customerId: data.customerId,
      tenantId: data.tenantId,

      checkInDate: data.dateRange.checkInDate,
      checkOutDate: data.dateRange.checkOutDate,

      amount: data.amount,
      status: data.status,

      createdAt: data.createdAt,
      updatedAt: data.updatedAt,

      processedAt: data.processedAt,
      completedAt: data.completedAt,
      refundedAt: data.refundedAt,

      cancelReason: data.cancelReason,
      paymentIntentId: data.paymentIntentId,
merchantPaymentId: data.merchantPaymentId ?? null,
paypayCodeId: data.paypayCodeId ?? null,
redirectUrl: data.redirectUrl ?? null,
      paymentProvider: data.paymentProvider,
      transactionId: data.transactionId,
    };
  }
}
