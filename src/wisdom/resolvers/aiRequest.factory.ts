
import crypto from "crypto";
import { inject, injectable } from "tsyringe";

import { AIRequest } from "../contracts/ai-context";
import { WISDOM_TOKENS } from "../container/tokens/wisdom.tokens";
import { MemorySessionStore } from "../memory/session/session-memory.store";

@injectable()
export class AIRequestFactory {
  constructor(
    @inject(WISDOM_TOKENS.memory.sessionStore)
    private readonly sessionStore: MemorySessionStore,
  ) { }

  create(
    source: "web" | "mobile" | "voice",
    payload: any,
  ): AIRequest {
    switch (source) {
      case "web":
        return this.fromGraphQL(payload);

      case "mobile":
        return this.fromMobile(payload);

      case "voice":
        return this.fromVoice(payload);

      default:
        throw new Error(`Unsupported source: ${source}`);
    }
  }

  /**
   * Resolve the session once and share the same session store
   * across GraphQL, Mobile and Voice requests.
   */
  private getSession(payload: any) {
    const requestedSessionId = payload.runtime?.session?.id;

    const sessionId =
      typeof requestedSessionId === "string" &&
        requestedSessionId.trim().length > 0
        ? requestedSessionId
        : crypto.randomUUID();

    const session = this.sessionStore.getOrCreate(sessionId);

    return {
      sessionId,
      session,
    };
  }

  // ====================================================
  // GraphQL
  // ====================================================

  private fromGraphQL(payload: any): AIRequest {
    const user = payload.identity?.user;
    const { sessionId, session } = this.getSession(payload);

    return {
      message: payload.message,

      context: {
        identity: {
          user: user
            ? {
              id: user.userId,
              email: user.email,
              role: user.globalRole,

            }
            : undefined,
          tenant: payload.identity?.tenant,
        },

        runtime: {
          source: "web",
          locale: payload.runtime?.locale,
          timezone: payload.runtime?.timezone,
          sessionId,
        },

        resources: {
          ...(payload.resources ?? {}),
          bookingId:
            payload.resources?.bookingId ??
            session.lastBookingId,
          searchResults:
            payload.resources?.searchResults?.length
              ? payload.resources.searchResults
              : session.searchResults ?? [],

          bookingDraft:
            session.bookingDraft ??
            payload.resources?.bookingDraft ??
            {},
        },

        trace: {
          correlationId: crypto.randomUUID(),
        },
      },
    };
  }

  // ====================================================
  // Mobile
  // ====================================================

  private fromMobile(payload: any): AIRequest {
    const user = payload.identity?.user;
    const { sessionId, session } = this.getSession(payload);

    return {
      message: payload.message,

      context: {
        identity: {
          user,
          tenant: payload.identity?.tenant,
        },

        runtime: {
          source: "mobile",
          locale: payload.runtime?.locale,
          timezone: payload.runtime?.timezone,
          sessionId,

          device: {
            type: "mobile",
          },

          ui: {
            screen: payload.screen,
            component: payload.component,
          },
        },

        resources: {
          ...(payload.resources ?? {}),
          bookingId:
            payload.resources?.bookingId ??
            session.lastBookingId,
          searchResults:
            payload.resources?.searchResults?.length
              ? payload.resources.searchResults
              : session.searchResults ?? [],

          bookingDraft:
            session.bookingDraft ??
            payload.resources?.bookingDraft ??
            {},
        },

        trace: {
          correlationId: crypto.randomUUID(),
        },
      },
    };
  }

  // ====================================================
  // Voice
  // ====================================================

  private fromVoice(payload: any): AIRequest {
    const user = payload.identity?.user;
    const { sessionId, session } = this.getSession(payload);

    return {
      message: payload.transcript,

      context: {
        identity: {
          user: user
            ? {
              id: user.userId,
              email: user.email,
              role: user.globalRole,
            }
            : undefined,

          tenant: payload.identity?.tenant ?? null,
        },

        runtime: {
          source: "voice",
          locale: payload.runtime?.locale,
          timezone: payload.runtime?.timezone,
          sessionId,

          device: {
            type: "voice",
          },

          voice: {
            transcriptConfidence: payload.confidence,
          },
        },

        resources: {
          ...(payload.resources ?? {}),
          bookingId:
            payload.resources?.bookingId ??
            session.lastBookingId,
          searchResults:
            payload.resources?.searchResults?.length
              ? payload.resources.searchResults
              : session.searchResults ?? [],

          bookingDraft:
            session.bookingDraft ??
            payload.resources?.bookingDraft ??
            {},
        },

        trace: {
          correlationId: crypto.randomUUID(),
        },
      },
    };
  }
}
