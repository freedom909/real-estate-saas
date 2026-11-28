
import { inject, injectable } from "tsyringe";
import { randomUUID } from "crypto";

import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";
import { TOKENS_BOOKING } from "@/modules/tokens/booking.tokens";
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";

import {
  Payment,
  PaymentProvider,
} from "../../domain/entity/payment.entity";

import { PaymentStatus } from "../../domain/value-object/payment.status";

import { IPaymentRepository } from "../../domain/repository/i-payment.repository";
import { IBookingRepository } from "@/core/booking/domain/repositories/i-booking.repository";
import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

import {
  PayPayClient,
  PayPayApiError,
} from "../../infra/provider/paypay/paypay.client";

import { VerifyPayPayPaymentUseCase } from "./verifyPayPayPayment.usecase";

interface PaymentAttempt {
  payment: Payment;
  isNew: boolean;
}

interface CreatePaymentResult {
  paymentId: string;
  merchantPaymentId: string;
  redirectUrl: string | null;
  status: PaymentStatus;
}

@injectable()
export class CreatePayPayPaymentUseCase {
  constructor(
    @inject(TOKENS_PAYMENT.repos.paymentRepository)
    private paymentRepository: IPaymentRepository,

    @inject(TOKENS_BOOKING.repository.bookingRepository)
    private bookingRepository: IBookingRepository,

    @inject(TOKENS_SHARED.sequelizeTransactionManager)
    private transactionManager: ITransactionManager,

    @inject(TOKENS_PAYMENT.provider.payPayClient)
    private payPayClient: PayPayClient,

    @inject(TOKENS_PAYMENT.usecase.verifyPayPayPaymentUseCase)
    private verifyPayPayPaymentUseCase: VerifyPayPayPaymentUseCase,
  ) { }

  async execute(input: {
    bookingId: string;
    customerId: string;
  }): Promise<CreatePaymentResult> {
    // Phase 1: Lock the booking and find or create an attempt.
    const attempt = await this.transactionManager.run(
      async (): Promise<PaymentAttempt> => {
        const booking =
          await this.bookingRepository.findByIdForUpdateById(
            input.bookingId,
          );
        if (!booking) {
          throw new Error("Booking not found");
        }

        if (booking.customerId !== input.customerId) {
          throw new Error(
            "Booking does not belong to this customer",
          );
        }

        const amount = booking.price;

        if (!Number.isSafeInteger(amount) || amount <= 0) {
          throw new Error(
            "Booking price must be a positive integer in JPY",
          );
        }

        const history =
          await this.paymentRepository.findAllByBookingId(
            booking.id,
          );

        const successfulPayment = history.find(
          (item) =>
            item.status === PaymentStatus.SUCCEEDED ||
            item.status === PaymentStatus.REFUNDED,
        );

        if (successfulPayment) {
          throw new Error("Payment has already succeeded");
        }

        const activePayment = history.find(
          (item) =>
            item.status === PaymentStatus.PENDING ||
            item.status === PaymentStatus.PROCESSING,
        );

        if (activePayment) {
          if (
            activePayment.paymentProvider !==
            PaymentProvider.PAYPAY ||
            activePayment.status !== PaymentStatus.PROCESSING
          ) {
            throw new Error(
              "Another payment attempt is already in progress",
            );
          }

          if (!activePayment.merchantPaymentId) {
            throw new Error(
              "Existing PayPay payment has no merchantPaymentId. Manual recovery required.",
            );
          }

          if (activePayment.amount !== amount) {
            throw new Error(
              "Existing PayPay payment amount differs from the current booking price",
            );
          }

          return {
            payment: activePayment,
            isNew: false,
          };
        }

        const failedAttempts = history.filter(
          (payment) => payment.status === PaymentStatus.FAILED,
        ).length;

        if (failedAttempts >= 3) {
          throw new Error(
            "Maximum payment attempts reached. Manual intervention required.",
          );
        }

        const payment = this.createPayment(
          booking,
          amount,
        );

        await this.paymentRepository.save(payment);

        return {
          payment,
          isNew: true,
        };
      },
    );

    // A newly created attempt has no QR code yet.
    if (attempt.isNew) {
      return this.createAndPersistCode(attempt.payment);
    }

    // Existing attempts must be checked with PayPay.
    return this.resolveExistingPayment(
      attempt.payment,
      input,
    );
  }

