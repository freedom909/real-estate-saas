// src/__tests__/integration/wisdom/wisdom-search-booking.integration.test.ts


import "reflect-metadata";

import { WisdomOrchestrator } from "@/wisdom/orchestration/wisdom-orchestrator";
import { WisdomPipeline } from "@/wisdom/orchestration/wisdom.pipeline";

import { SemanticStage } from "@/wisdom/orchestration/stage/semantic.stage";
import { ReferenceStage } from "@/wisdom/orchestration/stage/reference.stage";
import { NormalizeIntentStage } from "@/wisdom/orchestration/stage/normalizeIntent.stage";
import { RoutingStage } from "@/wisdom/orchestration/stage/routing.stage";
import { ExecutionStage } from "@/wisdom/orchestration/stage/execution.stage";
import { ArtifactMemoryStage } from "@/wisdom/orchestration/stage/artifactMemory.stage";
import { KnowledgeStage } from "@/wisdom/orchestration/stage/knowledge.stage";
import { SummaryStage } from "@/wisdom/orchestration/stage/summary.stage";
import { ResponseStage } from "@/wisdom/orchestration/stage/response.stage";

import { AgentRouter } from "@/wisdom/agents/agent-router";
import { BookingAgent } from "@/wisdom/agents/booking/booking.agent";

import { MemorySessionStore } from "@/wisdom/memory/session/session-memory.store";
import { BookingStateUpdater } from "@/wisdom/memory/booking-state-updater";

import {
  SemanticContext,
  AIDomain,
  EntityType,
} from "@/wisdom/semantic/semantic-context";

import { AgentAction } from "@/wisdom/shared/enums/action.enum";
import { ArtifactType } from "@/wisdom/shared/enums/artifact-type.enum";
import { BookingState } from "@/core/booking/domain/state/booking-state";

function makeCtx(sessionId: string, rawInput: string, artifacts: any[]) {
  return {
    request: {
      message: rawInput,
      context: {
        identity: { user: { id: "user-1" } },
        runtime: { source: "web", sessionId },
        resources: {} as Record<string, any>,
      },
    },
    memoryContext: { userId: "user-1", sessionId, session: {} as any },
    rawResult: { success: true, artifacts },
    startTime: Date.now(),
  } as any;
}

