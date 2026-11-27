import { inject, injectable } from "tsyringe";
import { v4 as uuidv4 } from "uuid";

import { TOKENS_PAYMENT } from "@/modules/tokens/payment.tokens";
import { TOKENS_BOOKING } from "@/modules/tokens/booking.tokens";
import { TOKENS_SHARED } from "@/modules/tokens/shared.tokens";

import { IPaymentRepository } from "../../domain/repository/i-payment.repository";
import { Payment } from "../../domain/entity/payment.entity";
import { PaymentStatus } from "../../domain/value-object/payment.status";
import { IBookingRepository } from "@/core/booking/domain/repositories/i-booking.repository";
import { ITransactionManager } from "@/core/shared/domain/transaction/i-transaction-manager";

@injectable()
export class CreatePaymentUseCase {
  constructor(
    @inject(TOKENS_PAYMENT.repos.paymentRepository)
    private paymentRepository: IPaymentRepository,

    @inject(TOKENS_BOOKING.repository.bookingRepository)
    private bookingRepository: IBookingRepository,

    @inject(TOKENS_SHARED.sequelizeTransactionManager)
    private transactionManager: ITransactionManager,
  ) {}

  async execute(input: {
    bookingId: string;
    customerId: string;
    tenantId: string;
    amount: number;
  }): Promise<Payment> {
    return this.transactionManager.run(async () => {
      // 1. Lock and verify booking within the current transaction.
      const booking = await this.bookingRepository.findByIdForUpdate(
        input.bookingId,
        input.tenantId,
      );

      if (!booking) {
        throw new Error("Booking not found");
      }

      // 2. Verify that the booking belongs to the requesting customer.
      if (booking.customerId !== input.customerId) {
        throw new Error("Booking does not belong to this customer");
      }

      // 3. Retrieve all payment attempts within the same transaction.
      const history = await this.paymentRepository.findAllByBookingId(
        input.bookingId,
      );

      // 4. A successful or refunded payment must never be retried.
      const hasSuccessfulPayment = history.some(
        (payment) =>
          payment.status === PaymentStatus.SUCCEEDED ||
          payment.status === PaymentStatus.REFUNDED,
      );

      if (hasSuccessfulPayment) {
        throw new Error("Payment has already succeeded");
      }

      // 5. Do not create another payment while one is active.
      const hasActivePayment = history.some(
        (payment) =>
          payment.status === PaymentStatus.PENDING ||
          payment.status === PaymentStatus.PROCESSING,
      );

      if (hasActivePayment) {
        throw new Error("A payment attempt is already in progress");
      }

      // 6. Maximum three payment attempts per booking.
      if (history.length >= 3) {
        throw new Error(
          "Maximum payment attempts reached. Manual intervention required.",
        );
      }

      // 7. Use tenantId from the verified booking, not untrusted input.
      const payment = Payment.create({
        id: uuidv4(),
        bookingId: booking.id,
        customerId: booking.customerId,
        tenantId: booking.tenantId,
        dateRange: booking.dateRange,
        amount: input.amount,
      });

      // 8. Save within the same transaction.
      await this.paymentRepository.save(payment);

      return payment;
    });
  }
}