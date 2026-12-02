import { PaymentStatus } from "@/core/payment/domain/value-object/payment.status";

export interface CreateProviderPaymentInput {
  bookingId: string;
  customerId: string;
}

export interface CreateProviderPaymentResult {
  paymentId: string;
  merchantPaymentId: string;
  redirectUrl: string | null;
  status: PaymentStatus;
}

export interface IPaymentProvider {
  createPayment(
    input: CreateProviderPaymentInput
  ): Promise<CreateProviderPaymentResult>;
}