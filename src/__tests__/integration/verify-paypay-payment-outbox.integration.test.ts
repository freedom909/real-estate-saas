// verify-paypay-payment-outbox.integration.test.ts


import "reflect-metadata";

import { randomUUID } from "node:crypto";

import { sequelize } from "@/infrastructure/config/seq";

import {
  PaymentModel,
} from "@/core/payment/infra/model/payment.model";

import {
  OutboxEventModel,
  initOutboxEventModel,
} from "@/core/shared/infrastructure/outbox/outbox-event.model";

import {
  PaymentRepository,
} from "@/core/payment/infra/repository/payment.repository";

import {
  OutboxRepository,
} from "@/core/shared/infrastructure/outbox/outbox.repository";

import {
  OutboxWriter,
} from "@/core/shared/infrastructure/outbox/outbox.writer";

import {
  SequelizeTransactionManager,
} from "@/core/shared/infrastructure/transaction/sequelize-transaction-manager";

import {
  VerifyPayPayPaymentUseCase,
} from "@/core/payment/application/usecase/verifyPayPayPayment.usecase";

import {
  PayPayClient,
} from "@/core/payment/infra/provider/paypay/paypay.client";

import {
  IEventBus,
} from "@/shared/eventbus/IEventBus";

jest.setTimeout(30000);

const enabled =
  process.env.RUN_MYSQL_PAYMENT_OUTBOX === "1";

const integrationSuite = enabled ? describe : describe.skip;

type PaymentFixture = {
  id: string;
  bookingId: string;
  customerId: string;
  tenantId: string;
};

