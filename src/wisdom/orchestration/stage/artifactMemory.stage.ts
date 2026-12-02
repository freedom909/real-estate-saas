
import { inject, injectable } from "tsyringe";
import { WISDOM_TOKENS } from "../../container/tokens/wisdom.tokens";
import { BookingStateUpdater } from "../../memory/booking-state-updater";
import { MemorySessionStore } from "../../memory/session/session-memory.store";
import { WisdomPipelineContext } from "../wisdomPipeline.context";
import { IPipelineStage } from "./i-pipeline-stage";
import { cacheBookingState } from "../../memory/booking-cache";

@injectable()
export class ArtifactMemoryStage implements IPipelineStage {
  constructor(
    @inject(WISDOM_TOKENS.memory.bookingStateUpdater)
    private readonly bookingStateUpdater: BookingStateUpdater,

    @inject(WISDOM_TOKENS.memory.sessionStore)
    private readonly sessionStore: MemorySessionStore,
  ) {}

  async execute(ctx: WisdomPipelineContext) {
    const artifacts = ctx.rawResult?.artifacts ?? [];

    for (const artifact of artifacts) {
      try {
        this.bookingStateUpdater.apply(ctx.memoryContext, artifact);
      } catch (err) {
        console.error("[ArtifactMemoryStage] Booking state update failed:", err);
      }

      if (artifact.type === "LISTING_SEARCH_RESULT") {
        const listings = artifact.content?.listings ?? [];

        // The single source of truth for search results.
        const session = this.sessionStore.getOrCreate(
          ctx.memoryContext.sessionId,
        );

        session.searchResults = listings;

        this.sessionStore.set(
          ctx.memoryContext.sessionId,
          session,
        );

        // Keep the current request context in sync.
        ctx.request.context.resources.searchResults = listings;
      }
    }

    const session = ctx.memoryContext.session;

    if (session?.booking) {
      cacheBookingState(ctx.memoryContext.sessionId, session.booking);
    }

    return ctx;
  }
}
