// __tests__/unit/payment/create-paypay-payment.usecase.test.ts

import "reflect-metadata"
import { CreatePayPayPaymentUseCase } from "@/core/payment/application/usecase/create-paypay-payment.usecase";
import { PayPayApiError } from "@/core/payment/infra/provider/paypay/paypay.client";
import { Payment, PaymentProvider } from "@/core/payment/domain/entity/payment.entity";
import { PaymentStatus } from "@/core/payment/domain/value-object/payment.status";

describe("CreatePayPayPaymentUseCase", () => {
  const bookingId = "booking-test-001";
  const customerId = "customer-test-001";
  const tenantId = "tenant-test-001";
  const amount = 15000;

  const merchantPaymentId = "paypay-merchant-001";

  const booking = {
    id: bookingId,
    customerId,
    tenantId,
    price: amount,
    dateRange: {
      checkInDate: new Date("2026-12-01T00:00:00.000Z"),
      checkOutDate: new Date("2026-12-03T00:00:00.000Z"),
    },
  };

  let paymentRepository: any;
  let bookingRepository: any;
  let transactionManager: any;
  let payPayClient: any;
  let verifyPayPayPaymentUseCase: any;
  let useCase: CreatePayPayPaymentUseCase;

  const createPayment = (
    overrides: Record<string, unknown> = {},
  ): Payment =>
    Payment.rehydrate({
      id: "payment-test-001",
      bookingId,
      customerId,
      tenantId,
      dateRange: booking.dateRange,
      paymentProvider: PaymentProvider.PAYPAY,
      transactionId: merchantPaymentId,
      merchantPaymentId,
      amount,
      status: PaymentStatus.PROCESSING,
      createdAt: new Date("2026-11-26T00:00:00.000Z"),
      ...overrides,
    });

  const createFailedPayment = (id: string): Payment =>
    Payment.rehydrate({
      id,
      bookingId,
      customerId,
      tenantId,
      dateRange: booking.dateRange,
      paymentProvider: PaymentProvider.PAYPAY,
      transactionId: `merchant-${id}`,
      merchantPaymentId: `merchant-${id}`,
      amount,
      status: PaymentStatus.FAILED,
      createdAt: new Date("2026-11-26T00:00:00.000Z"),
    });

 const createCancelledPayment = (id: string): Payment =>
    Payment.rehydrate({
      id,
      bookingId,
      customerId,
      tenantId,
      dateRange: booking.dateRange,
      paymentProvider: PaymentProvider.PAYPAY,
      transactionId: `merchant-${id}`,
      merchantPaymentId: `merchant-${id}`,
      amount,
      status: PaymentStatus.CANCELLED,
      createdAt: new Date("2026-11-26T00:00:00.000Z"),
    });

  const input = {
    bookingId,
    customerId,
  };

  beforeEach(() => {
    process.env.PAYPAY_REDIRECT_URL = "http://localhost:3000/payments/confirm";
    paymentRepository = {
      findAllByBookingId: jest.fn().mockResolvedValue([]),
      findByIdForUpdate: jest.fn(),
      save: jest.fn().mockResolvedValue(undefined),
      updatePayPayMetadata: jest.fn().mockResolvedValue(undefined),

    };

    bookingRepository = {
      findByIdForUpdateById: jest.fn().mockResolvedValue(booking),
    };

    transactionManager = {
      run: jest.fn(
        async (callback: () => Promise<unknown>) => callback(),
      ),
    };

    payPayClient = {
      createCode: jest.fn().mockResolvedValue({
        codeId: "paypay-code-001",
        url: "https://paypay.example/qr/001",
        merchantPaymentId: "unused",
      }),
      getPaymentDetails: jest.fn(),
    };

    verifyPayPayPaymentUseCase = {
      execute: jest.fn().mockResolvedValue({
        status: PaymentStatus.SUCCEEDED,
      }),
    };

    useCase = new CreatePayPayPaymentUseCase(
      paymentRepository,
      bookingRepository,
      transactionManager,
      payPayClient,
      verifyPayPayPaymentUseCase,
    );
  });

  it("should ignore CANCELLED payments when checking the failed attempt limit", async () => {
    paymentRepository.findAllByBookingId.mockResolvedValue([
      createFailedPayment("payment-failed-001"),
      createFailedPayment("payment-failed-002"),
      createCancelledPayment("payment-cancelled-001"),
      createCancelledPayment("payment-cancelled-002"),
    ]);

    const result = await useCase.execute(input);

    expect(result.status).toBe(PaymentStatus.PROCESSING);

    // Two FAILED attempts must not block a new payment.
    expect(paymentRepository.save).toHaveBeenCalledTimes(1);
    expect(payPayClient.createCode).toHaveBeenCalledTimes(1);
    expect(paymentRepository.updatePayPayMetadata).toHaveBeenCalledTimes(1);
  });

  it("should create a new PayPay payment and persist its QR metadata", async () => {
    const result = await useCase.execute(input);

    expect(result.status).toBe(PaymentStatus.PROCESSING);
    expect(result.redirectUrl).toBe(
      "https://paypay.example/qr/001",
    );

    expect(paymentRepository.save).toHaveBeenCalledTimes(1);

    const savedPayment = paymentRepository.save.mock.calls[0][0];

    expect(savedPayment.paymentProvider).toBe(PaymentProvider.PAYPAY);
    expect(savedPayment.status).toBe(PaymentStatus.PROCESSING);
    expect(savedPayment.amount).toBe(amount);
    expect(savedPayment.merchantPaymentId).toBe(
      result.merchantPaymentId,
    );

    expect(result.merchantPaymentId).toMatch(/^[a-f0-9]{32}$/);

    expect(payPayClient.createCode).toHaveBeenCalledWith({
      merchantPaymentId: result.merchantPaymentId,
      amount,
      redirectUrl: expect.stringContaining(process.env.PAYPAY_REDIRECT_URL),
    });

    expect(paymentRepository.updatePayPayMetadata).toHaveBeenCalledWith(
      savedPayment.id,
      {
        paypayCodeId: "paypay-code-001",
        redirectUrl: "https://paypay.example/qr/001",
      },
    );
  });

    it("should preserve PROCESSING payment when PayPay code creation times out", async () => {
    const timeoutError = new PayPayApiError(
      "PAYPAY_REQUEST_TIMEOUT",
      "PayPay API request timed out. Axios code: ECONNABORTED",
    );

    payPayClient.createCode.mockRejectedValue(timeoutError);

    await expect(
      useCase.execute(input),
    ).rejects.toBeInstanceOf(PayPayApiError);

    // The local payment must have been persisted before the API call.
    expect(paymentRepository.save).toHaveBeenCalledTimes(1);

    const savedPayment =
      paymentRepository.save.mock.calls[0][0];

    // A timeout must never mark the payment as FAILED.
    expect(savedPayment.status).toBe(
      PaymentStatus.PROCESSING,
    );

    // The original merchantPaymentId must be preserved.
    expect(savedPayment.merchantPaymentId).toBeTruthy();

    expect(payPayClient.createCode).toHaveBeenCalledTimes(1);

    expect(payPayClient.createCode).toHaveBeenCalledWith(
      expect.objectContaining({
        merchantPaymentId: savedPayment.merchantPaymentId,
        amount,
      }),
    );

    // PayPay did not confirm QR creation, so metadata must not be saved.
    expect(
      paymentRepository.updatePayPayMetadata,
    ).not.toHaveBeenCalled();
  });

  it("should reject when the booking does not exist", async () => {
    bookingRepository.findByIdForUpdateById.mockResolvedValue(null);

    await expect(useCase.execute(input)).rejects.toThrow(
      "Booking not found",
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(payPayClient.createCode).not.toHaveBeenCalled();
  });

  it("should reject when the booking belongs to another customer", async () => {
    bookingRepository.findByIdForUpdateById.mockResolvedValue({
      ...booking,
      customerId: "another-customer",
    });

    await expect(useCase.execute(input)).rejects.toThrow(
      "Booking does not belong to this customer",
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(payPayClient.createCode).not.toHaveBeenCalled();
  });

  it("should reject an invalid booking price", async () => {
    bookingRepository.findByIdForUpdateById.mockResolvedValue({
      ...booking,
      price: 15000.5,
    });

    await expect(useCase.execute(input)).rejects.toThrow(
      "Booking price must be a positive integer in JPY",
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(payPayClient.createCode).not.toHaveBeenCalled();
  });

  it("should reject when payment has already succeeded", async () => {
    const successfulPayment = createPayment({
      status: PaymentStatus.SUCCEEDED,
    });

    paymentRepository.findAllByBookingId.mockResolvedValue([
      successfulPayment,
    ]);

    await expect(useCase.execute(input)).rejects.toThrow(
      "Payment has already succeeded",
    );

    expect(payPayClient.createCode).not.toHaveBeenCalled();
  });

  it("should reuse an existing CREATED PayPay payment and its QR URL", async () => {
    const existingPayment = createPayment({
      redirectUrl: "https://paypay.example/qr/existing",
    });

    paymentRepository.findAllByBookingId.mockResolvedValue([
      existingPayment,
    ]);

    payPayClient.getPaymentDetails.mockResolvedValue({
      merchantPaymentId,
      status: "CREATED",
      amount: {
        amount,
        currency: "JPY",
      },
    });

    const result = await useCase.execute(input);

    expect(result.paymentId).toBe(existingPayment.id);
    expect(result.merchantPaymentId).toBe(merchantPaymentId);
    expect(result.redirectUrl).toBe(
      "https://paypay.example/qr/existing",
    );

    expect(payPayClient.getPaymentDetails).toHaveBeenCalledWith(
      merchantPaymentId,
    );

    expect(payPayClient.createCode).not.toHaveBeenCalled();
    expect(paymentRepository.save).not.toHaveBeenCalled();
  });

  it("should require manual recovery when CREATED PayPay payment has no redirect URL", async () => {
    const existingPayment = createPayment();

    paymentRepository.findAllByBookingId.mockResolvedValue([
      existingPayment,
    ]);

    payPayClient.getPaymentDetails.mockResolvedValue({
      status: "CREATED",
    });

    await expect(
      useCase.execute(input),
    ).rejects.toThrow(
      "PayPay payment is CREATED but redirectUrl is missing. Manual recovery required; refusing to recreate the payment code.",
    );

    expect(payPayClient.getPaymentDetails).toHaveBeenCalledWith(
      merchantPaymentId,
    );

    // Critical: never create another PayPay code using this payment attempt.
    expect(payPayClient.createCode).not.toHaveBeenCalled();

    // Existing payment must remain unchanged.
    expect(existingPayment.status).toBe(
      PaymentStatus.PROCESSING,
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
  });

  it("should propagate unknown PayPay errors without marking payment FAILED", async () => {
    const existingPayment = createPayment();

    paymentRepository.findAllByBookingId.mockResolvedValue([
      existingPayment,
    ]);

    payPayClient.getPaymentDetails.mockRejectedValue(
      new PayPayApiError(
        "HTTP_404",
        "Resource not found",
        404,
      ),
    );

    await expect(useCase.execute(input)).rejects.toThrow(
      "PayPay API error: HTTP_404",
    );

    expect(existingPayment.status).toBe(
      PaymentStatus.PROCESSING,
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(payPayClient.createCode).not.toHaveBeenCalled();
  });

  it("should block automatic recovery when PayPay QR creation is unconfirmed", async () => {
    const creatingPayment = createPayment();

    paymentRepository.findAllByBookingId.mockResolvedValue([
      creatingPayment,
    ]);

    payPayClient.getPaymentDetails.mockRejectedValue(
      new PayPayApiError(
        "DYNAMIC_QR_PAYMENT_NOT_FOUND",
        "Dynamic QR payment not found",
        404,
      ),
    );

    await expect(useCase.execute(input)).rejects.toThrow(
      "PayPay code creation may still be in progress. Payment recovery is blocked until the original creation result is confirmed.",
    );

    expect(creatingPayment.status).toBe(PaymentStatus.PROCESSING);
    expect(paymentRepository.findByIdForUpdate).not.toHaveBeenCalled();
    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(payPayClient.createCode).not.toHaveBeenCalled();
  });

  it("should ignore CANCELLED payments during expired QR recovery", async () => {
    const expiredPayment = createPayment({
      paypayCodeId: "paypay-code-expired",
      redirectUrl: "https://paypay.example/qr/expired",
    });

    const history = [
      expiredPayment,
      createFailedPayment("payment-failed-002"),
      createCancelledPayment("payment-cancelled-001"),
      createCancelledPayment("payment-cancelled-002"),
    ];

    paymentRepository.findAllByBookingId.mockResolvedValue(history);

    paymentRepository.findByIdForUpdate.mockResolvedValue(
      expiredPayment,
    );

    payPayClient.getPaymentDetails.mockRejectedValue(
      new PayPayApiError(
        "DYNAMIC_QR_PAYMENT_NOT_FOUND",
        "Dynamic QR payment not found",
        404,
      ),
    );

    const result = await useCase.execute(input);

    // The expired payment becomes the second FAILED attempt.
    expect(expiredPayment.status).toBe(PaymentStatus.FAILED);

    // Two FAILED attempts are below the limit of three.
    expect(paymentRepository.save).toHaveBeenCalledTimes(2);

    const replacementPayment =
      paymentRepository.save.mock.calls[1][0];

    expect(replacementPayment.id).not.toBe(expiredPayment.id);
    expect(replacementPayment.status).toBe(PaymentStatus.PROCESSING);

    expect(result.paymentId).toBe(replacementPayment.id);
    expect(payPayClient.createCode).toHaveBeenCalledTimes(1);
  });

  it("should recover an expired QR and create a new payment attempt", async () => {
    const expiredPayment = createPayment({
      paypayCodeId: "paypay-code-expired",
      redirectUrl: "https://paypay.example/qr/expired",
    });

    paymentRepository.findAllByBookingId.mockResolvedValue([
      expiredPayment,
    ]);

    paymentRepository.findByIdForUpdate.mockResolvedValue(
      expiredPayment,
    );

    payPayClient.getPaymentDetails.mockRejectedValue(
      new PayPayApiError(
        "DYNAMIC_QR_PAYMENT_NOT_FOUND",
        "Dynamic QR payment not found",
        404,
      ),
    );

    const result = await useCase.execute(input);

    expect(expiredPayment.status).toBe(PaymentStatus.FAILED);

    expect(paymentRepository.findByIdForUpdate).toHaveBeenCalledWith(
      expiredPayment.id,
    );

    expect(paymentRepository.save).toHaveBeenCalledTimes(2);

    const replacementPayment =
      paymentRepository.save.mock.calls[1][0];

    expect(replacementPayment.id).not.toBe(expiredPayment.id);
    expect(replacementPayment.status).toBe(
      PaymentStatus.PROCESSING,
    );

    expect(result.paymentId).toBe(replacementPayment.id);
    expect(result.status).toBe(PaymentStatus.PROCESSING);

    expect(payPayClient.createCode).toHaveBeenCalledTimes(1);
  });

  it("should commit FAILED status before rejecting when maximum attempts are reached", async () => {
    const expiredPayment = createPayment({
      paypayCodeId: "paypay-code-expired",
      redirectUrl: "https://paypay.example/qr/expired",
    });

    const history = [
      expiredPayment,
      createFailedPayment("payment-failed-002"),
      createFailedPayment("payment-failed-003"),
    ];

    paymentRepository.findAllByBookingId.mockResolvedValue(history);

    paymentRepository.findByIdForUpdate.mockResolvedValue(
      expiredPayment,
    );

    payPayClient.getPaymentDetails.mockRejectedValue(
      new PayPayApiError(
        "DYNAMIC_QR_PAYMENT_NOT_FOUND",
        "Dynamic QR payment not found",
        404,
      ),
    );

    await expect(useCase.execute(input)).rejects.toThrow(
      "Maximum payment attempts reached. Manual intervention required.",
    );

    expect(expiredPayment.status).toBe(PaymentStatus.FAILED);

    // First save persists FAILED before the attempt-limit exception.
    expect(paymentRepository.save).toHaveBeenCalledTimes(1);
    expect(paymentRepository.save).toHaveBeenCalledWith(
      expiredPayment,
    );

    // Initial transaction + recovery transaction.
    expect(transactionManager.run).toHaveBeenCalledTimes(2);

    expect(payPayClient.createCode).not.toHaveBeenCalled();
  });
});