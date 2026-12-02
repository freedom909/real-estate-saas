import { inject, injectable } from "tsyringe";

import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";

import type {
  IPaymentProvider,
  CreateProviderPaymentInput,
  CreateProviderPaymentResult,
} from "@/core/payment/application/provider/i-payment-provider";

@injectable()
export class CreatePaymentForBookingUseCase {
  constructor(
    @inject(TOKENS_PAYMENT.provider.paymentProvider)
    private readonly paymentProvider: IPaymentProvider
  ) {}

  async execute(
    input: CreateProviderPaymentInput
  ): Promise<CreateProviderPaymentResult> {
    return this.paymentProvider.createPayment(input);
  }
}