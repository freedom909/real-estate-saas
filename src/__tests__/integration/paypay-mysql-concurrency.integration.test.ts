
import "reflect-metadata";

import { randomUUID } from "crypto";

import { sequelize } from "@/infrastructure/config/seq";

import {
  BookingModel,
  initBookingModel,
} from "@/core/booking/infrastructure/models/booking.model";

import { PaymentModel } from "@/core/payment/infra/model/payment.model";

import { SequelizeBookingRepository } from "@/core/booking/infrastructure/repos/sequelizeBookingRepository";
import { PaymentRepository } from "@/core/payment/infra/repository/payment.repository";

import { SequelizeTransactionManager } from "@/core/shared/infrastructure/transaction/sequelize-transaction-manager";

import { CreatePayPayPaymentUseCase } from "@/core/payment/application/usecase/create-paypay-payment.usecase";

import { PayPayClient } from "@/core/payment/infra/provider/paypay/paypay.client";
import { VerifyPayPayPaymentUseCase } from "@/core/payment/application/usecase/verifyPayPayPayment.usecase";

jest.setTimeout(30000);

const enabled =
  process.env.RUN_MYSQL_PAYMENT_CONCURRENCY === "1";

const integrationSuite = enabled ? describe : describe.skip;

type BookingFixture = {
  id: string;
  customerId: string;
  tenantId: string;
};

type PayPayCreateCodeInput =
  Parameters<PayPayClient["createCode"]>[0];

type PayPayCreateCodeResult =
  Awaited<ReturnType<PayPayClient["createCode"]>>;

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;

  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

