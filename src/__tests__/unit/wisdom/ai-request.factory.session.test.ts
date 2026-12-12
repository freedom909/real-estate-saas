// src/wisdom/ai-request.factory.session.test.ts


import "reflect-metadata";

import { describe, it, expect, beforeEach } from "@jest/globals";

import { AIRequestFactory } from "@/wisdom/resolvers/aiRequest.factory";
import { MemorySessionStore } from "@/wisdom/memory/session/session-memory.store";

describe("AIRequestFactory session continuity", () => {
  let sessionStore: MemorySessionStore;
  let factory: AIRequestFactory;

  beforeEach(() => {
    sessionStore = new MemorySessionStore();
    factory = new AIRequestFactory(sessionStore);
  });

  it("restores search results across two Voice requests", () => {
    const sessionId = "session-123";

    // Turn 1: User searches for accommodation.
    const firstRequest = factory.create("voice", {
      transcript: "东京涩谷有什么住宿？",

      identity: {
        user: {
          userId: "user-001",
          role: "CUSTOMER",
        },
      },

      runtime: {
        session: {
          id: sessionId,
        },
      },

      resources: {},
    });

    expect(firstRequest.context.runtime.sessionId).toBe(sessionId);

    // Simulate the search result being saved by ArtifactMemoryStage.
    const listings = [
      {
        id: "listing-001",
        title: "Beautiful Flower Room",
        price: 12000,
      },
      {
        id: "listing-002",
        title: "Garden View Room",
        price: 15000,
      },
    ];

    const session = sessionStore.get(sessionId);

    expect(session).toBeDefined();

    session!.searchResults = listings;

    // Turn 2: User asks to book, without sending new search results.
    const secondRequest = factory.create("voice", {
      transcript: "第一个房间を予約したい",

      identity: {
        user: {
          userId: "user-001",
          role: "CUSTOMER",
        },
      },

      runtime: {
        session: {
          id: sessionId,
        },
      },

      resources: {},
    });

    // Factory must preserve the original session.
    expect(secondRequest.context.runtime.sessionId).toBe(sessionId);

    // The second request must restore the first request's listings.
    expect(secondRequest.context.resources.searchResults).toEqual(
      listings,
    );

    expect(
      secondRequest.context.resources.searchResults,
    ).toHaveLength(2);

    // Orchestrator uses exactly the same session ID.
    const orchestratorSession = sessionStore.get(
      secondRequest.context.runtime.sessionId,
    );

    expect(orchestratorSession).toBeDefined();

    expect(orchestratorSession!.searchResults).toEqual(listings);
  });

  it("does not share search results between different sessions", () => {
    const sessionA = "session-A";
    const sessionB = "session-B";

    const firstRequest = factory.create("voice", {
      transcript: "Search accommodation",

      identity: {},

      runtime: {
        session: {
          id: sessionA,
        },
      },

      resources: {},
    });

    sessionStore.get(sessionA)!.searchResults = [
      {
        id: "listing-A",
        title: "Room A",
      },
    ];

    const secondRequest = factory.create("voice", {
      transcript: "Book a room",

      identity: {},

      runtime: {
        session: {
          id: sessionB,
        },
      },

      resources: {},
    });

    expect(firstRequest.context.runtime.sessionId).toBe(sessionA);

    expect(secondRequest.context.runtime.sessionId).toBe(sessionB);

    expect(secondRequest.context.resources.searchResults).toEqual([]);

    expect(sessionStore.get(sessionB)!.searchResults).toBeUndefined();
  });

  it("generates separate sessions when no session ID is provided", () => {
    const firstRequest = factory.create("voice", {
      transcript: "Hello",
      identity: {},
      runtime: {},
      resources: {},
    });

    const secondRequest = factory.create("voice", {
      transcript: "Hello again",
      identity: {},
      runtime: {},
      resources: {},
    });

    expect(firstRequest.context.runtime.sessionId).toBeTruthy();

    expect(secondRequest.context.runtime.sessionId).toBeTruthy();

    expect(firstRequest.context.runtime.sessionId).not.toBe(
      secondRequest.context.runtime.sessionId,
    );
  });
    it("maps Voice globalRole to AI identity role", () => {
    const request = factory.create("voice", {
      transcript: "Hello",

      identity: {
        user: {
          userId: "user-001",
          sessionId: "session-001",
          email: "test@example.com",
          globalRole: "CUSTOMER",
        },
        tenant: "tenant-001",
      },

      runtime: {
        session: {
          id: "session-001",
        },
      },

      resources: {},
    });

    expect(request.context.identity.user).toEqual({
      id: "user-001",
      email: "test@example.com",
      role: "CUSTOMER",
    });

    expect(request.context.identity.tenant).toBe("tenant-001");

    expect(request.context.runtime.sessionId).toBe("session-001");
  });

  it("restores last booking ID across two Voice requests", () => {
  const sessionId = "booking-session-001";
  const bookingId = "booking-001";

  factory.create("voice", {
    transcript: "予約を作成してください",
    identity: {
      user: {
        userId: "user-001",
        role: "CUSTOMER",
      },
    },
    runtime: {
      session: {
        id: sessionId,
      },
    },
    resources: {},
  });

  const session = sessionStore.get(sessionId);

  expect(session).toBeDefined();

  // Simulate BookingAgent saving the created booking ID.
  session!.lastBookingId = bookingId;

  const secondRequest = factory.create("voice", {
    transcript: "予約を確定してください",
    identity: {
      user: {
        userId: "user-001",
        role: "CUSTOMER",
      },
    },
    runtime: {
      session: {
        id: sessionId,
      },
    },
    resources: {},
  });

  expect(
    secondRequest.context.resources.bookingId,
  ).toBe(bookingId);
});

it("prefers explicitly provided booking ID over session lastBookingId", () => {
  const sessionId = "booking-session-002";

  const session = sessionStore.getOrCreate(sessionId);
  session.lastBookingId = "booking-old";

  const request = factory.create("voice", {
    transcript: "予約を確定してください",
    identity: {
      user: {
        userId: "user-001",
        role: "CUSTOMER",
      },
    },
    runtime: {
      session: {
        id: sessionId,
      },
    },
    resources: {
      bookingId: "booking-explicit",
    },
  });

  expect(request.context.resources.bookingId).toBe(
    "booking-explicit",
  );
});
});
