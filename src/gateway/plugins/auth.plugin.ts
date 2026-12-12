//src/gateway/plugins/auth.plugin.ts
import { GraphQLError, parse } from "graphql";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import {
  Role,
  normalizeRole,
  hasMinRole,
} from "@/core/shared/domain/role";

import {
  getOperationAuthRequirements,
} from "@/gateway/auth/operationMap";

interface GatewayUser {
  userId: string;
  sessionId: string;
  type: "access";
  email?: string;
  role: Role;
  tenantId?: string | null;
}

interface GatewaySession {
  id: string;
  userId: string;
  revoked?: boolean;
  revokedAt?: Date | null;
  status: string;
  expiresAt?: Date | null;
  activeTenantId?: string | null;
}

const validRoles = new Set<string>([
  ...Object.values(Role),
  "USER",
  "MEMBER",
  "TENANT_ADMIN",
]);
export function createAuthPlugin() {
  return {
    async requestDidStart(requestContext: any) {
      const { request, contextValue } = requestContext;

      // 1. Resolve authentication requirements from actual GraphQL root fields.
      const query = request.query;

      if (!query || !query.trim()) {
        throw new GraphQLError("Missing GraphQL query", {
          extensions: { code: "BAD_REQUEST" },
        });
      }

      let authRequirements;

      try {
        const document = parse(query);

        authRequirements = getOperationAuthRequirements(
          document,
          request.operationName
        );
      } catch {
        throw new GraphQLError(
          "Invalid or unresolved GraphQL operation",
          {
            extensions: { code: "BAD_REQUEST" },
          }
        );
      }

      // 2. Validate identity and session.
      // Public operations must remain available if optional authentication fails.
      let user: GatewayUser | null = null;

      try {
        user = await validateGatewayUser(
          contextValue?.authorization
        );
      } catch {
        user = null;
      }

      (contextValue as any).user = user;

      if (user?.tenantId) {
        (contextValue as any).tenantId = user.tenantId;
      }

      // 3. Enforce authentication and role requirements.
      for (const authMatch of authRequirements) {
        const authReq = authMatch.requirement;

        if (authReq.authenticated && !user) {
          throw new GraphQLError("Unauthenticated", {
            extensions: { code: "UNAUTHENTICATED" },
          });
        }

        if (authReq.minRole && user) {
          if (!hasMinRole(user.role, authReq.minRole)) {
            throw new GraphQLError("Forbidden", {
              extensions: { code: "FORBIDDEN" },
            });
          }
        }
      }

      return {};
    },
  };
}

async function validateGatewayUser(
  authHeader: string | undefined
): Promise<GatewayUser | null> {
  if (!authHeader?.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.slice(7).trim();

  if (!token) {
    return null;
  }

  try {
    const secret = process.env.ACCESS_TOKEN_SECRET;

    if (!secret) {
      return null;
    }

    // Match the Auth subgraph JwtService configuration.
    const payload = jwt.verify(token, secret, {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload & {
      type?: string;
      sessionId?: string;
      role?: string;
      email?: string;
    };

    if (
      payload.type !== "access" ||
      typeof payload.sub !== "string" ||
      !payload.sub.trim() ||
      typeof payload.sessionId !== "string" ||
      !payload.sessionId.trim()
    ) {
      return null;
    }

    const SessionModel = mongoose.model("Session");

    const session = (await SessionModel.findOne({
      id: payload.sessionId,
      userId: payload.sub,
      revoked: false,
      status: "ACTIVE",
      expiresAt: { $gt: new Date() },
    }).lean()) as unknown as GatewaySession | null;

    if (
      !session ||
      session.id !== payload.sessionId ||
      session.userId !== payload.sub ||
      session.revoked === true ||
      !!session.revokedAt ||
      session.status !== "ACTIVE" ||
      !session.expiresAt ||
      new Date(session.expiresAt).getTime() <= Date.now()
    ) {
      return null;
    }

if (
  typeof payload.role !== "string" ||
  !payload.role.trim()
) {
  return null;
}

const normalizedRoleValue = payload.role.trim().toUpperCase();

if (!validRoles.has(normalizedRoleValue)) {
  return null;
}

const normalizedRole = normalizeRole(normalizedRoleValue);

    return {
      userId: payload.sub,
      sessionId: payload.sessionId,
      type: "access",
      email: payload.email,
      role: normalizedRole,
      tenantId: session.activeTenantId ?? null,
    };
  } catch {
    return null;
  }
}
