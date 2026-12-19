import { beforeEach, describe, expect, it, vi } from "vitest";

const { adminExportGedcom, authorizeAdminReadRequest } = vi.hoisted(() => ({
  adminExportGedcom: vi.fn(),
  authorizeAdminReadRequest: vi.fn(),
}));

vi.mock("@testvibe/core", () => ({ adminExportGedcom }));
vi.mock("@/lib/session", () => ({ authorizeAdminReadRequest }));

import { GET } from "./route";

describe("GET /admin/gedcom/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizeAdminReadRequest.mockResolvedValue(null);
    adminExportGedcom.mockResolvedValue("0 HEAD\n0 TRLR");
  });

  it("rejette les requêtes non authentifiées avant tout export", async () => {
    authorizeAdminReadRequest.mockResolvedValueOnce(401);

    const response = await GET(new Request("https://family.example/admin/gedcom/export"));

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(adminExportGedcom).not.toHaveBeenCalled();
  });

  it("exclut par défaut les vivants et données non publiques sur /admin/gedcom/export nu", async () => {
    const response = await GET(new Request("https://family.example/admin/gedcom/export"));

    expect(adminExportGedcom).toHaveBeenCalledWith({
      includePrivate: false,
      livingMode: "exclude",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="arbre-genealogique.ged"');
    expect(await response.text()).toBe("0 HEAD\n0 TRLR");
  });

  it("transmet les options query string includeLiving, living et includePrivate", async () => {
    await GET(new Request("https://family.example/admin/gedcom/export?includeLiving=1"));
    expect(adminExportGedcom).toHaveBeenLastCalledWith({
      includePrivate: false,
      livingMode: "include",
    });

    await GET(new Request("https://family.example/admin/gedcom/export?living=anonymize"));
    expect(adminExportGedcom).toHaveBeenLastCalledWith({
      includePrivate: false,
      livingMode: "anonymize",
    });

    await GET(new Request("https://family.example/admin/gedcom/export?includePrivate=1"));
    expect(adminExportGedcom).toHaveBeenLastCalledWith({
      includePrivate: true,
      livingMode: "exclude",
    });

    await GET(new Request("https://family.example/admin/gedcom/export?includeLiving=1&includePrivate=1"));
    expect(adminExportGedcom).toHaveBeenLastCalledWith({
      includePrivate: true,
      livingMode: "include",
    });
  });

  it("signale une erreur contrôlée sans produire de téléchargement", async () => {
    adminExportGedcom.mockRejectedValue(new Error("export indisponible"));

    const response = await GET(new Request("https://family.example/admin/gedcom/export"));

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBeNull();
  });
});
