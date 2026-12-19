import { cache } from "react";
import * as core from "@testvibe/core";

let configured = false;

/**
 * Registers `React.cache` as the per-request memoizer for `privacyView()` in
 * `@testvibe/core`. Safe under partial Vitest mocks of `@testvibe/core`.
 */
function getConfigureWebPrivacyViewCache(): typeof core.configureWebPrivacyViewCache | undefined {
  try {
    const fn = (core as Record<string, unknown>).configureWebPrivacyViewCache;
    return typeof fn === "function" ? (fn as typeof core.configureWebPrivacyViewCache) : undefined;
  } catch {
    return undefined;
  }
}

export function ensureWebPrivacyViewCache(): void {
  if (configured) return;
  const configure = getConfigureWebPrivacyViewCache();
  if (typeof cache === "function" && configure) {
    configure(cache);
    configured = true;
  }
}

export function resetWebPrivacyViewCacheRegistrationForTests(): void {
  configured = false;
}

ensureWebPrivacyViewCache();
