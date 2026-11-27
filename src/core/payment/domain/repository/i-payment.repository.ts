// src/core/payment/domain/repository/i-payment.repository.ts


import { Payment } from "../entity/payment.entity";

export interface IPaymentRepository {
  findByBookingId(
    bookingId: string
  ): Promise<Payment | null>;

  findAllByBookingId(
    bookingId: string
  ): Promise<Payment[]>;

  findById(
    id: string
  ): Promise<Payment | null>;

  findByMerchantPaymentId(
    merchantPaymentId: string
  ): Promise<Payment | null>;

  findByIdForUpdate(
  id: string
): Promise<Payment | null>;

  findByCustomerId(
    customerId: string
  ): Promise<Payment[]>;

  updatePayPayMetadata(
    paymentId: string,
    metadata: {
      merchantPaymentId?: string;
      paypayCodeId?: string | null;
      redirectUrl?: string | null;
    }
  ): Promise<void>;

  save(
    payment: Payment
  ): Promise<void>;

  delete(
    id: string
  ): Promise<void>;
}
