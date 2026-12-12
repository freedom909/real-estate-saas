
import "reflect-metadata";

import { describe, it, expect, beforeEach, jest } from "@jest/globals";

function createMockReq(headers: Record<string, string> = {}) {
  return {
    headers: {
      authorization: undefined,
      ...headers,
    },
  };
}

function createMockRes() {
  const res: any = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };

  return res;
}

function createMockNext() {
  return jest.fn();
}

describe("AuthGuard", () => {
  let authGuard: any;
  let mockJwtService: any;
  let mockSessionRepo: any;
  let mockBlacklist: any;

  const validPayload = {
    sub: "user-1",
    sessionId: "sess-1",
    type: "access",
    jti: "jti-1",
  };

  const createActiveSession = (overrides: Record<string, any> = {}) => ({
    id: "sess-1",
    userId: "user-1",
    revoked: false,
    revokedAt: null,
    status: "ACTIVE",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockJwtService = {
      verify: jest.fn(),
    };

    mockSessionRepo = {
      findActiveBySessionId: jest.fn(),
    };

    mockBlacklist = {
      isBlacklisted: jest.fn(),
    };

    const { AuthGuard } = require("@/subgraphs/auth/guards/auth.guard");

    authGuard = new AuthGuard(
      mockJwtService,
      mockSessionRepo,
      mockBlacklist
    );
  });

  describe("validate", () => {
    it("should return userId and sessionId for valid token and active session", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(
          createActiveSession({
    activeTenantId: "tenant-001",
  })
      );

      const req = createMockReq({
        authorization: "Bearer valid-token",
      });

      const result = await authGuard.validate(req);

      expect(result).toEqual({
        userId: "user-1",
        sessionId: "sess-1",
        activeTenantId: "tenant-001",
      });

      expect(mockSessionRepo.findActiveBySessionId).toHaveBeenCalledWith(
        "sess-1",
        "user-1"
      );
    });

    it("should reject missing authorization header", async () => {
      const req = createMockReq();

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("No authorization header");
    });

    it("should reject non-Bearer authorization header", async () => {
      const req = createMockReq({
        authorization: "Basic abc123",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("No authorization header");
    });

    it("should reject empty Bearer token", async () => {
      const req = createMockReq({
        authorization: "Bearer   ",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Invalid authorization token");
    });

    it("should reject invalid JWT", async () => {
      mockJwtService.verify.mockImplementation(() => {
        throw new Error("jwt invalid");
      });

      const req = createMockReq({
        authorization: "Bearer invalid-token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Invalid or expired token");
    });

    it("should reject refresh token", async () => {
      mockJwtService.verify.mockReturnValue({
        ...validPayload,
        type: "refresh",
      });

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Invalid token type");
    });

    it("should reject missing user ID", async () => {
      mockJwtService.verify.mockReturnValue({
        ...validPayload,
        sub: "",
      });

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Missing user ID");
    });

    it("should reject missing session ID", async () => {
      mockJwtService.verify.mockReturnValue({
        ...validPayload,
        sessionId: "",
      });

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Missing session ID");
    });

    it("should reject blacklisted token", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(true);

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Token blacklisted");

      expect(
        mockSessionRepo.findActiveBySessionId
      ).not.toHaveBeenCalled();
    });

    it("should reject session not found", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(null);

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Session invalid or revoked");
    });

    it("should reject session belonging to another user", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(
        createActiveSession({
          userId: "another-user",
        })
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Session invalid or revoked");
    });

    it("should reject mismatched session ID", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(
        createActiveSession({
          id: "another-session",
        })
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Session invalid or revoked");
    });

    it("should reject revoked session", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(
        createActiveSession({
          revoked: true,
          revokedAt: new Date(),
          status: "REVOKED",
        })
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Session invalid or revoked");
    });

    it("should reject expired session", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(
        createActiveSession({
          expiresAt: new Date(Date.now() - 1000),
        })
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Session invalid or revoked");
    });

    it("should reject session without expiration date", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(
        createActiveSession({
          expiresAt: null,
        })
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Session invalid or revoked");
    });

    it("should propagate blacklist infrastructure errors", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockRejectedValue(
        new Error("Redis unavailable")
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("Redis unavailable");
    });

    it("should propagate session repository infrastructure errors", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockRejectedValue(
        new Error("MongoDB unavailable")
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      await expect(
        authGuard.validate(req)
      ).rejects.toThrow("MongoDB unavailable");
    });
  });

  describe("middleware", () => {
    it("should attach authenticated user and call next", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(
        createActiveSession()
      );

      const req = createMockReq({
        authorization: "Bearer valid-token",
      });

      const res = createMockRes();
      const next = createMockNext();

      const middleware = authGuard.middleware();

      await middleware(req, res, next);

      expect((req as any).user).toEqual({
        userId: "user-1",
        sessionId: "sess-1",
        tenantId: null,
        type: "access",
      });

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith();
      expect(res.status).not.toHaveBeenCalled();
    });

    it("should return 401 for missing authorization header", async () => {
      const req = createMockReq();

      const res = createMockRes();
      const next = createMockNext();

      await authGuard.middleware()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);

      expect(res.json).toHaveBeenCalledWith({
        error: "No authorization header",
      });

      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 for invalid JWT", async () => {
      mockJwtService.verify.mockImplementation(() => {
        throw new Error("jwt invalid");
      });

      const req = createMockReq({
        authorization: "Bearer invalid-token",
      });

      const res = createMockRes();
      const next = createMockNext();

      await authGuard.middleware()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);

      expect(res.json).toHaveBeenCalledWith({
        error: "Invalid or expired token",
      });

      expect(next).not.toHaveBeenCalled();
    });

    it("should return 401 for invalid session", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockResolvedValue(null);

      const req = createMockReq({
        authorization: "Bearer token",
      });

      const res = createMockRes();
      const next = createMockNext();

      await authGuard.middleware()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);

      expect(res.json).toHaveBeenCalledWith({
        error: "Session invalid or revoked",
      });

      expect(next).not.toHaveBeenCalled();
    });

    it("should pass Redis infrastructure errors to next", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockRejectedValue(
        new Error("Redis unavailable")
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      const res = createMockRes();
      const next = createMockNext();

      await authGuard.middleware()(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Redis unavailable",
        })
      );

      expect(res.status).not.toHaveBeenCalled();
    });

    it("should pass MongoDB infrastructure errors to next", async () => {
      mockJwtService.verify.mockReturnValue(validPayload);

      mockBlacklist.isBlacklisted.mockResolvedValue(false);

      mockSessionRepo.findActiveBySessionId.mockRejectedValue(
        new Error("MongoDB unavailable")
      );

      const req = createMockReq({
        authorization: "Bearer token",
      });

      const res = createMockRes();
      const next = createMockNext();

      await authGuard.middleware()(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "MongoDB unavailable",
        })
      );

      expect(res.status).not.toHaveBeenCalled();
    });
  });
});
