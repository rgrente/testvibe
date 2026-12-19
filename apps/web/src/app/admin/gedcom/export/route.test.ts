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
  });

  it("rejette les requêtes non authentifiées avant tout export", async () => {
    authorizeAdminReadRequest.mockResolvedValueOnce(401);

    const response = await GET(new Request("https://family.example/admin/gedcom/export"));

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(adminExportGedcom).not.toHaveBeenCalled();
  });

  it("déclenche l’export 5.5.1 et renvoie un fichier GEDCOM téléchargeable", async () => {
    adminExportGedcom.mockResolvedValue("0 HEAD\n0 TRLR");

    const response = await GET(new Request("https://family.example/admin/gedcom/export"));

    expect(adminExportGedcom).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="arbre-genealogique.ged"');
    expect(await response.text()).toBe("0 HEAD\n0 TRLR");
  });

  it("signale une erreur contrôlée sans produire de téléchargement", async () => {
    adminExportGedcom.mockRejectedValue(new Error("export indisponible"));

    const response = await GET(new Request("https://family.example/admin/gedcom/export"));

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBeNull();
  });
});
