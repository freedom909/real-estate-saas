//src/__tests__/unit/wisdom/resolvers.auth.test.ts

import "reflect-metadata"
import { container } from "tsyringe";
import { resolvers } from "@/wisdom/resolvers/resolvers";
import { AuthGuard } from "@/subgraphs/auth/guards/auth.guard";
import { AIRequestFactory } from "@/wisdom/resolvers/aiRequest.factory";
import { WISDOM_TOKENS } from "@/wisdom/container/tokens/wisdom.tokens";
import { UnauthorizedError } from "@/infrastructure/utils/errors";

describe("Wisdom chat authentication", () => {
  const validate = jest.fn();
  const create = jest.fn();
  const execute = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    jest.spyOn(container, "resolve").mockImplementation(
      ((token: any) => {
        if (token === AuthGuard) {
          return { validate };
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

  it("rejects anonymous users before creating an AI request", async () => {
    validate.mockRejectedValue(
      new UnauthorizedError("No authorization header")
    );

    const context = {
      req: {
        headers: {},
      },
      user: null,
      tenant: null,
    };

    await expect(
      resolvers.Mutation.chat(
        null,
        { input: { message: "Hello" } },
        context
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });

    expect(create).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it("allows a valid logged-in user to execute AI chat", async () => {
    validate.mockResolvedValue({
      userId: "user-001",
      sessionId: "session-001",
      email: "test@example.com",
      role: "CUSTOMER",
      activeTenantId: "tenant-001",
    });

    const aiRequest = {
      message: "Hello",
    };

    const expectedResponse = {
      success: true,
      summary: "Hello!",
      artifacts: [],
    };

    create.mockReturnValue(aiRequest);
    execute.mockResolvedValue(expectedResponse);

    const context = {
      req: {
        headers: {
          authorization: "Bearer valid-access-token",
        },
      },
      user: null,
    };

    const result = await resolvers.Mutation.chat(
      null,
      { input: { message: "Hello" } },
      context
    );

    expect(validate).toHaveBeenCalledWith(context.req);

    expect(create).toHaveBeenCalledWith(
      "web",
      expect.objectContaining({
        message: "Hello",
        identity: expect.objectContaining({
          user: expect.objectContaining({
            userId: "user-001",
            sessionId: "session-001",
            email: "test@example.com",
            globalRole: "CUSTOMER",           
          }),
          tenant: "tenant-001",
        }),
        runtime: expect.objectContaining({
          session: {
            id: "session-001",
          },
        }),
      })
    );

    expect(execute).toHaveBeenCalledWith(aiRequest);
    expect(result).toEqual(expectedResponse);
  });
});