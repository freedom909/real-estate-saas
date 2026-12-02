// src/__tests__/unit/wisdom/agents/booking.agent.test.ts

import "reflect-metadata";

import { describe, it, expect, beforeEach, jest } from "@jest/globals";

import { BookingAgent } from "@/wisdom/agents/booking/booking.agent";
import { MemorySessionStore } from "@/wisdom/memory/session/session-memory.store";
import { SemanticContext } from "@/wisdom/semantic/semantic-context";
import { AgentAction } from "@/wisdom/shared/enums/action.enum";
import { AIDomain } from "@/wisdom/shared/enums/domain.enum";

describe("BookingAgent - responsibility boundary", () => {
  let agent: BookingAgent;
  let createBookingUseCase: {
    execute: jest.Mock;
  };

  beforeEach(() => {
    const unusedUseCase = {
      execute: jest.fn(),
    };

    createBookingUseCase = {
      execute: jest.fn(),
    };

    agent = new BookingAgent(
      unusedUseCase as any,
      createBookingUseCase as any,
      unusedUseCase as any,
      unusedUseCase as any,
      unusedUseCase as any,
      unusedUseCase as any,
      new MemorySessionStore(),
    );
  });

  it("does not handle PROCESS_PAYMENT inside BookingAgent", async () => {
    const semantic = new SemanticContext(
      "この予約の支払いをしたいです",
      [],
      {
        type: AgentAction.PROCESS_PAYMENT,
        confidence: 0.98,
      },
      0.98,
      AIDomain.BOOKING,
      true,
    );

    const context = {
      identity: {
        user: { id: "user-001" },
      },
      runtime: {
        source: "web",
        sessionId: "payment-test-session",
      },
      resources: {
        bookingId: "booking-001",
        searchResults: [],
      },
      trace: {
        correlationId: "payment-test-trace",
      },
    } as any;

    const result = await agent.execute(semantic, context);

    expect(result.summary).toContain("PROCESS_PAYMENT");
    expect(createBookingUseCase.execute).not.toHaveBeenCalled();
  });
});