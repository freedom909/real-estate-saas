import { PaymentRepository } from "@/core/payment/infra/repository/payment.repository";
import { TOKENS_PAYMENT } from "../tokens/payment.tokens";
import { container } from "tsyringe";
import { RefundPaymentUseCase } from "@/core/payment/application/usecase/refund-payment.usecase";
import { CancelPaymentUseCase } from "@/core/payment/application/usecase/cancel-payment.usecase";
import { ProcessPaymentUseCase } from "@/core/payment/application/usecase/process-payment.usecase";
import { CreatePaymentUseCase } from "@/core/payment/application/usecase/create-payment.usecase";
import { ConfirmPaymentUseCase } from "@/core/payment/application/usecase/confirm-payment.usecase";
import { GetPaymentByBookingIdUseCase } from "@/core/payment/application/usecase/getPaymentByBookingId.usecase";
import { GetPaymentsByCustomerUseCase } from "@/core/payment/application/usecase/getPaymentsByCustomer.usecase";
import { FailPaymentUseCase } from "@/core/payment/application/usecase/fail-payment.usecase";
import { PaymentMQEventBus } from "@/core/payment/domain/event/payment.eventbus";
import { TOKENS_BOOKING } from "../tokens/booking.tokens";
import { SequelizeBookingRepository } from "@/core/booking/infrastructure/repos/sequelizeBookingRepository";
import { TOKENS_SHARED } from "../tokens/shared.tokens";
import { SequelizeTransactionManager } from "@/core/shared/infrastructure/transaction/sequelize-transaction-manager";
import { PayPayClient } from "@/core/payment/infra/provider/paypay/paypay.client";
import { CreatePayPayPaymentUseCase } from "@/core/payment/application/usecase/create-paypay-payment.usecase";
import { VerifyPayPayPaymentUseCase } from "@/core/payment/application/usecase/verifyPayPayPayment.usecase";

export const PaymentRegister = () => {
   // Register SQL transaction manager for Payment flow
if (
  !container.isRegistered(
    TOKENS_SHARED.sequelizeTransactionManager
  )
) {
  container.registerSingleton(
    TOKENS_SHARED.sequelizeTransactionManager,
    SequelizeTransactionManager
  );
}

// PayPay API Client
if (
  !container.isRegistered(
    TOKENS_PAYMENT.provider.payPayClient
  )
) {
  container.registerSingleton(
    TOKENS_PAYMENT.provider.payPayClient,
    PayPayClient
  );
}
  // Register booking repository for CreatePaymentUseCase
  container.register(
    TOKENS_BOOKING.repository.bookingRepository,
    {
      useClass: SequelizeBookingRepository,
    }
  );

  container.register(
    TOKENS_PAYMENT.repos.paymentRepository,
    {
      useClass: PaymentRepository,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.createPaymentUseCase,
    {
      useClass: CreatePaymentUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.createPayPayPaymentUseCase,
    {
      useClass: CreatePayPayPaymentUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.verifyPayPayPaymentUseCase,
    {
      useClass: VerifyPayPayPaymentUseCase,
    }
   );

  container.register(
    TOKENS_PAYMENT.usecase.processPaymentUseCase,
    {
      useClass: ProcessPaymentUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.refundPaymentUseCase,
    {
      useClass: RefundPaymentUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.cancelPaymentUseCase,
    {
      useClass: CancelPaymentUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.confirmPaymentUseCase,
    {
      useClass: ConfirmPaymentUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.getPaymentByBookingIdUseCase,
    {
      useClass: GetPaymentByBookingIdUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.getPaymentsByCustomerUseCase,
    {
      useClass: GetPaymentsByCustomerUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.usecase.failPaymentUseCase,
    {
      useClass: FailPaymentUseCase,
    }
  );

  container.register(
    TOKENS_PAYMENT.event.paymentMQEventBus,
    {
      useClass: PaymentMQEventBus,
    }
  );
};
