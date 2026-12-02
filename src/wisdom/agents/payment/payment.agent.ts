//wisdom/agents/payment/payment.agent.ts


import { inject, injectable } from "tsyringe";

import { IDomainAgent } from "../../contracts/agent";
import { AIContext } from "../../contracts/ai-context";
import { WisdomResponse } from "../../contracts/response";
import { SemanticContext } from "../../semantic/semantic-context";
import { AIDomain } from "../../shared/enums/domain.enum";
import { AgentAction } from "../../shared/enums/action.enum";
import { PaymentStatus } from "@/core/payment/domain/value-object/payment.status";
import { ProcessPaymentCapability } from "@/wisdom/capabilities/payment/payment.capability";
import { WISDOM_TOKENS } from "@/wisdom/container/tokens/wisdom.tokens";

@injectable()
export class PaymentAgent implements IDomainAgent {
  constructor(
    @inject(WISDOM_TOKENS.capabilities.processPayment)
    private readonly processPaymentCapability: ProcessPaymentCapability
  ) {}

  async execute(
    semantic: SemanticContext,
    context: AIContext
  ): Promise<WisdomResponse> {
    const action = semantic.action?.type;

    if (action !== AgentAction.PROCESS_PAYMENT) {
      return {
        success: false,
        domain: AIDomain.PAYMENT,
        primaryAction: {
          name: action ?? "UNKNOWN",
          confidence: semantic.confidence ?? 0,
        },
        summary: "現在、この支払い操作には対応していません。",
        artifacts: [],
      };
    }

    // Payment requires an authenticated user.
    const customerId = context.identity?.user?.id?.trim();

    if (!customerId) {
      return this.failure(
        action,
        semantic.confidence,
        "お支払いにはログインが必要です。ログイン後、もう一度お試しください。"
      );
    }

    // Only accept an explicitly resolved booking ID.
    // Never infer it from a previous booking or session history.
const bookingEntity = semantic.entities.find(
  (entity) =>
    String(entity.type) === "BOOKING" ||
    String(entity.type) === "BOOKING_ID"
);

    const entityBookingId =
      typeof bookingEntity?.value === "string"
        ? bookingEntity.value.trim()
        : "";

    const resourceBookingId =
      typeof context.resources?.bookingId === "string"
        ? context.resources.bookingId.trim()
        : "";

    const bookingId = entityBookingId || resourceBookingId;

    if (!bookingId) {
      return this.failure(
        action,
        semantic.confidence,
        "お支払いする予約を特定できません。予約IDを指定するか、予約内容を確認してください。"
      );
    }

    // Amount is deliberately not accepted from AI input.
    // The existing PayPay use case reads the authoritative amount from Booking.
    const result = await this.processPaymentCapability.execute({
      bookingId,
      customerId,
    });

    const status = result.status;

    if (status === PaymentStatus.SUCCEEDED) {
      return {
        success: true,
        domain: AIDomain.PAYMENT,
        primaryAction: {
          name: action,
          confidence: semantic.confidence ?? 0,
        },
        summary: "この予約のお支払いは既に完了しています。",
        artifacts: [],
        metadata: {
          executedSteps: ["PAYMENT_ALREADY_SUCCEEDED"],
        },
      };
    }

    if (status === PaymentStatus.PROCESSING) {
      const summary = result.redirectUrl
        ? [
            "PayPay決済を開始しました。以下のリンクからお支払いを完了してください。",
            `[PayPayで支払う](${result.redirectUrl})`,
          ].join("\n\n")
        : "PayPay決済は処理中です。決済状態を確認してから、必要に応じて再度お試しください。";

      return {
        success: true,
        domain: AIDomain.PAYMENT,
        primaryAction: {
          name: action,
          confidence: semantic.confidence ?? 0,
        },
        summary,
        artifacts: [],
        metadata: {
          executedSteps: ["PAYMENT_PROCESSING"],
        },
      };
    }

    if (status === PaymentStatus.PENDING) {
      return {
        success: true,
        domain: AIDomain.PAYMENT,
        primaryAction: {
          name: action,
          confidence: semantic.confidence ?? 0,
        },
        summary: "お支払いは保留状態です。決済状態を確認してください。",
        artifacts: [],
        metadata: {
          executedSteps: ["PAYMENT_PENDING"],
        },
      };
    }

    return this.failure(
      action,
      semantic.confidence,
      `お支払いを完了できませんでした。現在の決済状態: ${status}`
    );
  }

  private failure(
    action: AgentAction,
    confidence: number | undefined,
    summary: string
  ): WisdomResponse {
    return {
      success: false,
      domain: AIDomain.PAYMENT,
      primaryAction: {
        name: action,
        confidence: confidence ?? 0,
      },
      summary,
      artifacts: [],
      metadata: {
        error: true,
      },
    };
  }
}
