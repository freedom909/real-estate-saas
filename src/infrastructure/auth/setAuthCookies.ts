// src/infrastructure/auth/setAuthCookies.ts

import { Response } from "express";

interface AuthTokens {
  accessToken: string;
  refreshToken?: string;
}

export function setAuthCookies(
  res: Response,
  { accessToken, refreshToken }: AuthTokens,
): void {
  if (!accessToken) {
    throw new Error("setAuthCookies: accessToken missing");
  }

  const isProduction = process.env.NODE_ENV === "production";

  const cookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/",
  };

  res.cookie("accessToken", accessToken, {
    ...cookieOptions,
    maxAge: 1000 * 60 * 60,
  });

  if (refreshToken) {
    res.cookie("refreshToken", refreshToken, {
      ...cookieOptions,
      maxAge: 1000 * 60 * 60 * 24 * 30,
    });
  }
}