  private createPayment(
    booking: Awaited<
      ReturnType<IBookingRepository["findByIdForUpdateById"]>
    > & {},
    amount: number,
  ): Payment {
    if (!booking) {
      throw new Error("Booking not found");
    }

    const paymentId = randomUUID();
    const merchantPaymentId = paymentId.replace(/-/g, "");

    const payment = Payment.create({
      id: paymentId,
      bookingId: booking.id,
      customerId: booking.customerId,
      tenantId: booking.tenantId,
      dateRange: booking.dateRange,
      amount,
      paymentProvider: PaymentProvider.PAYPAY,
      transactionId: merchantPaymentId,
      merchantPaymentId,
    });

    payment.process();

    return payment;
  }

  private async resolveExistingPayment(
    payment: Payment,
    input: {
      bookingId: string;
      customerId: string;

    }): Promise<CreatePaymentResult> {
    const merchantPaymentId = payment.merchantPaymentId;

    if (!merchantPaymentId) {
      throw new Error("PayPay merchantPaymentId is missing");
    }

    let details;

    try {
      details = await this.payPayClient.getPaymentDetails(
        merchantPaymentId,
      );
    } catch (error) {
      if (
        error instanceof PayPayApiError &&
        error.code === "DYNAMIC_QR_PAYMENT_NOT_FOUND"
      ) {
        // A missing QR record does not prove that the payment expired.
        // The original createCode request may still be in progress.
        if (!payment.paypayCodeId || !payment.redirectUrl) {
          throw new Error(
            "PayPay code creation may still be in progress. " +
            "Payment recovery is blocked until the original creation result is confirmed.",
          );
        }
        const recovered = await this.recoverExpiredPayment(
          payment,
          input,
        );

        if (recovered.payment.status === PaymentStatus.SUCCEEDED) {
          return {
            paymentId: recovered.payment.id,
            merchantPaymentId:
              recovered.payment.merchantPaymentId!,
            redirectUrl: null,
            status: PaymentStatus.SUCCEEDED,
          };
        }

        if (recovered.isNew) {
          return this.createAndPersistCode(recovered.payment);
        }

        // Another request may have created a replacement attempt.
        // Resolve that attempt instead of creating another one.
        return this.resolveExistingPayment(
          recovered.payment,
          input,
        );
      }

      // Network, authentication and other API errors must propagate.
      // Never mark the payment FAILED for an unknown error.
      throw error;
    }

    if (details.status === "COMPLETED") {
      if (
        !details.amount ||
        !Number.isSafeInteger(details.amount.amount) ||
        details.amount.amount <= 0 ||
        details.amount.amount !== payment.amount ||
        details.amount.currency !== "JPY"
      ) {
        throw new Error(
          "PayPay payment amount or currency is missing or mismatched",
        );
      }

      // VerifyPayPayPaymentUseCase performs the local transition
      // under a database row lock and publishes the confirmation event.
      const verified =
        await this.verifyPayPayPaymentUseCase.execute({
          paymentId: payment.id,
          customerId: input.customerId,
          tenantId: payment.tenantId,
        });

      return {
        paymentId: payment.id,
        merchantPaymentId,
        redirectUrl: null,
        status: verified.status as PaymentStatus,
      };
    }

    if (details.status === "CREATED") {
      // Reuse the original PayPay QR code.
      if (payment.redirectUrl) {
        return {
          paymentId: payment.id,
          merchantPaymentId,
          redirectUrl: payment.redirectUrl,
          status: payment.status,
        };
      }

      // Do not recreate a PayPay code with the same merchantPaymentId.
      // The previous code may exist or may have been used.
      // Manual recovery is required to avoid duplicate payment requests.
      throw new Error(
        "PayPay payment is CREATED but redirectUrl is missing. " +
        "Manual recovery required; refusing to recreate the payment code.",
      );
    }

    throw new Error(
      `Unsupported PayPay payment status: ${details.status}`,
    );
  }


