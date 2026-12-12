// src/wisdom/resolvers/resolvers.ts

import { container } from "tsyringe";
import { GraphQLError } from "graphql";

import { AuthGuard } from "@/subgraphs/auth/guards/auth.guard";
import { UnauthorizedError } from "@/infrastructure/utils/errors";

import { AIRequestFactory } from "./aiRequest.factory";
import { WISDOM_TOKENS } from "@/wisdom/container/tokens/wisdom.tokens";
import { ChatUseCase } from "@/wisdom/application/usecases/chat.use-case";

export const resolvers = {
  Mutation: {
    chat: async (_, { input }, context) => {

      // ==========================================
      // 1. AUTHENTICATION
      // ==========================================

      let authenticatedUser;

      try {
        const authGuard = container.resolve(AuthGuard);

        authenticatedUser = await authGuard.validate(context.req);
      } catch (error) {
        // Only authentication failures become UNAUTHENTICATED.
        // Infrastructure errors should not be disguised as login failures.
        if (error instanceof UnauthorizedError) {
          throw new GraphQLError("Authentication required", {
            extensions: {
              code: "UNAUTHENTICATED",
            },
          });
        }

        throw error;
      }

      // ==========================================
      // 2. BUILD AUTHENTICATED AI REQUEST
      // ==========================================

      try {
        const factory = container.resolve(AIRequestFactory);

        const aiRequest = factory.create("web", {
          message: input.message,

          identity: {
            user: {
              userId: authenticatedUser.userId,
              sessionId: authenticatedUser.sessionId,
              email: authenticatedUser.email,
              globalRole: authenticatedUser.role,
            },
            tenant: authenticatedUser.activeTenantId,
          },

          runtime: {
            locale: context.locale,
            timezone: context.timezone,
            session: {
              id: authenticatedUser.sessionId,
            },
          },

          resources: {
            listingId: input.listingId,
            bookingId: input.bookingId,
            reviewId: input.reviewId,
          },
        });

        const chatUseCase = container.resolve<ChatUseCase>(
          WISDOM_TOKENS.chatUseCase
        );

        const result = await chatUseCase.execute(aiRequest);

        return result;
      } catch (error: any) {
        console.error(
          "❌ CHAT RESOLVER ERROR:",
          error?.message || error
        );

        console.error(
          "❌ CHAT RESOLVER STACK:",
          error?.stack
        );

        return {
          success: false,
          summary: `Error: ${
            error?.message || "Unknown error"
          }. Please try again.`,
          artifacts: [],
        };
      }
    },
  },
};