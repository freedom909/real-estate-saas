
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import { Role } from "@/core/shared/domain/role";
import { createAuthPlugin } from "@/gateway/plugins/auth.plugin";

jest.mock("jsonwebtoken", () => ({
  __esModule: true,
  default: {
    decode: jest.fn(),
    verify: jest.fn(),
  },
}));

jest.mock("mongoose", () => ({
  __esModule: true,
  default: {
    model: jest.fn(),
  },
}));

describe("Gateway Auth Plugin", () => {
  const originalAccessTokenSecret = process.env.ACCESS_TOKEN_SECRET;

beforeAll(() => {
  process.env.ACCESS_TOKEN_SECRET = "test-secret";
});

afterAll(() => {
  if (originalAccessTokenSecret === undefined) {
    delete process.env.ACCESS_TOKEN_SECRET;
  } else {
    process.env.ACCESS_TOKEN_SECRET = originalAccessTokenSecret;
  }
});
  const plugin = createAuthPlugin();

  const createRequestContext = (
    query: string,
    operationName?: string,
    authorization?: string
  ) => ({
    request: {
      query,
      operationName,
    },
    contextValue: {
      authorization,
    },
  });

  const runPlugin = async (
    query: string,
    operationName?: string,
    authorization?: string
  ) => {
    return plugin.requestDidStart(
      createRequestContext(query, operationName, authorization)
    );
  };

  const validSession = () => ({
    id: "test-session",
    userId: "test-user",
    revoked: false,
    revokedAt: null,
    status: "ACTIVE",
    expiresAt: new Date(Date.now() + 60_000),
    activeTenantId: null,
  });

  const mockSession = (
    session: Record<string, any> | null = validSession()
  ) => {
    const findOne = jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(session),
    });

    jest.mocked(mongoose.model).mockReturnValue({
      findOne,
    } as any);

    return findOne;
  };

  beforeEach(() => {
    jest.clearAllMocks();

    jest.mocked(jwt.decode).mockReturnValue({
      header: { alg: "HS256" },
      payload: {},
      signature: "",
    } as any);

    jest.mocked(jwt.verify).mockReturnValue({
      sub: "test-user",
      sessionId: "test-session",
      type: "access",
      role: Role.CUSTOMER,
    } as any);

    mockSession();
  });

  // ==========================================
  // Original Patch A tests: 9
  // ==========================================

  it("should reject unauthenticated ConfirmBooking mutation", async () => {
    await expect(
      runPlugin(
        `mutation ConfirmBooking {
          confirmBooking
        }`,
        "ConfirmBooking"
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });
  });

  it("should allow public OAuthLogin mutation without authentication", async () => {
    await expect(
      runPlugin(
        `mutation OAuthLogin {
          oauthLogin
        }`,
        "OAuthLogin"
      )
    ).resolves.toBeDefined();
  });

  it("should reject an alias of a protected root field", async () => {
    await expect(
      runPlugin(
        `mutation ConfirmBooking {
          result: confirmBooking
        }`,
        "ConfirmBooking"
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });
  });

  it("should reject when one of multiple root fields requires authentication", async () => {
    await expect(
      runPlugin(
        `mutation MixedOperation {
          oauthLogin
          confirmBooking
        }`,
        "MixedOperation"
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "UNAUTHENTICATED",
      },
    });
  });

  it("should allow multiple public root fields", async () => {
    await expect(
      runPlugin(
        `mutation PublicOperations {
          oauthLogin
          refreshToken
        }`,
        "PublicOperations"
      )
    ).resolves.toBeDefined();
  });

  it("should reject multiple operations when operationName is missing", async () => {
    await expect(
      runPlugin(
        `query FirstOperation {
          reviewsByListing
        }

        query SecondOperation {
          booking
        }`
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "BAD_REQUEST",
      },
    });
  });

  it("should reject invalid GraphQL documents", async () => {
    await expect(
      runPlugin(
        `mutation ConfirmBooking {
          confirmBooking(
        }`,
        "ConfirmBooking"
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "BAD_REQUEST",
      },
    });
  });

  it("should reject users whose role is below the required minimum", async () => {
    jest.mocked(jwt.verify).mockReturnValue({
      sub: "guest-user",
      sessionId: "test-session",
      type: "access",
      role: Role.GUEST,
    } as any);

    mockSession({
      ...validSession(),
      userId: "guest-user",
    });

    await expect(
      runPlugin(
        `mutation ConfirmBooking {
          confirmBooking
        }`,
        "ConfirmBooking",
        "Bearer test-token"
      )
    ).rejects.toMatchObject({
      extensions: {
        code: "FORBIDDEN",
      },
    });
  });

  it("should allow an authenticated customer to pass the customer role check", async () => {
    await expect(
      runPlugin(
        `mutation ConfirmBooking {
          confirmBooking
        }`,
        "ConfirmBooking",
        "Bearer test-token"
      )
    ).resolves.toBeDefined();
  });