integrationSuite("PayPay real MySQL concurrency", () => {
  const createdBookingIds: string[] = [];

  let previousRedirectUrl: string | undefined;

  let bookingRepository: SequelizeBookingRepository;
  let paymentRepository: PaymentRepository;
  let transactionManager: SequelizeTransactionManager;

  beforeAll(async () => {
    // Safety guard 1: environment variable.
    if (process.env.DB_NAME !== "sendai_test") {
      throw new Error(
        `Unsafe database configuration. DB_NAME=${process.env.DB_NAME}. Expected sendai_test.`,
      );
    }

    // Initialize the actual Booking Sequelize model.
    if (!BookingModel.sequelize) {
      initBookingModel(sequelize);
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

    previousRedirectUrl = process.env.PAYPAY_REDIRECT_URL;

    // This URL is only used by the mocked PayPay client.
    process.env.PAYPAY_REDIRECT_URL =
      "https://example.test/paypay/callback";

    bookingRepository = new SequelizeBookingRepository();
    paymentRepository = new PaymentRepository();
    transactionManager = new SequelizeTransactionManager();

    console.log(
      "[PayPay concurrency test] Connected database:",
      actualDatabase,
    );
  });

  afterEach(async () => {
    // Delete only records created by this test.
    for (const bookingId of createdBookingIds.splice(0)) {
      await PaymentModel.destroy({
        where: { bookingId },
      });

      await BookingModel.destroy({
        where: { id: bookingId },
      });
    }
  });

  afterAll(async () => {
    if (previousRedirectUrl === undefined) {
      delete process.env.PAYPAY_REDIRECT_URL;
    } else {
      process.env.PAYPAY_REDIRECT_URL =
        previousRedirectUrl;
    }

    await sequelize.close();
  });

  async function createBooking(): Promise<BookingFixture> {
    const id = randomUUID();

    const fixture: BookingFixture = {
      id,
      customerId: `concurrency-customer-${id}`,
      tenantId: `concurrency-tenant-${id}`,
    };

    await BookingModel.create({
      id,
      reservationNumber: `TEST-${id}`,
      listingId: `test-listing-${id}`,
      customerId: fixture.customerId,
      tenantId: fixture.tenantId,
      checkInDate: new Date("2027-01-10T00:00:00.000Z"),
      checkOutDate: new Date("2027-01-12T00:00:00.000Z"),
      price: 5678,
      status: "PENDING" as any,
      bookingLifecycleStatus: "UPCOMING" as any,
    });

    createdBookingIds.push(id);

    return fixture;
  }

  function createUseCase(
    payPayClient: Partial<PayPayClient>,
  ): CreatePayPayPaymentUseCase {
    const verifyStub = {
      execute: jest.fn(),
    } as unknown as VerifyPayPayPaymentUseCase;

    return new CreatePayPayPaymentUseCase(
      paymentRepository,
      bookingRepository,
      transactionManager,
      payPayClient as PayPayClient,
      verifyStub,
    );
  }

  function createCodeResult(
    merchantPaymentId: string,
  ): PayPayCreateCodeResult {
    return {
      merchantPaymentId,
      codeId: `mock-code-${merchantPaymentId}`,
      url: `https://example.test/paypay/${merchantPaymentId}`,
    };
  }

  async function assertOnePaymentForBooking(
    bookingId: string,
  ) {
    const rows = await PaymentModel.findAll({
      where: { bookingId },
    });

    expect(rows).toHaveLength(1);

    expect(rows[0].status).toBe("PROCESSING");
    expect(rows[0].paymentProvider).toBe("PAYPAY");
    expect(rows[0].merchantPaymentId).toBeTruthy();

    const merchantIds = rows
      .map((row) => row.merchantPaymentId)
      .filter(Boolean);

    expect(new Set(merchantIds).size).toBe(1);

    return rows[0];
  }

  async function runSameBookingConcurrency(
    concurrency: number,
  ) {
    const booking = await createBooking();

    const createStarted = deferred();
    const releaseCreate = deferred();

    // Keep the first PayPay request pending.
    // The return type is inferred from the real PayPayClient contract.
    const createCode = jest.fn(
      async (input: PayPayCreateCodeInput) => {
        createStarted.resolve();

        await releaseCreate.promise;

        return createCodeResult(input.merchantPaymentId);
      },
    );

    const getPaymentDetails = jest.fn(
      async () => ({
        status: "CREATED",
      }),
    );

    const useCase = createUseCase({
      createCode,
      getPaymentDetails,
    });

    const input = {
      bookingId: booking.id,
      customerId: booking.customerId,
    };

    const firstRequest = useCase.execute(input);

    let followerResults: PromiseSettledResult<
      Awaited<ReturnType<typeof useCase.execute>>
    >[] = [];

    try {
      // Wait until the first external PayPay call starts.
      await createStarted.promise;

      // These requests overlap with the first external PayPay call.
      const followers = Array.from(
        { length: concurrency - 1 },
        () => useCase.execute(input),
      );

      followerResults = await Promise.allSettled(followers);
    } finally {
      // Always release the first request, even if an assertion fails.
      releaseCreate.resolve();
    }

    const firstResult = await firstRequest;

    expect(firstResult.paymentId).toBeTruthy();

    // Followers must not create additional PayPay codes.
    expect(createCode).toHaveBeenCalledTimes(1);

    // Followers should have checked the existing payment.
    expect(getPaymentDetails).toHaveBeenCalledTimes(
      concurrency - 1,
    );

    // Before the original createCode returns, followers
    // should safely refuse recovery because QR metadata is absent.
    for (const result of followerResults) {
      expect(result.status).toBe("rejected");

      if (result.status === "rejected") {
        expect(String(result.reason)).toMatch(
          /CREATED|recovery|required/i,
        );
      }
    }

    const payment = await assertOnePaymentForBooking(
      booking.id,
    );

    expect(payment.merchantPaymentId).toBe(
      firstResult.merchantPaymentId,
    );

    expect(payment.paypayCodeId).toBeTruthy();
    expect(payment.redirectUrl).toBeTruthy();
  }

  it(
    "prevents duplicate payment creation for 2 concurrent requests on the same booking",
    async () => {
      await runSameBookingConcurrency(2);
    },
  );

  it(
    "prevents duplicate payment creation for 5 concurrent requests on the same booking",
    async () => {
      await runSameBookingConcurrency(5);
    },
  );

  it(
    "allows different bookings to create PayPay codes concurrently",
    async () => {
      const bookingA = await createBooking();
      const bookingB = await createBooking();

      const bothStarted = deferred();
      const releaseCreate = deferred();

      let createCount = 0;
      let activeCreateCount = 0;
      let maxActiveCreateCount = 0;

      const createCode = jest.fn(
        async (input: PayPayCreateCodeInput) => {
          createCount += 1;
          activeCreateCount += 1;

          maxActiveCreateCount = Math.max(
            maxActiveCreateCount,
            activeCreateCount,
          );

          if (createCount === 2) {
            bothStarted.resolve();
          }

          await releaseCreate.promise;

          activeCreateCount -= 1;

          return createCodeResult(input.merchantPaymentId);
        },
      );

      const useCase = createUseCase({
        createCode,
        getPaymentDetails: jest.fn(async () => ({
          status: "CREATED",
        })),
      });

      const requestA = useCase.execute({
        bookingId: bookingA.id,
        customerId: bookingA.customerId,
      });

      const requestB = useCase.execute({
        bookingId: bookingB.id,
        customerId: bookingB.customerId,
      });

      try {
        // Both external calls must enter before either is released.
        // This verifies independent booking locks.
        await bothStarted.promise;

        expect(createCode).toHaveBeenCalledTimes(2);
        expect(maxActiveCreateCount).toBe(2);
      } finally {
        releaseCreate.resolve();
      }

      const [resultA, resultB] = await Promise.all([
        requestA,
        requestB,
      ]);

      expect(resultA.paymentId).not.toBe(resultB.paymentId);

      await assertOnePaymentForBooking(bookingA.id);
      await assertOnePaymentForBooking(bookingB.id);

      expect(createCode).toHaveBeenCalledTimes(2);
    },
  );
});
