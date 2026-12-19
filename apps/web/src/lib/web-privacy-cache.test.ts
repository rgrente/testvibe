import { beforeEach, describe, expect, it, vi } from "vitest";

const reactMocks = vi.hoisted(() => ({
  cache: vi.fn((fn: unknown) => fn),
}));

const coreState = vi.hoisted(() => ({
  configureWebPrivacyViewCache: vi.fn() as ReturnType<typeof vi.fn> | undefined,
}));

vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  cache: reactMocks.cache,
}));

vi.mock("@testvibe/core", () => coreState);

describe("web-privacy-cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    coreState.configureWebPrivacyViewCache = vi.fn();
  });

  it("enregistre React.cache une seule fois (idempotent)", async () => {
    const mod = await import("./web-privacy-cache");
    expect(coreState.configureWebPrivacyViewCache).toHaveBeenCalledTimes(1);
    expect(coreState.configureWebPrivacyViewCache).toHaveBeenCalledWith(reactMocks.cache);

    mod.ensureWebPrivacyViewCache();
    expect(coreState.configureWebPrivacyViewCache).toHaveBeenCalledTimes(1);

    mod.resetWebPrivacyViewCacheRegistrationForTests();
    mod.ensureWebPrivacyViewCache();
    expect(coreState.configureWebPrivacyViewCache).toHaveBeenCalledTimes(2);
  });

  it("est un no-op sûr si le mock partiel @testvibe/core n'expose pas configureWebPrivacyViewCache", async () => {
    coreState.configureWebPrivacyViewCache = undefined;
    const mod = await import("./web-privacy-cache");
    expect(() => mod.ensureWebPrivacyViewCache()).not.toThrow();
  });
});