it.each([
  ["USER", Role.CUSTOMER],
  ["MEMBER", Role.CUSTOMER],
  ["TENANT_ADMIN", Role.ADMIN],
])("normalizes legacy role %s", async (legacyRole, expectedRole) => {
  const context = createRequestContext(
    `mutation ConfirmBooking { confirmBooking }`,
    "ConfirmBooking",
    "Bearer test-token"
  );

  jest.mocked(jwt.verify).mockReturnValue({
    sub: "test-user",
    sessionId: "test-session",
    type: "access",
    role: legacyRole,
  } as any);

  await plugin.requestDidStart(context);

  expect((context.contextValue as any).user.role).toBe(
    expectedRole
  );
});


it("rejects a token with an unknown role", async () => {
  jest.mocked(jwt.verify).mockReturnValue({
    sub: "test-user",
    sessionId: "test-session",
    type: "access",
    role: "SUPER_USER",
  } as any);

  await expect(
    runPlugin(
      `mutation ConfirmBooking {
        confirmBooking
      }`,
      "ConfirmBooking",
      "Bearer test-token"
    )
  ).rejects.toMatchObject({
    extensions: {
      code: "UNAUTHENTICATED",
    },
  });
});

  // ==========================================
  // Patch B tests: Session validation
  // ==========================================

  it("rejects a refresh token on a protected operation", async () => {
    jest.mocked(jwt.verify).mockReturnValue({
      sub: "test-user",
      sessionId: "test-session",
      type: "refresh",
      role: Role.CUSTOMER,
    } as any);

    await expect(
      runPlugin(
        `mutation ConfirmBooking { confirmBooking }`,
        "ConfirmBooking",
        "Bearer test-token"
      )
    ).rejects.toMatchObject({
      extensions: { code: "UNAUTHENTICATED" },
    });
  });

  it("rejects a token without sessionId", async () => {
    jest.mocked(jwt.verify).mockReturnValue({
      sub: "test-user",
      type: "access",
      role: Role.CUSTOMER,
    } as any);

    await expect(
      runPlugin(
        `mutation ConfirmBooking { confirmBooking }`,
        "ConfirmBooking",
        "Bearer test-token"
      )
    ).rejects.toMatchObject({
      extensions: { code: "UNAUTHENTICATED" },
    });
  });

  it("rejects when the session does not exist", async () => {
    mockSession(null);

    await expect(
      runPlugin(
        `mutation ConfirmBooking { confirmBooking }`,
        "ConfirmBooking",
        "Bearer test-token"
      )
    ).rejects.toMatchObject({
      extensions: { code: "UNAUTHENTICATED" },
    });
  });

  it("rejects a revoked session", async () => {
    mockSession({
      ...validSession(),
      revoked: true,
    });

    await expect(
      runPlugin(
        `mutation ConfirmBooking { confirmBooking }`,
        "ConfirmBooking",
        "Bearer test-token"
      )
    ).rejects.toMatchObject({
      extensions: { code: "UNAUTHENTICATED" },
    });
  });

  it("rejects an expired session", async () => {
    mockSession({
      ...validSession(),
      expiresAt: new Date(Date.now() - 60_000),
    });

    await expect(
      runPlugin(
        `mutation ConfirmBooking { confirmBooking }`,
        "ConfirmBooking",
        "Bearer test-token"
      )
    ).rejects.toMatchObject({
      extensions: { code: "UNAUTHENTICATED" },
    });
  });

  it("does not block public OAuth when session lookup fails", async () => {
    jest.mocked(mongoose.model).mockImplementation(() => {
      throw new Error("Database unavailable");
    });

    await expect(
      runPlugin(
        `mutation OAuthLogin { oauthLogin }`,
        "OAuthLogin",
        "Bearer test-token"
      )
    ).resolves.toBeDefined();
  });


it("injects activeTenantId from a valid session", async () => {
  const context = createRequestContext(
    `mutation ConfirmBooking { confirmBooking }`,
    "ConfirmBooking",
    "Bearer test-token"
  );

  const findOne = mockSession({
    ...validSession(),
    activeTenantId: "tenant-123",
  });

  await plugin.requestDidStart(context);

  // Verify the Session lookup conditions.
  expect(findOne).toHaveBeenCalledWith(
    expect.objectContaining({
      id: "test-session",
      userId: "test-user",
      revoked: false,
      status: "ACTIVE",
      expiresAt: expect.objectContaining({
        $gt: expect.any(Date),
      }),
    })
  );

  // activeTenantId must come from the database, not the JWT query filter.
  expect(findOne.mock.calls[0][0]).not.toHaveProperty(
    "activeTenantId"
  );

  // Verify the tenant is injected into Gateway context and user.
  expect((context.contextValue as any).tenantId).toBe(
    "tenant-123"
  );

  expect((context.contextValue as any).user.tenantId).toBe(
    "tenant-123"
  );
});

});
