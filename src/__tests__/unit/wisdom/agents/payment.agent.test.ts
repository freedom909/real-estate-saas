//src/__tests__/unit/wisdom/agents/payment.agent.test.ts


import "reflect-metadata";

import { describe, it, expect, beforeEach, jest } from "@jest/globals";

import { PaymentAgent } from "@/wisdom/agents/payment/payment.agent";
import { SemanticContext } from "@/wisdom/semantic/semantic-context";
import { AgentAction } from "@/wisdom/shared/enums/action.enum";
import { AIDomain } from "@/wisdom/shared/enums/domain.enum";
import { EntityType } from "@/wisdom/shared/enums/entity-type.enum";
import { PaymentStatus } from "@/core/payment/domain/value-object/payment.status";
import { AIContext } from "@/wisdom/contracts/ai-context";

type PaymentResult = {
  paymentId: string;
  merchantPaymentId: string;
  redirectUrl: string | null;
  status: PaymentStatus;
};

type PaymentInput = {
  bookingId: string;
  customerId: string;
};

describe("PaymentAgent", () => {
  let agent: PaymentAgent;

  let processPaymentCapability: {
    execute: jest.Mock<
      (input: PaymentInput) => Promise<PaymentResult>
    >;
  };

  beforeEach(() => {
    processPaymentCapability = {
      execute: jest.fn<(input: PaymentInput) => Promise<PaymentResult>>(),
    };

    agent = new PaymentAgent(
      processPaymentCapability as any
    );
  });

  function makeSemantic(options?: {
    action?: AgentAction;
    domain?: AIDomain;
    entityType?: EntityType;
    bookingId?: string;
  }) {
    const entities = options?.entityType
      ? [
          {
            type: options.entityType,
            value: options.bookingId ?? "booking-001",
            confidence: 0.99,
          },
        ]
      : [];

    return new SemanticContext(
      "支払いをしたいです",
      entities,
      {
        type: options?.action ?? AgentAction.PROCESS_PAYMENT,
        confidence: 0.98,
      },
      0.98,
      options?.domain ?? AIDomain.PAYMENT,
      true
    );
  }

  function makeContext(options?: {
    userId?: string;
    bookingId?: string;
  }): AIContext {
    return {
      identity: {
        user: options?.userId
          ? { id: options.userId }
          : undefined,
      },
      runtime: {
        source: "web",
        sessionId: "payment-agent-test-session",
      },
      resources: {
        bookingId: options?.bookingId,
      },
      trace: {
        correlationId: "payment-agent-test-trace",
      },
    };
  }

  function makePaymentResult(
    status: PaymentStatus,
    redirectUrl: string | null = null
  ): PaymentResult {
    return {
      paymentId: "payment-001",
      merchantPaymentId: "merchant-payment-001",
      redirectUrl,
      status,
    };
  }

  it("calls payment capability for an authenticated user with an explicit booking ID", async () => {
    processPaymentCapability.execute.mockResolvedValue(
      makePaymentResult(PaymentStatus.PROCESSING)
    );

    const result = await agent.execute(
      makeSemantic(),
      makeContext({
        userId: "user-001",
        bookingId: "booking-001",
      })
    );

    expect(processPaymentCapability.execute).toHaveBeenCalledTimes(1);

    expect(processPaymentCapability.execute).toHaveBeenCalledWith({
      bookingId: "booking-001",
      customerId: "user-001",
    });

    expect(result.success).toBe(true);
    expect(result.metadata?.executedSteps).toContain(
      "PAYMENT_PROCESSING"
    );
  });

  it("does not call payment capability when the user is not authenticated", async () => {
    const result = await agent.execute(
      makeSemantic(),
      makeContext({
        bookingId: "booking-001",
      })
    );

    expect(result.success).toBe(false);
    expect(result.summary).toContain("ログイン");

    expect(processPaymentCapability.execute).not.toHaveBeenCalled();
  });

  it("does not call payment capability when booking ID is missing", async () => {
    const result = await agent.execute(
      makeSemantic(),
      makeContext({
        userId: "user-001",
      })
    );

    expect(result.success).toBe(false);
    expect(result.summary).toContain("予約ID");

    expect(processPaymentCapability.execute).not.toHaveBeenCalled();
  });

  it.each([
    EntityType.BOOKING,
    EntityType.BOOKING_ID,
  ])(
    "accepts booking entity type %s",
    async (entityType) => {
      processPaymentCapability.execute.mockResolvedValue(
        makePaymentResult(PaymentStatus.PROCESSING)
      );

      const result = await agent.execute(
        makeSemantic({
          entityType,
          bookingId: "booking-from-entity",
        }),
        makeContext({
          userId: "user-001",
        })
      );

      expect(processPaymentCapability.execute).toHaveBeenCalledWith({
        bookingId: "booking-from-entity",
        customerId: "user-001",
      });

      expect(result.success).toBe(true);
    }
  );

  it("uses the explicit resource booking ID when no booking entity exists", async () => {
    processPaymentCapability.execute.mockResolvedValue(
      makePaymentResult(PaymentStatus.PROCESSING)
    );

    await agent.execute(
      makeSemantic(),
      makeContext({
        userId: "user-001",
        bookingId: "booking-from-resource",
      })
    );

    expect(processPaymentCapability.execute).toHaveBeenCalledWith({
      bookingId: "booking-from-resource",
      customerId: "user-001",
    });
  });

  it("returns a PayPay payment link when status is PROCESSING", async () => {
    processPaymentCapability.execute.mockResolvedValue(
      makePaymentResult(
        PaymentStatus.PROCESSING,
        "https://paypay.example/redirect"
      )
    );

    const result = await agent.execute(
      makeSemantic(),
      makeContext({
        userId: "user-001",
        bookingId: "booking-001",
      })
    );

    expect(result.success).toBe(true);
    expect(result.summary).toContain("PayPay");
    expect(result.summary).toContain(
      "https://paypay.example/redirect"
    );

    expect(result.metadata?.executedSteps).toContain(
      "PAYMENT_PROCESSING"
    );

    expect(result.metadata?.executedSteps).not.toContain(
      "PAYMENT_ALREADY_SUCCEEDED"
    );
  });

  it("reports payment as completed only when status is SUCCEEDED", async () => {
    processPaymentCapability.execute.mockResolvedValue(
      makePaymentResult(PaymentStatus.SUCCEEDED)
    );

    const result = await agent.execute(
      makeSemantic(),
      makeContext({
        userId: "user-001",
        bookingId: "booking-001",
      })
    );

    expect(result.success).toBe(true);
    expect(result.summary).toContain("完了");

    expect(result.metadata?.executedSteps).toContain(
      "PAYMENT_ALREADY_SUCCEEDED"
    );
  });

  it("does not trigger payment for a normal booking creation action", async () => {
    const result = await agent.execute(
      makeSemantic({
        action: AgentAction.CREATE_BOOKING,
        domain: AIDomain.BOOKING,
      }),
      makeContext({
        userId: "user-001",
        bookingId: "booking-001",
      })
    );

    expect(result.success).toBe(false);

    expect(processPaymentCapability.execute).not.toHaveBeenCalled();
  });
});
