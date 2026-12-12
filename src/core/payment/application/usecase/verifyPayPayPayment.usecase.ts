//src/core/payment/application/usecase/verifyPayPayPayment.usecase.ts


import { randomUUID } from "node:crypto";
import { inject, injectable } from "tsyringe";

import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";
import { TOKENS_EVENT_BUS } from "@/modules/tokens/event.bus.token";

import { IPaymentRepository } from "../../domain/repository/i-payment.repository";
import { PaymentProvider } from "../../domain/entity/payment.entity";
import { PaymentStatus } from "../../domain/value-object/payment.status";
import { PaymentConfirmedEvent } from "../../domain/event/payment.confirm.event";

import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";
import { IEventBus } from "@/shared/eventbus/IEventBus";

import { PayPayClient } from "../../infra/provider/paypay/paypay.client";
import { OutboxWriter } from "@/core/shared/infrastructure/outbox/outbox.writer";

@injectable()
export class VerifyPayPayPaymentUseCase {
  constructor(
    @inject(TOKENS_PAYMENT.repos.paymentRepository)
    private paymentRepository: IPaymentRepository,

    @inject(TOKENS_PAYMENT.provider.payPayClient)
    private payPayClient: PayPayClient,

    @inject(TOKENS_SHARED.sequelizeTransactionManager)
    private transactionManager: ITransactionManager,

    @inject(TOKENS_EVENT_BUS.eventBus)
    private eventBus: IEventBus,

    @inject(TOKENS_SHARED.services.outboxWriter)
    private outboxWriter: OutboxWriter,
  ) {}

  async execute(input: {
    paymentId: string;
    customerId: string;
    tenantId: string;
  }) {
    // 1. Read and authorize before calling PayPay.
    const initialPayment =
      await this.paymentRepository.findById(input.paymentId);

    if (!initialPayment) {
      throw new Error("Payment not found");
    }

    if (
      initialPayment.customerId !== input.customerId ||
      initialPayment.tenantId !== input.tenantId
    ) {
      throw new Error("Payment access denied");
    }

    if (
      initialPayment.paymentProvider !== PaymentProvider.PAYPAY
    ) {
      throw new Error("Payment is not a PayPay payment");
    }

    if (initialPayment.status === PaymentStatus.SUCCEEDED) {
      return initialPayment.toJSON();
    }

    if (initialPayment.status !== PaymentStatus.PROCESSING) {
      throw new Error(
        `Payment cannot be verified in status ${initialPayment.status}`
      );
    }

    if (!initialPayment.merchantPaymentId) {
      throw new Error("PayPay merchantPaymentId is missing");
    }

    // 2. Call PayPay outside the SQL transaction.
    // Network errors must propagate; never mark payment as FAILED here.
    const details =
      await this.payPayClient.getPaymentDetails(
        initialPayment.merchantPaymentId
      );

    if (details.status !== "COMPLETED") {
      return initialPayment.toJSON();
    }

    if (
      !details.amount ||
      !Number.isSafeInteger(details.amount.amount) ||
      details.amount.amount <= 0 ||
      details.amount.amount !== initialPayment.amount ||
      details.amount.currency !== "JPY"
    ) {
      throw new Error(
        "PayPay payment amount or currency mismatch",
      );
    }

    // 3. Lock and re-check local state before confirmation.
    const result = await this.transactionManager.run(
      async () => {
        const payment =
          await this.paymentRepository.findByIdForUpdate(
            input.paymentId
          );

        if (!payment) {
          throw new Error("Payment not found");
        }

        if (
          payment.customerId !== input.customerId ||
          payment.tenantId !== input.tenantId
        ) {
          throw new Error("Payment access denied");
        }

        if (
          payment.paymentProvider !== PaymentProvider.PAYPAY ||
          payment.merchantPaymentId !==
            initialPayment.merchantPaymentId
        ) {
          throw new Error("PayPay payment identity mismatch");
        }

        // Idempotency: do not create another success event.
        if (payment.status === PaymentStatus.SUCCEEDED) {
          return {
            payment: payment.toJSON(),
            event: null,
          };
        }

        if (payment.status !== PaymentStatus.PROCESSING) {
          throw new Error(
            `Payment status changed to ${payment.status}`
          );
        }

        payment.succeed();

        await this.paymentRepository.save(payment);

        // Payment and Outbox MUST commit or rollback together.
        await this.outboxWriter.write({
          eventId: randomUUID(),
          aggregateType: "PAYMENT",
          aggregateId: payment.id,
          eventType: "PAYMENT_SUCCEEDED",
          tenantId: payment.tenantId,
          customerId: payment.customerId,
          payload: {
            paymentId: payment.id,
            bookingId: payment.bookingId,
            customerId: payment.customerId,
            tenantId: payment.tenantId,
            amount: payment.amount,
            currency: "JPY",
            paymentProvider: payment.paymentProvider,
            transactionId: payment.transactionId,
            status: payment.status,
            completedAt: payment.completedAt,
          },
        });

        return {
          payment: payment.toJSON(),
          event: new PaymentConfirmedEvent(
            payment.id,
            payment.bookingId,
            payment.customerId,
            payment.tenantId,
            payment.amount,
            payment.completedAt!,
          ),
        };
      }
    );

    // 4. Publish only when this request performed the transition.
    // This remains after the database transaction commits.
    if (result.event) {
      await this.eventBus.publish(result.event);
    }

    return result.payment;
  }
}
