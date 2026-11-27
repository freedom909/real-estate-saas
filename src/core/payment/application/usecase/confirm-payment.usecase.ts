//src/core/payment/application/usecase/confirm-payment.usecase.ts


import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";
import { inject, injectable } from "tsyringe";
import { IPaymentRepository } from "../../domain/repository/i-payment.repository";
import { TOKENS_EVENT_BUS } from "@/modules/tokens/event.bus.token";
import { IEventBus } from "@/shared/eventbus/IEventBus";
import { PaymentConfirmedEvent } from "../../domain/event/payment.confirm.event";
import {
  PaymentProvider,
} from "../../domain/entity/payment.entity";
import { PaymentStatus } from "../../domain/value-object/payment.status";

@injectable()
export class ConfirmPaymentUseCase {
  constructor(
    @inject(TOKENS_PAYMENT.repos.paymentRepository)
    private paymentRepository: IPaymentRepository,

    @inject(TOKENS_EVENT_BUS.eventBus)
    private eventBus: IEventBus,
  ) {}

  async execute(paymentId: string) {
    const payment = await this.paymentRepository.findById(paymentId);

    if (!payment) {
      throw new Error("Payment not found");
    }

    // Idempotency: an already successful payment needs no further transition.
    if (payment.status === PaymentStatus.SUCCEEDED) {
      return payment.toJSON();
    }

    // Real PayPay payments must be confirmed by server-side provider verification.
    // A customer-facing GraphQL mutation must never mark them as paid.
    if (payment.paymentProvider !== PaymentProvider.MOCK) {
      throw new Error(
        "PayPay payment must be verified by the payment provider before confirmation",
      );
    }
   // Confirmation is only valid after the payment has entered PROCESSING.
// Do not automatically process a PENDING payment here.
if (payment.status !== PaymentStatus.PROCESSING) {
  throw new Error("Invalid payment transition");
}

    payment.succeed();

    await this.paymentRepository.save(payment);

    await this.eventBus.publish(
      new PaymentConfirmedEvent(
        payment.id,
        payment.bookingId,
        payment.customerId,
        payment.tenantId,
        payment.amount,
        payment.completedAt!,
      ),
    );

    return payment.toJSON();
  }
}
