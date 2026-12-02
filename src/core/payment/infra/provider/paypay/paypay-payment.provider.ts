import { inject, injectable } from "tsyringe";

import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";

import { CreatePayPayPaymentUseCase } from "@/core/payment/application/usecase/create-paypay-payment.usecase";

import type {
  IPaymentProvider,
  CreateProviderPaymentInput,
  CreateProviderPaymentResult,
} from "@/core/payment/application/provider/i-payment-provider";

@injectable()
export class PayPayPaymentProvider implements IPaymentProvider {
  constructor(
    @inject(TOKENS_PAYMENT.usecase.createPayPayPaymentUseCase)
    private readonly createPayPayPaymentUseCase: CreatePayPayPaymentUseCase
  ) {}

  async createPayment(
    input: CreateProviderPaymentInput
  ): Promise<CreateProviderPaymentResult> {
    return this.createPayPayPaymentUseCase.execute(input);
  }
}