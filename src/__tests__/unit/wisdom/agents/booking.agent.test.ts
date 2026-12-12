
// src/__tests__/unit/wisdom/agents/booking.agent.test.ts

import "reflect-metadata";

import { describe, it, expect, beforeEach, jest } from "@jest/globals";

import { BookingAgent } from "@/wisdom/agents/booking/booking.agent";
import { MemorySessionStore } from "@/wisdom/memory/session/session-memory.store";
import { SemanticContext } from "@/wisdom/semantic/semantic-context";
import { AgentAction } from "@/wisdom/shared/enums/action.enum";
import { AIDomain } from "@/wisdom/shared/enums/domain.enum";

describe("BookingAgent - responsibility boundary and authorization", () => {
  let agent: BookingAgent;

  let createBookingUseCase: { execute: jest.Mock };
  let getBookingUseCase: { execute: jest.Mock };
  let confirmBookingUseCase: { execute: jest.Mock };

  let sessionStore: MemorySessionStore;

  const sessionId = "booking-confirm-test-session";

  const createSemantic = (action: AgentAction) =>
    new SemanticContext(
      "この予約を確定してください",
      [],
      {
        type: action,
        confidence: 0.98,
      },
      0.98,
      AIDomain.BOOKING,
      true,
    );

  const createContext = (
    user?: { id: string; role?: string },
     bookingId: string | null = "booking-001",
  ) =>
    ({
      identity: user ? { user } : {},
      runtime: {
        source: "web",
        sessionId,
      },
      resources: {
        bookingId: bookingId ?? undefined,
        searchResults: [],
      },
      trace: {
        correlationId: "booking-confirm-test-trace",
      },
    }) as any;

  const confirmedBooking = {
    listingId: "listing-001",
    price: 10000,
    dateRange: {
      checkInDate: new Date("2026-12-20T00:00:00.000Z"),
      checkOutDate: new Date("2026-12-22T00:00:00.000Z"),
    },
    status: "CONFIRMED",
    toJSON: () => ({
      id: "booking-001",
      customerId: "customer-001",
      status: "CONFIRMED",
    }),
  };

  beforeEach(() => {
    const cancelBookingUseCase = { execute: jest.fn() };

    createBookingUseCase = { execute: jest.fn() };
    getBookingUseCase = { execute: jest.fn() };
    confirmBookingUseCase = { execute: jest.fn() };

    const completeBookingUseCase = { execute: jest.fn() };
    const getBookingsForCustomerUseCase = { execute: jest.fn() };

    sessionStore = new MemorySessionStore();

    getBookingUseCase.execute.mockImplementation(async () => ({
      customerId: "customer-001",
    }));

    confirmBookingUseCase.execute.mockImplementation(
      async () => confirmedBooking,
    );

    agent = new BookingAgent(
      cancelBookingUseCase as any,
      createBookingUseCase as any,
      getBookingUseCase as any,
      confirmBookingUseCase as any,
      completeBookingUseCase as any,
      getBookingsForCustomerUseCase as any,
      sessionStore,
    );
  });

  it("does not handle PROCESS_PAYMENT inside BookingAgent", async () => {
    const semantic = createSemantic(AgentAction.PROCESS_PAYMENT);

    const context = createContext(
      { id: "user-001", role: "CUSTOMER" },
    );

    const result = await agent.execute(semantic, context);

    expect(result.summary).toContain("PROCESS_PAYMENT");
    expect(createBookingUseCase.execute).not.toHaveBeenCalled();
    expect(confirmBookingUseCase.execute).not.toHaveBeenCalled();
  });

  it("allows a CUSTOMER to confirm their own booking", async () => {
    getBookingUseCase.execute.mockImplementation(async () => ({
      customerId: "customer-001",
    }));

    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext({ id: "customer-001", role: "CUSTOMER" }),
    );

    expect(getBookingUseCase.execute).toHaveBeenCalledWith("booking-001");
    expect(confirmBookingUseCase.execute).toHaveBeenCalledWith("booking-001");
    expect(result.success).toBe(true);
    expect(sessionStore.get(sessionId)?.lastBookingId).toBe("booking-001");
  });

  it("rejects a CUSTOMER trying to confirm another customer's booking", async () => {
    getBookingUseCase.execute.mockImplementation(async () => ({
      customerId: "customer-002",
    }));

    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext({ id: "customer-001", role: "CUSTOMER" }),
    );

    expect(result.success).toBe(false);
    expect(confirmBookingUseCase.execute).not.toHaveBeenCalled();
    expect(sessionStore.get(sessionId)).toBeUndefined();
  });

  it("rejects a HOST trying to confirm another customer's booking", async () => {
    getBookingUseCase.execute.mockImplementation(async () => ({
      customerId: "customer-002",
    }));

    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext({ id: "host-001", role: "HOST" }),
    );

    expect(result.success).toBe(false);
    expect(confirmBookingUseCase.execute).not.toHaveBeenCalled();
    expect(sessionStore.get(sessionId)).toBeUndefined();
  });

  it("allows a HOST to confirm their own booking when they are the customer", async () => {
    getBookingUseCase.execute.mockImplementation(async () => ({
      customerId: "host-001",
    }));

    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext({ id: "host-001", role: "HOST" }),
    );

    expect(confirmBookingUseCase.execute).toHaveBeenCalledWith("booking-001");
    expect(result.success).toBe(true);
    expect(sessionStore.get(sessionId)?.lastBookingId).toBe("booking-001");
  });

  it("allows an ADMIN to confirm another customer's booking", async () => {
    getBookingUseCase.execute.mockImplementation(async () => ({
      customerId: "customer-002",
    }));

    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext({ id: "admin-001", role: "ADMIN" }),
    );

    expect(confirmBookingUseCase.execute).toHaveBeenCalledWith("booking-001");
    expect(result.success).toBe(true);
    expect(sessionStore.get(sessionId)?.lastBookingId).toBe("booking-001");
  });

  it("rejects an unauthenticated user before looking up the booking", async () => {
    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext(undefined),
    );

    expect(result.success).toBe(false);
    expect(getBookingUseCase.execute).not.toHaveBeenCalled();
    expect(confirmBookingUseCase.execute).not.toHaveBeenCalled();
    expect(sessionStore.get(sessionId)).toBeUndefined();
  });

  it("does not look up or confirm a booking when bookingId is missing", async () => {
    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext(
        { id: "customer-001", role: "CUSTOMER" },
        null,
      ),
    );

    expect(result.success).toBe(false);
    expect(result.summary).toContain("予約番号");
    expect(getBookingUseCase.execute).not.toHaveBeenCalled();
    expect(confirmBookingUseCase.execute).not.toHaveBeenCalled();
    expect(sessionStore.get(sessionId)).toBeUndefined();
  });

  it("rejects when the booking does not exist", async () => {
  getBookingUseCase.execute.mockImplementation(async () => {
  throw new Error("Not found");
});

  const result = await agent.execute(
    createSemantic(AgentAction.CONFIRM_BOOKING),
    createContext({
      id: "customer-001",
      role: "CUSTOMER",
    }),
  );

  expect(result.success).toBe(false);
  expect(confirmBookingUseCase.execute).not.toHaveBeenCalled();
  expect(sessionStore.get(sessionId)).toBeUndefined();
});

  it("rejects a booking without a customerId", async () => {
    getBookingUseCase.execute.mockImplementation(async () => ({
      customerId: null,
    }));

    const result = await agent.execute(
      createSemantic(AgentAction.CONFIRM_BOOKING),
      createContext({ id: "customer-001", role: "CUSTOMER" }),
    );

    expect(result.success).toBe(false);
    expect(confirmBookingUseCase.execute).not.toHaveBeenCalled();
    expect(sessionStore.get(sessionId)).toBeUndefined();
  });
});
