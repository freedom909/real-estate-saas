
import "reflect-metadata";

import { Request, Response, NextFunction } from "express";
import { injectable, inject } from "tsyringe";

import { UnauthorizedError } from "../../../infrastructure/utils/errors";
import Blacklist from "../../../security/blacklist/blacklist";

import { TOKENS_AUTH } from "@/modules/tokens/auth.tokens";
import { TOKENS_SECURITY } from "@/modules/tokens/security.tokens";

import SessionRepository from "../infrastructure/repos/session.repo";
import { JwtService } from "../infrastructure/services/jwt.service";

@injectable()
export class AuthGuard {
  constructor(
    @inject(TOKENS_AUTH.services.jwtService)
    private jwtService: JwtService,

    @inject(TOKENS_AUTH.repos.sessionRepo)
    private sessionRepo: SessionRepository,

    @inject(TOKENS_SECURITY.services.blacklist)
    private blacklist: Blacklist
  ) {}

  /**
   * Validate Authorization header, access token,
   * blacklist status and active business session.
   *
   * Shared by HTTP and WebSocket authentication.
   */
  public async validateAuthorizationHeader(
    authHeader: string | undefined
  ): Promise<{ userId: string; sessionId: string,email?:string,role?:string,activeTenantId: string | null}> {

    // 1. Extract Bearer token.
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedError("No authorization header");
    }

    const token = authHeader.slice(7).trim();

    if (!token) {
      throw new UnauthorizedError("Invalid authorization token");
    }

    // 2. Verify JWT signature and expiration.
    let payload;

    try {
      payload = this.jwtService.verify(token);
    } catch {
      throw new UnauthorizedError("Invalid or expired token");
    }

    // 3. Validate token type.
    if (payload.type !== "access") {
      throw new UnauthorizedError("Invalid token type");
    }

    // 4. Validate required identity fields.
    if (!payload.sub) {
      throw new UnauthorizedError("Missing user ID");
    }

    if (!payload.sessionId) {
      throw new UnauthorizedError("Missing session ID");
    }

    // 5. Check token blacklist.
    if (payload.jti) {
      const blacklisted = await this.blacklist.isBlacklisted(
        payload.jti
      );

      if (blacklisted) {
        throw new UnauthorizedError("Token blacklisted");
      }
    }

    // 6. Find the active business session.
    const session = await this.sessionRepo.findActiveBySessionId(
      payload.sessionId,
      payload.sub
    );

    if (!session) {
      throw new UnauthorizedError("Session invalid or revoked");
    }

    // 7. Additional consistency checks.
    if (
      session.userId !== payload.sub ||
      session.id !== payload.sessionId ||
      session.revoked === true ||
      session.revokedAt ||
      session.status !== "ACTIVE" ||
      !session.expiresAt ||
      new Date(session.expiresAt).getTime() <= Date.now()
    ) {
      throw new UnauthorizedError("Session invalid or revoked");
    }

    return {
      userId: payload.sub,
      sessionId: payload.sessionId,
      email:payload.email,
      role:payload.role,
      activeTenantId: session.activeTenantId ?? null,
    };
  }

  /**
   * Validate Express request.
   * Delegates to the shared authentication logic.
   */
  public async validate(
    req: Request
  ): Promise<{ userId: string; sessionId: string,email?:string,role?:string,activeTenantId: string | null}> {
    return this.validateAuthorizationHeader(
      req.headers.authorization
    );
  }

  /**
   * Express middleware.
   * Uses the same validation logic as WebSocket.
   */
  public middleware() {
    return async (
      req: Request,
      res: Response,
      next: NextFunction
    ) => {
      try {
        const user = await this.validate(req);

        req.user = {
          userId: user.userId,
          sessionId: user.sessionId,     
          tenantId:user.activeTenantId??null,
          type: "access",
        };

        next();
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          res.status(401).json({
            error: err.message,
          });
          return;
        }

        next(err);
      }
    };
  }
}
