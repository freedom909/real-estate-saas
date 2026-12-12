// __tests__/unit/payment/verify-paypay-payment.usecase.test.ts

import "reflect-metadata"
import {
  VerifyPayPayPaymentUseCase,
} from "@/core/payment/application/usecase/verifyPayPayPayment.usecase";

import {
  Payment,
  PaymentProvider,
} from "@/core/payment/domain/entity/payment.entity";

import { PaymentStatus } from "@/core/payment/domain/value-object/payment.status";

describe("VerifyPayPayPaymentUseCase", () => {
  const paymentId = "payment-test-001";
  const customerId = "customer-test-001";
  const tenantId = "tenant-test-001";
  const merchantPaymentId = "paypay-merchant-001";
  const amount = 15000;
  let outboxWriter: any;
  let payment: Payment;
  let paymentRepository: any;
  let payPayClient: any;
  let transactionManager: any;
  let eventBus: any;
  let useCase: VerifyPayPayPaymentUseCase;

  const createPayment = (): Payment =>
    Payment.rehydrate({
      id: paymentId,
      bookingId: "booking-test-001",
      customerId,
      tenantId,
      dateRange: {
        checkInDate: new Date("2026-12-01T00:00:00.000Z"),
        checkOutDate: new Date("2026-12-03T00:00:00.000Z"),
      },
      paymentProvider: PaymentProvider.PAYPAY,
      transactionId: merchantPaymentId,
      merchantPaymentId,
      amount,
      status: PaymentStatus.PROCESSING,
      createdAt: new Date("2026-11-26T00:00:00.000Z"),
    });

  const createDetails = (overrides: Record<string, unknown> = {}) => ({
    merchantPaymentId,
    status: "COMPLETED",
    amount: {
      amount,
      currency: "JPY",
    },
    ...overrides,
  });

  beforeEach(() => {
    payment = createPayment();

    paymentRepository = {
      findById: jest.fn().mockResolvedValue(payment),
      findByIdForUpdate: jest.fn().mockResolvedValue(payment),
      save: jest.fn().mockResolvedValue(undefined),
    };

    payPayClient = {
      getPaymentDetails: jest.fn().mockResolvedValue(
        createDetails(),
      ),
    };

    transactionManager = {
      run: jest.fn(
        async (callback: () => Promise<unknown>) => callback(),
      ),
    };

    eventBus = {
      publish: jest.fn().mockResolvedValue(undefined),
    };

    outboxWriter = {
      write: jest.fn().mockResolvedValue(undefined),
    };

    useCase = new VerifyPayPayPaymentUseCase(
      paymentRepository,
      payPayClient,
      transactionManager,
      eventBus,
      outboxWriter,
    );
  });

  it("should confirm payment when PayPay reports COMPLETED with matching JPY amount", async () => {
    const result = await useCase.execute({
      paymentId,
      customerId,
      tenantId,
    });

    expect(result.status).toBe(PaymentStatus.SUCCEEDED);

    expect(paymentRepository.findById).toHaveBeenCalledWith(
      paymentId,
    );

    expect(payPayClient.getPaymentDetails).toHaveBeenCalledWith(
      merchantPaymentId,
    );

    expect(paymentRepository.findByIdForUpdate).toHaveBeenCalledWith(
      paymentId,
    );

    expect(paymentRepository.save).toHaveBeenCalledWith(payment);
    expect(outboxWriter.write).toHaveBeenCalledTimes(1);

    expect(outboxWriter.write).toHaveBeenCalledWith(
      expect.objectContaining({
        aggregateType: "PAYMENT",
        aggregateId: paymentId,
        eventType: "PAYMENT_SUCCEEDED",
        tenantId,
        customerId,
        payload: expect.objectContaining({
          paymentId,
          bookingId: "booking-test-001",
          status: PaymentStatus.SUCCEEDED,
          amount,
          currency: "JPY",
        }),
      }),
    );
    expect(eventBus.publish).toHaveBeenCalledTimes(1);
  });

  it("should not write Outbox when payment is already SUCCEEDED", async () => {
    payment = Payment.rehydrate({
      ...payment.toJSON(),
      status: PaymentStatus.SUCCEEDED,
      completedAt: new Date(),
    });

    paymentRepository.findById.mockResolvedValue(payment);

    const result = await useCase.execute({
      paymentId,
      customerId,
      tenantId,
    });

    expect(result.status).toBe(PaymentStatus.SUCCEEDED);
    expect(outboxWriter.write).not.toHaveBeenCalled();
    expect(transactionManager.run).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should not publish EventBus when Outbox write fails", async () => {
    outboxWriter.write.mockRejectedValue(
      new Error("Injected Outbox failure"),
    );

    await expect(
      useCase.execute({
        paymentId,
        customerId,
        tenantId,
      }),
    ).rejects.toThrow("Injected Outbox failure");

    expect(payment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(eventBus.publish).not.toHaveBeenCalled();
  });
  it("should reject COMPLETED payment when PayPay does not return amount", async () => {
    payPayClient.getPaymentDetails.mockResolvedValue(
      createDetails({
        amount: undefined,
      }),
    );

    await expect(
      useCase.execute({
        paymentId,
        customerId,
        tenantId,
      }),
    ).rejects.toThrow(
      "PayPay payment amount or currency mismatch",
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(transactionManager.run).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should reject COMPLETED payment when amount does not match", async () => {
    payPayClient.getPaymentDetails.mockResolvedValue(
      createDetails({
        amount: {
          amount: 14999,
          currency: "JPY",
        },
      }),
    );

    await expect(
      useCase.execute({
        paymentId,
        customerId,
        tenantId,
      }),
    ).rejects.toThrow(
      "PayPay payment amount or currency mismatch",
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(transactionManager.run).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should reject COMPLETED payment when currency is not JPY", async () => {
    payPayClient.getPaymentDetails.mockResolvedValue(
      createDetails({
        amount: {
          amount,
          currency: "USD",
        },
      }),
    );

    await expect(
      useCase.execute({
        paymentId,
        customerId,
        tenantId,
      }),
    ).rejects.toThrow(
      "PayPay payment amount or currency mismatch",
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(transactionManager.run).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should reject COMPLETED payment when amount is not a positive safe integer", async () => {
    payPayClient.getPaymentDetails.mockResolvedValue(
      createDetails({
        amount: {
          amount: 15000.5,
          currency: "JPY",
        },
      }),
    );

    await expect(
      useCase.execute({
        paymentId,
        customerId,
        tenantId,
      }),
    ).rejects.toThrow(
      "PayPay payment amount or currency mismatch",
    );

    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(transactionManager.run).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should not confirm payment when PayPay status is not COMPLETED", async () => {
    payPayClient.getPaymentDetails.mockResolvedValue(
      createDetails({
        status: "CREATED",
      }),
    );

    const result = await useCase.execute({
      paymentId,
      customerId,
      tenantId,
    });

    expect(result.status).toBe(PaymentStatus.PROCESSING);
    expect(transactionManager.run).not.toHaveBeenCalled();
    expect(paymentRepository.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("should reject payment belonging to another customer", async () => {
    await expect(
      useCase.execute({
        paymentId,
        customerId: "another-customer",
        tenantId,
      }),
    ).rejects.toThrow("Payment access denied");

    expect(payPayClient.getPaymentDetails).not.toHaveBeenCalled();
  });
});
