import type { Response } from "express";
import { env } from "./env";

const isProduction = env.NODE_ENV === "production";

const refreshTokenCookieOptions = {
  httpOnly: true,
  sameSite: isProduction ? ("none" as const) : ("lax" as const),
  secure: isProduction,
  path: "/auth",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

export function setRefreshTokenCookie(response: Response, token: string) {
  response.cookie("refreshToken", token, refreshTokenCookieOptions);
}

export function clearRefreshTokenCookie(response: Response) {
  response.clearCookie("refreshToken", refreshTokenCookieOptions);
}
