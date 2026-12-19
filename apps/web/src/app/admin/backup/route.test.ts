import { beforeEach, describe, expect, it, vi } from "vitest";
import { File as NodeFile } from "node:buffer";

const create = vi.fn();
const restore = vi.fn();
const authorizeAdminReadRequest = vi.fn();
const authorizeMutationRequest = vi.fn();
vi.mock("@testvibe/core", () => ({ adminCreateBackup: create, adminRestoreBackup: restore }));
vi.mock("@/lib/session", () => ({ authorizeAdminReadRequest, authorizeMutationRequest }));

function restoreRequest(fields: Map<string, FormDataEntryValue>) {
  const request = new Request("http://localhost/admin/backup/restore", { method: "POST" });
  Object.defineProperty(request, "formData", {
    value: async () => ({ get: (name: string) => fields.get(name) ?? null }) as FormData,
  });
  return request;
}

describe("admin backup routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizeAdminReadRequest.mockResolvedValue(null);
    authorizeMutationRequest.mockResolvedValue(null);
  });

  it("rejects unauthenticated backup exports without creating an archive", async () => {
    authorizeAdminReadRequest.mockResolvedValueOnce(401);
    const { GET } = await import("./export/route");
    const response = await GET(new Request("https://family.example/admin/backup/export"));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(create).not.toHaveBeenCalled();
  });

  it("downloads the complete versioned archive", async () => {
    create.mockResolvedValue(Buffer.from("archive"));
    const { GET } = await import("./export/route");
    const response = await GET(new Request("https://family.example/admin/backup/export"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toContain("testvibe-backup");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("archive");
  });

  it("marks failed backup export responses as private and non-cacheable", async () => {
    create.mockRejectedValueOnce(new Error("disk error"));
    const { GET } = await import("./export/route");
    const response = await GET(new Request("https://family.example/admin/backup/export"));
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("validates without restoring and requires explicit replacement confirmation", async () => {
    restore.mockResolvedValue({ valid: true, formatVersion: "1.0" });
    const { POST } = await import("./restore/route");
    const dryRun = new Map<string, FormDataEntryValue>([
      ["archive", new NodeFile(["archive"], "backup.json") as unknown as File],
      ["mode", "validate"],
    ]);
    const dryResponse = await POST(restoreRequest(dryRun) as never);
    expect(dryResponse.status).toBe(200);
    expect(restore).toHaveBeenCalledWith(expect.any(Buffer), { mode: "validate", confirm: undefined });

    const replace = new Map<string, FormDataEntryValue>([
      ["archive", new NodeFile(["archive"], "backup.json") as unknown as File],
      ["mode", "replace"],
    ]);
    const rejected = await POST(restoreRequest(replace) as never);
    expect(rejected.status).toBe(400);
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
