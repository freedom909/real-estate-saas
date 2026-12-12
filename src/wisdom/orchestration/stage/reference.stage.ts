// src/wisdom/orchestration/stage/reference.stage.ts


import { inject, injectable } from "tsyringe";
import { WISDOM_TOKENS } from "../../container/tokens/wisdom.tokens";

import { IPipelineStage } from "./i-pipeline-stage";
import { WisdomPipelineContext } from "../wisdomPipeline.context";

import { EntityType } from "../../shared/enums/entity-type.enum";
import { AgentAction } from "../../shared/enums/action.enum";
import { IListingReferenceResolver } from "@/wisdom/contracts/Ilisting-reference.resolver";
import { MemorySessionStore } from "../../memory/session/session-memory.store";

@injectable()
export class ReferenceStage implements IPipelineStage {
  constructor(
    @inject(WISDOM_TOKENS.referenceResolver)
    private readonly resolver: IListingReferenceResolver,

    @inject(WISDOM_TOKENS.memory.sessionStore)
    private readonly sessionStore?: MemorySessionStore,
  ) { }

  async execute(ctx: WisdomPipelineContext) {
    if (!ctx.semantic) return ctx;

    // 1. Restore the current booking reference for payment requests.
    this.restoreBookingReference(ctx);

    // 2. Populate context.resources from semantic entities.
    this.populateResourcesFromSemantic(ctx);

    // 3. Reload search results from session cache.
    const session = this.sessionStore?.get(
      ctx.memoryContext.sessionId,
    );

    const cached = session?.searchResults ?? [];

    if (
      !ctx.request.context.resources.searchResults?.length &&
      cached.length > 0
    ) {
      ctx.request.context.resources.searchResults = cached;
    }

    // 4. Resolve listing references.
    ctx.resolvedSemantic = await this.resolver.resolve(
      ctx.semantic,
      ctx.request.context
    );

    return ctx;
  }

  /**
   * Restore a real booking ID from the current conversation context.
   *
   * Only PROCESS_PAYMENT can use an implicit booking reference.
   * Explicit booking IDs always take precedence.
   * AIRequestFactory may provide session.lastBookingId as a fallback.
   * If no booking ID is available in the request resources,
   * currentFocus may be used when it refers to a BOOKING.
   */
  private restoreBookingReference(ctx: WisdomPipelineContext): void {
    if (ctx.semantic?.action?.type !== AgentAction.PROCESS_PAYMENT) {
      return;
    }

    const resources = ctx.request.context.resources;
    const entities = ctx.semantic.entities;

    // An explicit booking ID already exists. Do not overwrite it.
    const hasExplicitBookingId =
      Boolean(resources.bookingId) ||
      entities.some(
        entity =>
          entity.type === EntityType.BOOKING_ID ||
          entity.type === EntityType.BOOKING
      );

    if (hasExplicitBookingId) {
      return;
    }

    const session = this.sessionStore?.get(
      ctx.memoryContext.sessionId
    );

    const focus = session?.currentFocus;

    // Only accept a real booking focus.
    if (
      !focus ||
      focus.entityType !== EntityType.BOOKING ||
      !focus.entityId
    ) {
      return;
    }

    const bookingId = focus.entityId;

    // Inject the reference into the semantic context.
    entities.push({
      type: EntityType.BOOKING_ID,
      value: bookingId,
      confidence: 1,
    });

    // Also populate resources for consumers that read bookingId there.
    resources.bookingId = bookingId;
  }

  private populateResourcesFromSemantic(ctx: WisdomPipelineContext): void {
    const resources = ctx.request.context.resources;
    const entities = ctx.semantic.entities;

    // Location
    if (!resources.location) {
      const locationEntity = entities.find(
        e => e.type === EntityType.LOCATION
      );

      if (locationEntity) {
        resources.location = locationEntity.value as string;
      }
    }

    // Check-in date
    if (!resources.checkIn) {
      const checkInEntity = entities.find(
        e =>
          e.type === EntityType.CHECK_IN ||
          e.type === EntityType.CHECK_IN_DATE
      );

      if (checkInEntity) {
        resources.checkIn = checkInEntity.value as string;
      }
    }

    // Check-out date
    if (!resources.checkOut) {
      const checkOutEntity = entities.find(
        e =>
          e.type === EntityType.CHECK_OUT ||
          e.type === EntityType.CHECK_OUT_DATE
      );

      if (checkOutEntity) {
        resources.checkOut = checkOutEntity.value as string;
      }
    }

    // Customer count
    if (!resources.customerCount) {
      const customerEntity = entities.find(
        e => e.type === EntityType.CUSTOMER_COUNT
      );

      if (customerEntity) {
        resources.customerCount =
          parseInt(customerEntity.value as string, 10) || 1;
      }
    }
  }
}
