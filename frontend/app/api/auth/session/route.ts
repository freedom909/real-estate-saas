//
// frontend/app/api/auth/session/route.ts

import { NextRequest, NextResponse } from "next/server";

export const runtime = "edge";

const PRODUCTION_ORIGIN = "https://minshuku.info";

function isAllowedOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");

  if (!origin) return false;

  if (process.env.NODE_ENV === "production") {
    return origin === PRODUCTION_ORIGIN;
  }

  return (
    origin === PRODUCTION_ORIGIN ||
    origin === "http://localhost:3000" ||
    origin === "http://127.0.0.1:3000"
  );
}

function getCookieOptions(maxAge: number) {
  const isProduction = process.env.NODE_ENV === "production";
  const configuredDomain = process.env.COOKIE_DOMAIN?.trim();

  return {
    httpOnly: false,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
    ...(isProduction
      ? { domain: configuredDomain || ".minshuku.info" }
      : {}),
  };
}

function isValidJwt(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 8192) {
    return false;
  }

  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
    value
  );
}

function clearCookie(
  response: NextResponse,
  name: string,
  domain?: string
) {
  const options = {
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    ...(domain ? { domain } : {}),
  };

  response.cookies.set(name, "", options);
}

function clearAuthCookies(response: NextResponse) {
  const domain =
    process.env.NODE_ENV === "production"
      ? process.env.COOKIE_DOMAIN?.trim() || ".minshuku.info"
      : undefined;

  // Remove legacy host-only cookies.
  clearCookie(response, "accessToken");
  clearCookie(response, "refreshToken");

  // Remove domain cookies.
  if (domain) {
    clearCookie(response, "accessToken", domain);
    clearCookie(response, "refreshToken", domain);
  }

  return response;
}

export async function POST(request: NextRequest) {
  if (!isAllowedOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid request origin" },
      { status: 403 }
    );
  }

  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return NextResponse.json(
      { error: "Content-Type must be application/json" },
      { status: 415 }
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const payload = body as {
    accessToken?: unknown;
    refreshToken?: unknown;
  };

  if (
    !isValidJwt(payload?.accessToken) ||
    !isValidJwt(payload?.refreshToken)
  ) {
    return NextResponse.json(
      { error: "Invalid authentication tokens" },
      { status: 400 }
    );
  }

  const response = NextResponse.json({ success: true });

  // Remove old host-only cookies before setting shared cookies.
  clearCookie(response, "accessToken");
  clearCookie(response, "refreshToken");

  const options = getCookieOptions(60 * 60);

  response.cookies.set(
    "accessToken",
    payload.accessToken,
    options
  );

  response.cookies.set(
    "refreshToken",
    payload.refreshToken,
    {
      ...options,
      maxAge: 60 * 60 * 24 * 7,
    }
  );

  return response;
}

export async function DELETE(request: NextRequest) {
  if (!isAllowedOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid request origin" },
      { status: 403 }
    );
  }

  const response = NextResponse.json({ success: true });

  clearAuthCookies(response);

  return response;
}
