import { container } from "tsyringe";
import { GraphQLError } from "graphql";

import { SpeechRecognizer } from "./domain/services/speech.recognizer";
import { SpeechSynthesizer } from "./domain/services/speech.synthesizer";
import { ChatUseCase } from "../wisdom/application/usecases/chat.use-case";
import { AIRequestFactory } from "../wisdom/resolvers/aiRequest.factory";
import { WISDOM_TOKENS } from "../wisdom/container/tokens/wisdom.tokens";

import { AuthGuard } from "@/subgraphs/auth/guards/auth.guard";
import { UnauthorizedError } from "@/infrastructure/utils/errors";

async function requireAuthenticatedUser(context: any) {
  try {
    const authGuard = container.resolve(AuthGuard);
    return await authGuard.validate(context.req);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw new GraphQLError("Authentication required", {
        extensions: {
          code: "UNAUTHENTICATED",
        },
      });
    }

    throw error;
  }
}

export const voiceResolvers = {
  Mutation: {
    textToSpeech: async (_, { input }, context) => {
      await requireAuthenticatedUser(context);

      try {
        const synthesizer = container.resolve(SpeechSynthesizer);

        const audioBuffer = await synthesizer.synthesize(
          input.text,
          input.language || "ja",
          input.voice
        );

        return {
          success: true,
          audio: audioBuffer.toString("base64"),
          format: "mp3",
        };
      } catch (error) {
        console.error("❌ TEXT_TO_SPEECH ERROR:", error);

        return {
          success: false,
          audio: null,
          format: "mp3",
        };
      }
    },

    speechToText: async (_, { input }, context) => {
      await requireAuthenticatedUser(context);

      try {
        const recognizer = container.resolve(SpeechRecognizer);
        const audioBuffer = Buffer.from(input.audio, "base64");

        const text = await recognizer.recognize(
          audioBuffer,
          input.language || "ja"
        );

        return {
          success: true,
          audio: text,
          format: "text",
        };
      } catch (error) {
        console.error("❌ SPEECH_TO_TEXT ERROR:", error);

        return {
          success: false,
          audio: null,
          format: "text",
        };
      }
    },

    voiceChat: async (_, { input }, context) => {
      const user = await requireAuthenticatedUser(context);

      try {
        const recognizer = container.resolve(SpeechRecognizer);
        const synthesizer = container.resolve(SpeechSynthesizer);

        const audioBuffer = Buffer.from(input.audio, "base64");

        const transcript = await recognizer.recognize(
          audioBuffer,
          input.language || "ja"
        );

        const factory = container.resolve(AIRequestFactory);

        const aiRequest = factory.create("voice", {
          transcript,
          identity: {
            user: {
              userId: user.userId,
              sessionId: user.sessionId,
              email: user.email,
              globalRole: user.role,
            },
            tenant: user.activeTenantId ?? null,
          },
          runtime: {
            locale: input.language || "ja",
            timezone:
              context.timezone ??
              Intl.DateTimeFormat().resolvedOptions().timeZone,
            session: {
              id: user.sessionId,
            },
          },
          resources: {},
        });

        const chatUseCase = container.resolve<ChatUseCase>(
          WISDOM_TOKENS.chatUseCase
        );

        const result = await chatUseCase.execute(aiRequest);

        const responseAudio = await synthesizer.synthesize(
          result.summary,
          input.language || "ja",
          input.voice
        );

        return {
          success: true,
          transcript,
          response: result.summary,
          audio: responseAudio.toString("base64"),
        };
      } catch (error) {
        console.error("❌ VOICE_CHAT ERROR:", error);

        return {
          success: false,
          transcript: null,
          response: "エラーが発生しました。もう一度お試しください。",
          audio: null,
        };
      }
    },
  },
};