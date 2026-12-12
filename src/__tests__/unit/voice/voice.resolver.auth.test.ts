import "reflect-metadata";

import { container } from "tsyringe";
import { voiceResolvers } from "@/voice/resolver";

import { AuthGuard } from "@/subgraphs/auth/guards/auth.guard";
import { UnauthorizedError } from "@/infrastructure/utils/errors";
import { SpeechRecognizer } from "@/voice/domain/services/speech.recognizer";
import { SpeechSynthesizer } from "@/voice/domain/services/speech.synthesizer";
import { AIRequestFactory } from "@/wisdom/resolvers/aiRequest.factory";
import { WISDOM_TOKENS } from "@/wisdom/container/tokens/wisdom.tokens";

describe("Voice Resolver authentication", () => {
  const validate = jest.fn();
  const recognize = jest.fn();
  const synthesize = jest.fn();
  const create = jest.fn();
  const execute = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    jest.spyOn(container, "resolve").mockImplementation(
      ((token: any) => {
        if (token === AuthGuard) {
          return { validate };
        }

        if (token === SpeechRecognizer) {
          return { recognize };
        }

        if (token === SpeechSynthesizer) {
          return { synthesize };
        }

        if (token === AIRequestFactory) {
          return { create };
        }

        if (token === WISDOM_TOKENS.chatUseCase) {
          return { execute };
        }

        throw new Error(`Unexpected dependency: ${String(token)}`);
      }) as any
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const anonymousContext = {
    req: {
      headers: {},
    },
  };

  it("rejects anonymous textToSpeech requests before resolving business dependencies", async () => {
    validate.mockRejectedValue(
      new UnauthorizedError("No authorization header")
    );

    await expect(
      voiceResolvers.Mutation.textToSpeech(
        null,
        { input: { text: "Hello", language: "en" } },
        anonymousContext
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });

    expect(container.resolve).toHaveBeenCalledTimes(1);
    expect(container.resolve).toHaveBeenCalledWith(AuthGuard);
    expect(synthesize).not.toHaveBeenCalled();
  });

  it("rejects anonymous speechToText requests before resolving business dependencies", async () => {
    validate.mockRejectedValue(
      new UnauthorizedError("No authorization header")
    );

    await expect(
      voiceResolvers.Mutation.speechToText(
        null,
        { input: { audio: "YXVkaW8=", language: "en" } },
        anonymousContext
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });

    expect(container.resolve).toHaveBeenCalledTimes(1);
    expect(container.resolve).toHaveBeenCalledWith(AuthGuard);
    expect(recognize).not.toHaveBeenCalled();
  });

  it("rejects anonymous voiceChat requests before resolving AI dependencies", async () => {
    validate.mockRejectedValue(
      new UnauthorizedError("No authorization header")
    );

    await expect(
      voiceResolvers.Mutation.voiceChat(
        null,
        { input: { audio: "YXVkaW8=", language: "en" } },
        anonymousContext
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });

    expect(container.resolve).toHaveBeenCalledTimes(1);
    expect(container.resolve).toHaveBeenCalledWith(AuthGuard);

    expect(recognize).not.toHaveBeenCalled();
    expect(synthesize).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it("passes authenticated identity and session to Wisdom", async () => {
    const user = {
      userId: "user-001",
      sessionId: "session-001",
      email: "test@example.com",
      role: "CUSTOMER",
      activeTenantId: "tenant-001",
    };

    validate.mockResolvedValue(user);
    recognize.mockResolvedValue("Hello");
    synthesize.mockResolvedValue(Buffer.from("audio"));

    const aiRequest = {
      id: "ai-request-001",
    };

    create.mockReturnValue(aiRequest);
    execute.mockResolvedValue({
      summary: "Hello! How can I help?",
    });

    const context = {
      req: {
        headers: {
          authorization: "Bearer valid-access-token",
        },
      },
      timezone: "Asia/Tokyo",
    };

    const result = await voiceResolvers.Mutation.voiceChat(
      null,
      {
        input: {
          audio: Buffer.from("audio").toString("base64"),
          language: "en",
        },
      },
      context
    );

    expect(validate).toHaveBeenCalledWith(context.req);

    expect(create).toHaveBeenCalledWith(
      "voice",
      expect.objectContaining({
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
        runtime: expect.objectContaining({
          locale: "en",
          timezone: "Asia/Tokyo",
          session: {
            id: "session-001",
          },
        }),
      })
    );

    expect(execute).toHaveBeenCalledWith(aiRequest);

    expect(synthesize).toHaveBeenCalledWith(
      "Hello! How can I help?",
      "en",
      undefined
    );

    expect(result).toEqual({
      success: true,
      transcript: "Hello",
      response: "Hello! How can I help?",
      audio: Buffer.from("audio").toString("base64"),
    });
  });
});