describe("Wisdom search → booking multi-turn integration", () => {
  const sessionId = "integration-wisdom-booking-session";
  const customerId = "customer-integration-001";

  let sessionStore: MemorySessionStore;
  let orchestrator: WisdomOrchestrator;
  let semanticExtractor: {
  extract: jest.Mock;
};
  let createBookingExecute: jest.Mock;
  let listingAgentExecute: jest.Mock;

  const listings = [
    {
      id: "listing-001",
      title: "Osaka Central Hotel",
      description: "Hotel near Osaka station",
      address: "Osaka, Japan",
      price: 12000,
      pricePerNight: 12000,
      numOfBeds: 2,
      numOfCustomers: 2,
      numOfBathrooms: 1,
      numOfRooms: 1,
      picture: [],
      pictures: [],
      isFeatured: false,
    },
    {
      id: "listing-002",
      title: "Namba Guest House",
      description: "Guest house in Namba",
      address: "Namba, Osaka, Japan",
      price: 9000,
      pricePerNight: 9000,
      numOfBeds: 1,
      numOfCustomers: 2,
      numOfBathrooms: 1,
      numOfRooms: 1,
      picture: [],
      pictures: [],
      isFeatured: false,
    },
  ];

  const makeSemantic = (
    rawInput: string,
    domain: AIDomain,
    action: AgentAction,
    entities: Array<{ type: EntityType | string; value: string }> = [],
  ) =>
    new SemanticContext(
      rawInput,
      entities.map((entity) => ({
        ...entity,
        confidence: 1,
      })) as any,
      {
        type: action,
        confidence: 0.95,
      },
      0.95,
      domain,
      true,
    );

  const makeRequest = (message: string) => ({
    message,
    context: {
      identity: {
        user: {
          id: customerId,
          email: "integration@example.com",
        },
        tenant: "tenant-integration-001",
      },
      runtime: {
        source: "web" as const,
        sessionId,
        locale: "ja-JP",
        timezone: "Asia/Tokyo",
      },
      resources: {
        searchResults: [],
      },
      trace: {
        correlationId: `trace-${message}`,
      },
    },
  });

  beforeEach(() => {
    jest.clearAllMocks();

    sessionStore = new MemorySessionStore();

    const semanticQueue = [
      makeSemantic(
        "大阪の宿泊施設を探してください",
        AIDomain.LISTING,
        AgentAction.SEARCH_LISTING,
      ),

      makeSemantic(
        "一番目をお願いします",
        AIDomain.BOOKING,
        AgentAction.CREATE_BOOKING,
        [
          {
            type: EntityType.ORDINAL,
            value: "first",
          },
        ],
      ),

      makeSemantic(
        "2027-07-25から2027-07-27まで",
        AIDomain.BOOKING,
        AgentAction.CREATE_BOOKING,
        [
          {
            type: EntityType.DATE_RANGE,
            value: "2027-07-25から2027-07-27",
          },
        ],
      ),
    ];

     semanticExtractor = {
      extract: jest.fn(async () => {
        const semantic = semanticQueue.shift();

        if (!semantic) {
          throw new Error("Unexpected additional semantic extraction");
        }

        return semantic;
      }),
    };

    const referenceResolver = {
      resolve: jest.fn(async (semantic) => semantic),
    };

    listingAgentExecute = jest.fn(async () => ({
      success: true,
      domain: AIDomain.LISTING,
      primaryAction: {
        name: AgentAction.SEARCH_LISTING,
        confidence: 0.95,
      },
      summary: "2件の宿泊施設が見つかりました。",
      artifacts: [
        {
          type: ArtifactType.LISTING_SEARCH_RESULT,
          content: {
            total: listings.length,
            listings,
          },
        },
      ],
    }));

    createBookingExecute = jest.fn(async (input, actor) => ({
      id: "booking-integration-001",
      listingId: input.listingId,
      customerId: actor.customerId,
      tenantId: actor.tenantId,
      price: 24000,
      status: "PENDING",
      reservationNumber: "RSV-INTEGRATION-001",
      dateRange: {
        checkInDate: new Date(input.checkInDate),
        checkOutDate: new Date(input.checkOutDate),
      },
    }));

    const createBookingUseCase = {
      execute: createBookingExecute,
    };

    const bookingAgent = new BookingAgent(
      {} as any, // CancelBookingUseCase
      createBookingUseCase as any,
      {} as any, // GetBookingUseCase
      {} as any, // ConfirmBookingUseCase
      {} as any, // CompleteBookingUseCase
      {} as any, // GetBookingsForCustomerUseCase
      sessionStore,
    );

    const listingAgent = {
      execute: listingAgentExecute,
    };

    const paymentAgent = {
      execute: jest.fn(),
    };

    const generalAgent = {
      execute: jest.fn(),
    };

    const router = new AgentRouter(
      listingAgent as any,
      bookingAgent,
      paymentAgent as any,
      generalAgent as any,
    );

    const bookingStateUpdater = new BookingStateUpdater(
      sessionStore,
    );

    const knowledgeExtractor = {
      extract: jest.fn(async () => []),
    };

    const knowledgeStore = {
      load: jest.fn(async () => ({})),
      persist: jest.fn(async () => undefined),
    };

    const summaryScheduler = {
      onTurnComplete: jest.fn(async () => undefined),
    };

    const pipeline = new WisdomPipeline(
      new SemanticStage(semanticExtractor as any),
      new ReferenceStage(referenceResolver as any, sessionStore),
      new NormalizeIntentStage(),
      new RoutingStage(router),
      new ExecutionStage(),
      new KnowledgeStage(
        knowledgeExtractor as any,
        knowledgeStore as any,
      ),
      new SummaryStage(summaryScheduler as any),
      new ResponseStage(),
      new ArtifactMemoryStage(
        bookingStateUpdater,
        sessionStore,
      ),
    );

    orchestrator = new WisdomOrchestrator(
      pipeline,
      sessionStore,
    );
  });


  it("continues the pending booking when the user acknowledges without providing dates", async () => {
    const stage = new NormalizeIntentStage();

    const semantic = new SemanticContext(
      "お願いします",
      [],
      { type: AgentAction.GENERAL, confidence: 0.5 },
      0.5,
      AIDomain.GENERAL,
      true,
    );

    const ctx = makeCtx("s-awaiting-dates", "お願いします", []);
    ctx.resolvedSemantic = semantic;
    ctx.sessionMemory = {
      bookingDraft: {
        status: BookingState.AWAITING_DATES,
        listingId: "listing-001",
      },
    };

    await stage.execute(ctx);

    expect(ctx.resolvedSemantic.action.type).toBe(
      AgentAction.CREATE_BOOKING,
    );
    expect(ctx.resolvedSemantic.domain).toBe(AIDomain.BOOKING);
  });

  it("restores CREATE_BOOKING when the session is awaiting dates and the user provides dates", async () => {
    const stage = new NormalizeIntentStage();

    const semantic = new SemanticContext(
      "2027-07-25から2027-07-27まで",
      [
        {
          type: EntityType.DATE_RANGE,
          value: "2027-07-25/2027-07-27",
        } as any,
      ],
      { type: AgentAction.GENERAL, confidence: 0.8 },
      0.8,
      AIDomain.GENERAL,
      true,
    );

    const ctx = makeCtx(
      "s-awaiting-dates-with-date",
      "2027-07-25から2027-07-27まで",
      [],
    );

    ctx.resolvedSemantic = semantic;
    ctx.sessionMemory = {
      bookingDraft: {
        status: BookingState.AWAITING_DATES,
        listingId: "listing-001",
      },
    };

    await stage.execute(ctx);

    expect(ctx.resolvedSemantic.action.type).toBe(
      AgentAction.CREATE_BOOKING,
    );
    expect(ctx.resolvedSemantic.domain).toBe(
      AIDomain.BOOKING,
    );
  });

  it("does not hijack a weather question when the session is awaiting booking dates", async () => {
    const stage = new NormalizeIntentStage();

    const message = "明日の東京の天気を教えてください";

    const semantic = new SemanticContext(
      message,
      [],
      {
        type: AgentAction.GENERAL,
        confidence: 0.9,
      },
      0.9,
      AIDomain.GENERAL,
      true,
    );

    const ctx = makeCtx(
      "s-awaiting-dates-weather",
      message,
      [],
    );

    ctx.resolvedSemantic = semantic;
    ctx.sessionMemory = {
      bookingDraft: {
        status: BookingState.AWAITING_DATES,
        listingId: "listing-001",
      },
    };

    await stage.execute(ctx);

    expect(ctx.resolvedSemantic.action.type).toBe(
      AgentAction.GENERAL,
    );
    expect(ctx.resolvedSemantic.domain).toBe(
      AIDomain.GENERAL,
    );

    // The pending booking draft must remain available.
    expect(ctx.sessionMemory?.bookingDraft?.status).toBe(
      BookingState.AWAITING_DATES,
    );
    expect(ctx.sessionMemory?.bookingDraft?.listingId).toBe(
      "listing-001",
    );
  });

  it('does not convert GENERAL "Please confirm this booking" into CREATE_BOOKING', async () => {
    const stage = new NormalizeIntentStage();

    const message = "Please confirm this booking";

    const semantic = new SemanticContext(
      message,
      [],
      {
        type: AgentAction.GENERAL,
        confidence: 0.95,
      },
      0.95,
      AIDomain.GENERAL,
      true,
    );

    const ctx = makeCtx(
      "s-general-confirm-booking",
      message,
      [],
    );

    ctx.resolvedSemantic = semantic;

    // No pending booking draft: this is a standalone GENERAL intent.
    ctx.sessionMemory = undefined;

    await stage.execute(ctx);

    expect(ctx.resolvedSemantic.action.type).toBe(
      AgentAction.GENERAL,
    );
    expect(ctx.resolvedSemantic.domain).toBe(
      AIDomain.GENERAL,
    );
  });

  
  it.each([
    {
      action: AgentAction.CONFIRM_BOOKING,
      message: "Please confirm this booking",
    },
    {
      action: AgentAction.CANCEL_BOOKING,
      message: "Cancel this booking",
    },
    {
      action: AgentAction.MODIFY_BOOKING,
      message: "Modify this booking",
    },
  ])(
    "preserves explicit $action when the session is awaiting dates",
    async ({ action, message }) => {
      const stage = new NormalizeIntentStage();

      const semantic = new SemanticContext(
        message,
        [],
        {
          type: action,
          confidence: 0.95,
        },
        0.95,
        AIDomain.BOOKING,
        true,
      );

      const ctx = makeCtx(
        `s-preserve-${action}`,
        message,
        [],
      );

      ctx.resolvedSemantic = semantic;

      ctx.sessionMemory = {
        bookingDraft: {
          status: BookingState.AWAITING_DATES,
          listingId: "listing-001",
        },
      };

      await stage.execute(ctx);

      expect(ctx.resolvedSemantic.action.type).toBe(action);
      expect(ctx.resolvedSemantic.domain).toBe(AIDomain.BOOKING);
    },
  );


  it("preserves search results and booking draft across three turns", async () => {
    // -----------------------------------------------
    // TURN 1: Search listings
    // -----------------------------------------------

    const firstResponse = await orchestrator.handle(
      makeRequest("大阪の宿泊施設を探してください") as any,
    );

    expect(firstResponse.success).toBe(true);

    expect(listingAgentExecute).toHaveBeenCalledTimes(1);

    expect(firstResponse.artifacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: ArtifactType.LISTING_SEARCH_RESULT,
        }),
      ]),
    );

    const firstSession = sessionStore.get(sessionId);

    expect(firstSession).toBeDefined();
    expect(firstSession?.searchResults).toHaveLength(2);
    expect(firstSession?.searchResults?.[0].id).toBe("listing-001");

    // -----------------------------------------------
    // TURN 2: Select the first listing in Japanese
    // -----------------------------------------------

    const secondResponse = await orchestrator.handle(
      makeRequest("一番目をお願いします") as any,
    );

    expect(secondResponse.success).toBe(true);

    // Search results must be restored from the same session.
    expect(listingAgentExecute).toHaveBeenCalledTimes(1);

    // Selecting a listing must not create a booking yet.
    expect(createBookingExecute).not.toHaveBeenCalled();

    expect(secondResponse.artifacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: ArtifactType.LISTING_SELECTED,
          content: expect.objectContaining({
            listingId: "listing-001",
            listingTitle: "Osaka Central Hotel",
          }),
        }),
      ]),
    );

    const secondSession = sessionStore.get(sessionId);

    expect(secondSession?.searchResults).toHaveLength(2);
    expect(secondSession?.bookingDraft?.listingId).toBe("listing-001");
    expect(secondSession?.bookingDraft?.status).toBe(
      BookingState.AWAITING_DATES,
    );

    // -----------------------------------------------
    // TURN 3: Provide check-in / check-out dates
    // -----------------------------------------------

    const thirdResponse = await orchestrator.handle(
      makeRequest("2027-07-25から2027-07-27まで") as any,
    );

    expect(thirdResponse.success).toBe(true);

    expect(createBookingExecute).toHaveBeenCalledTimes(1);

    expect(createBookingExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId: "listing-001",
        checkInDate: new Date("2027-07-25").toISOString(),
        checkOutDate: new Date("2027-07-27").toISOString(),
        customerCount: 1,
      }),
      {
        customerId,
        tenantId: "tenant-integration-001",
      },
    );

    expect(thirdResponse.artifacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: ArtifactType.BOOKING_CREATED,
          content: expect.objectContaining({
            id: "booking-integration-001",
            listingId: "listing-001",
          }),
        }),
      ]),
    );

    const finalSession = sessionStore.get(sessionId);
    expect(finalSession?.bookingDraft?.listingId).toBe(
  "listing-001",
);

expect(finalSession?.bookingDraft?.status).toBe(
  BookingState.BOOKING,
);

expect(finalSession?.currentFocus).toEqual(
  expect.objectContaining({
    entityType: EntityType.BOOKING,
    entityId: "booking-integration-001",
    source: ArtifactType.BOOKING_CREATED,
  }),
);
    expect(finalSession?.lastBookingId).toBe(
      "booking-integration-001",
    );

    expect(finalSession?.searchResults?.[0].id).toBe("listing-001");

    expect(semanticExtractor.extract).toHaveBeenCalledTimes(3);
  });
});
