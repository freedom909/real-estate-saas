// __tests__/unit/wisdom/agents/agent-router.test.ts


import "reflect-metadata";

import { describe, it, expect } from "@jest/globals";

import { AgentRouter } from "@/wisdom/agents/agent-router";
import { SemanticContext } from "@/wisdom/semantic/semantic-context";
import { AgentAction } from "@/wisdom/shared/enums/action.enum";
import { AIDomain } from "@/wisdom/shared/enums/domain.enum";

describe("AgentRouter - PaymentAgent routing", () => {
  const listingAgent = { name: "listing" } as any;
  const bookingAgent = { name: "booking" } as any;
  const paymentAgent = { name: "payment" } as any;
  const generalAgent = { name: "general" } as any;

  const router = new AgentRouter(
    listingAgent,
    bookingAgent,
    paymentAgent,
    generalAgent
  );

  it("routes PROCESS_PAYMENT to PaymentAgent even when domain is GENERAL", () => {
    const semantic = new SemanticContext(
      "I want to pay for my booking",
      [],
      {
        type: AgentAction.PROCESS_PAYMENT,
        confidence: 0.98,
      },
      0.98,
      AIDomain.GENERAL,
      false
    );

    expect(router.route(semantic)).toBe(paymentAgent);
  });

  it("routes PAYMENT domain to PaymentAgent", () => {
    const semantic = new SemanticContext(
      "Payment status",
      [],
      null,
      0.9,
      AIDomain.PAYMENT,
      false
    );

    expect(router.route(semantic)).toBe(paymentAgent);
  });

  
it("routes CONFIRM_BOOKING to BookingAgent even when domain is GENERAL", () => {
  const semantic = new SemanticContext(
    "予約を確定してください",
    [],
    {
      type: AgentAction.CONFIRM_BOOKING,
      confidence: 0.98,
    },
    0.98,
    AIDomain.GENERAL,
    false
  );

  expect(router.route(semantic)).toBe(bookingAgent);
});

it("routes CONFIRM_BOOKING to BookingAgent when domain is BOOKING", () => {
  const semantic = new SemanticContext(
    "Confirm my booking",
    [],
    {
      type: AgentAction.CONFIRM_BOOKING,
      confidence: 0.98,
    },
    0.98,
    AIDomain.BOOKING,
    true
  );

  expect(router.route(semantic)).toBe(bookingAgent);
});

  it("does not route normal booking creation to PaymentAgent", () => {
    const semantic = new SemanticContext(
      "Create a booking",
      [],
      {
        type: AgentAction.CREATE_BOOKING,
        confidence: 0.95,
      },
      0.95,
      AIDomain.BOOKING,
      true
    );

    expect(router.route(semantic)).toBe(bookingAgent);
  });
});