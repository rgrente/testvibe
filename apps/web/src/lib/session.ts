import { adminVerifySession } from "@testvibe/core";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

export const SESSION_COOKIE_NAME = "admin_session";
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "strict" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: 8 * 60 * 60,
};

function extractSessionCookie(request: Request): string | undefined {
  return request.headers.get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.slice(SESSION_COOKIE_NAME.length + 1);
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return normalized === "localhost"
    || normalized === "127.0.0.1"
    || normalized === "::1"
    || normalized === "[::1]";
}

function isHttpProtocol(protocol: string): boolean {
  return protocol === "http:" || protocol === "https:";
}

function isLoopbackUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return isHttpProtocol(parsed.protocol) && isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export function sessionCookieOptions() {
  return { ...SESSION_COOKIE_OPTIONS, secure: process.env.NODE_ENV === "production" };
}

export function getAdminSecret(): string {
  return process.env.ADMIN_SECRET ?? "";
}

export function safeSecretEquals(value: string, expected: string): boolean {
  if (!value || !expected) return false;
  const actualHash = createHash("sha256").update(value).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

export function clientFingerprint(clientAddress: string, key: string): string {
  return createHmac("sha256", key).update(clientAddress || "unknown").digest("hex");
}

export function resolveCanonicalAdminOrigin(requestUrl?: string): string | null {
  const configured = process.env.ADMIN_ORIGIN?.trim() ?? "";
  if (configured) {
    try {
      const parsed = new URL(configured);
      return isHttpProtocol(parsed.protocol) ? parsed.origin : null;
    } catch {
      return null;
    }
  }
  if (process.env.NODE_ENV === "development" && isLoopbackUrl(requestUrl)) {
    return new URL(requestUrl!).origin;
  }
  return null;
}

export function trustedClientAddress(request: Request): string | null {
  // The edge proxy must append the client IP to X-Forwarded-For before this
  // explicit hop count is configured. Reading from the right defeats client-
  // prepended spoofing; without proxy trust, login fails closed outside local dev.
  const rawProxy = process.env.ADMIN_TRUSTED_PROXY?.trim() ?? "";
  if (/^[1-9]\d*$/.test(rawProxy)) {
    const trustedHops = Number.parseInt(rawProxy, 10);
    const chain = (request.headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (chain.length < trustedHops) return null;
    const candidate = chain[chain.length - trustedHops] ?? "";
    return isIP(candidate) !== 0 ? candidate : null;
  }
  if (rawProxy === "" || rawProxy === "0") {
    if (
      process.env.NODE_ENV === "development"
      && (isLoopbackUrl(request.url) || isLoopbackUrl(request.headers.get("origin")))
    ) {
      return "127.0.0.1";
    }
    return null;
  }
  return null;
}

export function isAllowedOrigin(
  requestUrl: string,
  origin: string | null,
): boolean {
  if (!origin) return false;
  try {
    const request = new URL(requestUrl);
    const submitted = new URL(origin);
    return isHttpProtocol(request.protocol)
      && isHttpProtocol(submitted.protocol)
      && submitted.origin === request.origin;
  } catch {
    return false;
  }
}

export async function authorizeAdminReadRequest(request: Request): Promise<401 | null> {
  return (await adminVerifySession(extractSessionCookie(request))) ? null : 401;
}

export async function requireAdminSession(): Promise<void> {
  const cookieStore = await cookies();
  if (!(await adminVerifySession(cookieStore.get(SESSION_COOKIE_NAME)?.value))) {
    redirect("/admin/login");
  }
}

export async function authorizeMutationRequest(request: Request): Promise<401 | 403 | null> {
  if (!(await adminVerifySession(extractSessionCookie(request)))) return 401;
  const canonicalOrigin = resolveCanonicalAdminOrigin(request.url);
  return canonicalOrigin && isAllowedOrigin(canonicalOrigin, request.headers.get("origin")) ? null : 403;
}

export async function requireAdminMutation(): Promise<void> {
  const cookieStore = await cookies();
  if (!(await adminVerifySession(cookieStore.get(SESSION_COOKIE_NAME)?.value))) {
    throw new Error("Unauthorized");
  }
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  let fallbackUrl: string | undefined;
  if (!process.env.ADMIN_ORIGIN?.trim() && process.env.NODE_ENV === "development" && origin) {
    try {
      const submitted = new URL(origin);
      const host = requestHeaders.get("host")?.trim();
      if (isHttpProtocol(submitted.protocol) && host) {
        fallbackUrl = `${submitted.protocol}//${host}`;
      }
    } catch {
      fallbackUrl = undefined;
    }
  }
  const canonicalOrigin = resolveCanonicalAdminOrigin(fallbackUrl);
  if (!canonicalOrigin || !isAllowedOrigin(canonicalOrigin, origin)) {
    throw new Error("Forbidden");
  }
}
