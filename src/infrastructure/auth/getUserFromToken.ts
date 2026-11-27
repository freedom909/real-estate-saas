// src/infrastructure/auth/getUserFromToken.ts

import { GraphQLError } from "graphql";
import jwt from "jsonwebtoken";
import logger from "../utils/logger";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface TokenRequest {
  headers?: {
    authorization?: string;
    cookie?: string;
  };
}

export interface AuthenticatedTokenPayload {
  userId: string;
  sessionId?: string;
  tenantId?: string | null;
  email?: string;
  role?: string;
  type?: string;

  iss?: string;
  sub?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  jti?: string;
}

async function getUserFromToken(
  reqOrToken: string | TokenRequest,
): Promise<AuthenticatedTokenPayload | null> {
  const secret =
    process.env.ACCESS_TOKEN_SECRET ||
    process.env.JWT_SECRET;

  const publicKey = process.env.JWT_PUBLIC_KEY;

  let token: string | undefined;

  // Extract token from a string or Authorization header.
  if (typeof reqOrToken === "string") {
    token = reqOrToken.startsWith("Bearer ")
      ? reqOrToken.slice(7)
      : reqOrToken;
  } else {
    const authHeader = reqOrToken?.headers?.authorization || "";

    if (authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7);
    }
  }

  // Preserve anonymous request behavior.
  if (!token) {
    return null;
  }

  try {
    // Decode only to select the verification algorithm.
    // This does NOT authenticate the token.
    const decodedHeader = jwt.decode(token, {
      complete: true,
    });

    if (!decodedHeader || typeof decodedHeader === "string") {
      throw new Error("Invalid JWT structure");
    }

    const alg = decodedHeader.header.alg;

    let verifyKey: string | Buffer;
    let allowedAlgorithms: jwt.Algorithm[];

    if (alg === "RS256") {
      if (!publicKey) {
        throw new Error(
          "JWT_PUBLIC_KEY is required for RS256 tokens",
        );
      }

      if (publicKey.includes("BEGIN PUBLIC KEY")) {
        verifyKey = publicKey;
      } else {
        const projectRoot = path.resolve(
          __dirname,
          "../../../",
        );

        const absoluteKeyPath = path.isAbsolute(publicKey)
          ? publicKey
          : path.resolve(projectRoot, publicKey);

        if (!fs.existsSync(absoluteKeyPath)) {
          throw new Error(
            `JWT public key file not found: ${absoluteKeyPath}`,
          );
        }

        verifyKey = fs.readFileSync(
          absoluteKeyPath,
          "utf8",
        );
      }

      allowedAlgorithms = ["RS256"];
    } else if (alg === "HS256") {
      if (!secret) {
        throw new Error(
          "ACCESS_TOKEN_SECRET or JWT_SECRET is required for HS256 tokens",
        );
      }

      verifyKey = secret;
      allowedAlgorithms = ["HS256"];
    } else {
      throw new Error(
        `Unsupported JWT algorithm: ${String(alg)}`,
      );
    }

    const decoded = jwt.verify(token, verifyKey, {
      clockTolerance: 300,
      algorithms: allowedAlgorithms,
    }) as jwt.JwtPayload;

    const userId =
      decoded.userId ||
      decoded.id ||
      decoded.sub;

    if (!userId) {
      throw new GraphQLError(
        "Invalid token format: missing userId",
        {
          extensions: {
            code: "INVALID_TOKEN",
          },
        },
      );
    }

    logger.info("User extracted from token", {
      userId,
      email: decoded.email || "not provided",
      role: decoded.role,
    });

    return {
      ...decoded,
      userId: String(userId),
    } as AuthenticatedTokenPayload;
  } catch (error: unknown) {
    if (error instanceof GraphQLError) {
      throw error;
    }

    const message =
      error instanceof Error
        ? error.message
        : "Unknown JWT verification error";

    console.error(
      "[Auth Error] Token verification failed:",
      message,
    );

    throw new GraphQLError(
      "Authentication required: " + message,
      {
        extensions: {
          code: "UNAUTHENTICATED",
        },
      },
    );
  }
}

export default getUserFromToken;
