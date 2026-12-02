import { delay, inject, injectable } from "tsyringe";

import { CreatePaymentForBookingUseCase } from "@/core/payment/application/usecase/create-payment-for-booking.usecase";
import { RefundPaymentUseCase } from "@/core/payment/application/usecase/refund-payment.usecase";
import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";

@injectable()
export class ProcessPaymentCapability {
  constructor(
    @inject(TOKENS_PAYMENT.usecase.createPaymentForBookingUseCase)
    private readonly createPaymentUseCase: CreatePaymentForBookingUseCase
  ) {}

  async execute(input: { bookingId: string; customerId: string }) {
    return this.createPaymentUseCase.execute(input);
  }
}

@injectable()
export class CreateRefundCapability {
  constructor(
    @inject(delay(() => RefundPaymentUseCase))
    private refundPaymentUseCase: RefundPaymentUseCase
  ) {}

  async execute(paymentId: string) {
    return this.refundPaymentUseCase.execute(paymentId);
  }
}