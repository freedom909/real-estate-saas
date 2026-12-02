
export const TOKENS_PAYMENT = {
  provider: {
    payPayClient: Symbol.for("PayPayClient"),
    paymentProvider: Symbol.for("IPaymentProvider"),
    payPayPaymentProvider: Symbol.for("PayPayPaymentProvider"),
  },

  repos: {
    paymentRepository: Symbol.for("PaymentRepository"),
  },

  usecase: {
    createPaymentUseCase:
      Symbol.for("CreatePaymentUseCase"),

    createPaymentForBookingUseCase:
      Symbol.for("CreatePaymentForBookingUseCase"),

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