integrationSuite("VerifyPayPayPayment Outbox real MySQL integration", () => {
  const createdPaymentIds: string[] = [];

  let paymentRepository: PaymentRepository;
  let outboxRepository: OutboxRepository;
  let outboxWriter: OutboxWriter;
  let transactionManager: SequelizeTransactionManager;

  beforeAll(async () => {
    // Safety guard 1: environment variable.
    if (process.env.DB_NAME !== "sendai_test") {
      throw new Error(
        `Unsafe database configuration. DB_NAME=${process.env.DB_NAME}. Expected sendai_test.`,
      );
    }

    // Initialize Outbox model on the project's shared Sequelize instance.
    if (!OutboxEventModel.sequelize) {
      initOutboxEventModel(sequelize);
    }

    await sequelize.authenticate();

    // Safety guard 2: actual connected database.
    const [rows] = await sequelize.query(
      "SELECT DATABASE() AS databaseName",
    );

    const actualDatabase = (
      rows as Array<{ databaseName: string }>
    )[0]?.databaseName;

    if (actualDatabase !== "sendai_test") {
      throw new Error(
        `Unsafe MySQL connection. Connected to ${actualDatabase}, expected sendai_test.`,
      );
    }

    paymentRepository = new PaymentRepository();

    outboxRepository = new OutboxRepository();

    outboxWriter = new OutboxWriter(outboxRepository);

    transactionManager = new SequelizeTransactionManager();

    console.log(
      "[Payment Outbox integration] Connected database:",
      actualDatabase,
    );
  });

  afterEach(async () => {
    const ids = createdPaymentIds.splice(0);

    if (ids.length === 0) {
      return;
    }

    // Delete Outbox first, then its associated Payment.
    await OutboxEventModel.destroy({
      where: {
        aggregateType: "PAYMENT",
        aggregateId: ids,
      },
    });

    await PaymentModel.destroy({
      where: {
        id: ids,
      },
    });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  async function createProcessingPayment(): Promise<PaymentFixture> {
    const id = randomUUID();

    const fixture: PaymentFixture = {
      id,
      bookingId: `outbox-booking-${id}`,
      customerId: `outbox-customer-${id}`,
      tenantId: `outbox-tenant-${id}`,
    };

    await PaymentModel.create({
      id: fixture.id,
      bookingId: fixture.bookingId,
      customerId: fixture.customerId,
      tenantId: fixture.tenantId,

      checkInDate: new Date("2027-01-10T00:00:00.000Z"),
      checkOutDate: new Date("2027-01-12T00:00:00.000Z"),

      amount: 5678,

      status: "PROCESSING" as any,

      paymentProvider: "PAYPAY" as any,

      transactionId: `outbox-transaction-${id}`,

      merchantPaymentId: `outbox-merchant-${id}`,

      paypayCodeId: `outbox-code-${id}`,

      redirectUrl: `https://example.test/paypay/${id}`,
    });

    createdPaymentIds.push(id);

    return fixture;
  }

  function createPayPayClient(): PayPayClient {
    return {
      getPaymentDetails: jest.fn(async () => ({
        status: "COMPLETED",
        amount: {
          amount: 5678,
          currency: "JPY",
        },
      })),
    } as unknown as PayPayClient;
  }

  function createEventBus(): IEventBus {
    return {
      publish: jest.fn().mockResolvedValue(undefined),
    } as unknown as IEventBus;
  }

  function createUseCase(
    payPayClient: PayPayClient,
    eventBus: IEventBus,
    writer: OutboxWriter = outboxWriter,
  ) {
    return new VerifyPayPayPaymentUseCase(
      paymentRepository,
      payPayClient,
      transactionManager,
      eventBus,
      writer,
    );
  }

  async function findOutboxEvents(paymentId: string) {
    return OutboxEventModel.findAll({
      where: {
        aggregateType: "PAYMENT",
        aggregateId: paymentId,
      },
    });
  }

  it("commits Payment SUCCEEDED and PAYMENT_SUCCEEDED Outbox atomically", async () => {
    const fixture = await createProcessingPayment();

    const payPayClient = createPayPayClient();
    const eventBus = createEventBus();

    const useCase = createUseCase(
      payPayClient,
      eventBus,
    );

    const result = await useCase.execute({
      paymentId: fixture.id,
      customerId: fixture.customerId,
      tenantId: fixture.tenantId,
    });

    // Payment must be committed as SUCCEEDED.
    const payment = await PaymentModel.findByPk(
      fixture.id,
    );

    expect(payment).not.toBeNull();
    expect(payment!.status).toBe("SUCCEEDED");

    // Exactly one Outbox event must be committed.
    const events = await findOutboxEvents(fixture.id);

    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe("PAYMENT_SUCCEEDED");
    expect(events[0].status).toBe("PENDING");
    expect(events[0].tenantId).toBe(fixture.tenantId);
    expect(events[0].customerId).toBe(fixture.customerId);

    expect(events[0].payload).toMatchObject({
      paymentId: fixture.id,
      bookingId: fixture.bookingId,
      customerId: fixture.customerId,
      tenantId: fixture.tenantId,
      amount: 5678,
      currency: "JPY",
      paymentProvider: "PAYPAY",
      status: "SUCCEEDED",
    });

    expect(result.status).toBe("SUCCEEDED");

    expect(payPayClient.getPaymentDetails).toHaveBeenCalledTimes(1);

    expect(eventBus.publish).toHaveBeenCalledTimes(1);
  });

  it("rolls back Payment and Outbox when Outbox write fails after a real INSERT", async () => {
    const fixture = await createProcessingPayment();

    const payPayClient = createPayPayClient();
    const eventBus = createEventBus();

    const failingWriter = new OutboxWriter(
      outboxRepository,
    );

    const originalWrite = failingWriter.write.bind(
      failingWriter,
    );

    const writeSpy = jest
      .spyOn(failingWriter, "write")
      .mockImplementation(async (event) => {
        // First perform the REAL database INSERT.
        await originalWrite(event);

        // Then simulate a failure before transaction commit.
        throw new Error("Simulated Outbox failure after INSERT");
      });

    const useCase = createUseCase(
      payPayClient,
      eventBus,
      failingWriter,
    );

    await expect(
      useCase.execute({
        paymentId: fixture.id,
        customerId: fixture.customerId,
        tenantId: fixture.tenantId,
      }),
    ).rejects.toThrow(
      "Simulated Outbox failure after INSERT",
    );

    expect(writeSpy).toHaveBeenCalledTimes(1);

    // Payment update must have rolled back.
    const payment = await PaymentModel.findByPk(
      fixture.id,
    );

    expect(payment).not.toBeNull();
    expect(payment!.status).toBe("PROCESSING");

    // The actual Outbox INSERT must also have rolled back.
    const events = await findOutboxEvents(fixture.id);

    expect(events).toHaveLength(0);

    // EventBus must not publish an uncommitted event.
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it("does not create duplicate Outbox events when verifying an already SUCCEEDED payment", async () => {
    const fixture = await createProcessingPayment();

    const payPayClient = createPayPayClient();
    const eventBus = createEventBus();

    const useCase = createUseCase(
      payPayClient,
      eventBus,
    );

    // First verification completes the payment.
    await useCase.execute({
      paymentId: fixture.id,
      customerId: fixture.customerId,
      tenantId: fixture.tenantId,
    });

    const firstEvents = await findOutboxEvents(
      fixture.id,
    );

    expect(firstEvents).toHaveLength(1);

    // Second verification should return immediately.
    await useCase.execute({
      paymentId: fixture.id,
      customerId: fixture.customerId,
      tenantId: fixture.tenantId,
    });

    const secondEvents = await findOutboxEvents(
      fixture.id,
    );

    expect(secondEvents).toHaveLength(1);

    // No second PayPay API request.
    expect(
      payPayClient.getPaymentDetails,
    ).toHaveBeenCalledTimes(1);

    // No second EventBus publication.
    expect(eventBus.publish).toHaveBeenCalledTimes(1);
  });
});
