
export const TOKENS_PAYMENT = {
  provider: {
    payPayClient: Symbol.for("PayPayClient"),
  },

  repos: {
    paymentRepository: Symbol.for("PaymentRepository"),
  },

  usecase: {
    createPaymentUseCase:
      Symbol.for("CreatePaymentUseCase"),

    createPayPayPaymentUseCase:
      Symbol.for("CreatePayPayPaymentUseCase"),

    verifyPayPayPaymentUseCase:
      Symbol.for("VerifyPayPayPaymentUseCase"),

    processPaymentUseCase:
      Symbol.for("ProcessPaymentUseCase"),

    refundPaymentUseCase:
      Symbol.for("RefundPaymentUseCase"),

    cancelPaymentUseCase:
      Symbol.for("CancelPaymentUseCase"),

    confirmPaymentUseCase:
      Symbol.for("ConfirmPaymentUseCase"),

    getPaymentByBookingIdUseCase:
      Symbol.for("GetPaymentByBookingIdUseCase"),

    getPaymentsByCustomerUseCase:
      Symbol.for("GetPaymentsByCustomerUseCase"),

    failPaymentUseCase:
      Symbol.for("FailPaymentUseCase"),
  },

  event: {
    paymentMQEventBus: Symbol.for("PaymentMQEventBus"),
  },
};