  private async recoverExpiredPayment(
    expiredPayment: Payment,
    input: {
      bookingId: string;
      customerId: string;

    },
  ): Promise<PaymentAttempt> {
    const result = await this.transactionManager.run(
      async (): Promise<
        PaymentAttempt & { attemptLimitReached?: boolean }
      > => {
        // Serialize all attempts for this booking.
        const booking =
          await this.bookingRepository.findByIdForUpdateById(
            input.bookingId,

          );

        if (!booking) {
          throw new Error("Booking not found");
        }

        if (booking.customerId !== input.customerId) {
          throw new Error(
            "Booking does not belong to this customer",
          );
        }

        const currentPayment =
          await this.paymentRepository.findByIdForUpdate(
            expiredPayment.id,
          );

        if (!currentPayment) {
          throw new Error("Expired payment record not found");
        }

        if (
          currentPayment.paymentProvider !== PaymentProvider.PAYPAY ||
          currentPayment.merchantPaymentId !==
          expiredPayment.merchantPaymentId
        ) {
          throw new Error("PayPay payment identity mismatch");
        }

        if (
          currentPayment.status === PaymentStatus.SUCCEEDED ||
          currentPayment.status === PaymentStatus.REFUNDED
        ) {
          return {
            payment: currentPayment,
            isNew: false,
          };
        }

        // Read history after acquiring the booking lock.
        const history =
          await this.paymentRepository.findAllByBookingId(
            booking.id,
          );

        // A concurrent request may already have created a replacement.
        const anotherActivePayment = history.find(
          (item) =>
            item.id !== currentPayment.id &&
            (
              item.status === PaymentStatus.PENDING ||
              item.status === PaymentStatus.PROCESSING
            ),
        );

        if (anotherActivePayment) {
          if (
            anotherActivePayment.paymentProvider !==
            PaymentProvider.PAYPAY ||
            anotherActivePayment.status !== PaymentStatus.PROCESSING ||
            !anotherActivePayment.merchantPaymentId
          ) {
            throw new Error(
              "Another payment attempt is already in progress",
            );
          }

          return {
            payment: anotherActivePayment,
            isNew: false,
          };
        }

        if (currentPayment.status !== PaymentStatus.PROCESSING) {
          throw new Error(
            `Expired payment cannot be recovered from status ${currentPayment.status}`,
          );
        }

        // PayPay returned the exact NOT_FOUND error.
        // Persist FAILED before checking the attempt limit.
        currentPayment.fail();

        await this.paymentRepository.save(currentPayment);
        const failedAttempts =
          history.filter(
            (payment) =>
              payment.id !== currentPayment.id &&
              payment.status === PaymentStatus.FAILED,
          ).length + 1;

        if (failedAttempts >= 3) {
          // Return normally so the transaction commits.
          // The exception is thrown outside the transaction below.
          return {
            payment: currentPayment,
            isNew: false,
            attemptLimitReached: true,
          };
        }

        const amount = booking.price;

        if (!Number.isSafeInteger(amount) || amount <= 0) {
          throw new Error(
            "Booking price must be a positive integer in JPY",
          );
        }

        const newPayment = this.createPayment(
          booking,
          amount,
        );

        await this.paymentRepository.save(newPayment);

        return {
          payment: newPayment,
          isNew: true,
        };
      },
    );

    // This runs only after the transaction has committed.
    if (result.attemptLimitReached) {
      throw new Error(
        "Maximum payment attempts reached. Manual intervention required.",
      );
    }

    return {
      payment: result.payment,
      isNew: result.isNew,
    };
  }


  private async createAndPersistCode(
    payment: Payment,
  ): Promise<CreatePaymentResult> {
    const merchantPaymentId = payment.merchantPaymentId;

    if (!merchantPaymentId) {
      throw new Error("PayPay merchantPaymentId is missing");
    }

    // Attach the local payment ID to PayPay's return URL.
    // The frontend must still verify the payment with the backend.
    const configuredRedirectUrl =
      process.env.PAYPAY_REDIRECT_URL;

    if (!configuredRedirectUrl) {
      throw new Error("PAYPAY_REDIRECT_URL is not configured");
    }

    let callbackUrl: URL;

    try {
      callbackUrl = new URL(configuredRedirectUrl);
    } catch {
      throw new Error("PAYPAY_REDIRECT_URL must be a valid absolute URL");
    }

    if (
      callbackUrl.protocol !== "http:" &&
      callbackUrl.protocol !== "https:"
    ) {
      throw new Error("PAYPAY_REDIRECT_URL must use HTTP or HTTPS");
    }

    callbackUrl.searchParams.set("paymentId", payment.id);

    // Always retry with the same merchantPaymentId.
    const result = await this.payPayClient.createCode({
      merchantPaymentId,
      amount: payment.amount,
      redirectUrl: callbackUrl.toString(),
    });

    await this.paymentRepository.updatePayPayMetadata(
      payment.id,
      {
        paypayCodeId: result.codeId,
        redirectUrl: result.url,
      },
    );

    return {
      paymentId: payment.id,
      merchantPaymentId,
      redirectUrl: result.url,
      status: payment.status,
    };
  }
}