import { beforeEach, describe, expect, it, vi } from "vitest";
import { File as NodeFile } from "node:buffer";

const createStream = vi.fn();
const restore = vi.fn();
const authorizeAdminReadRequest = vi.fn();
const authorizeMutationRequest = vi.fn();
vi.mock("@testvibe/core", () => ({
  adminCreateBackupStream: createStream,
  adminRestoreBackup: restore,
}));
vi.mock("@/lib/session", () => ({ authorizeAdminReadRequest, authorizeMutationRequest }));

function restoreRequest(fields: Map<string, FormDataEntryValue>) {
  const request = new Request("http://localhost/admin/backup/restore", { method: "POST" });
  Object.defineProperty(request, "formData", {
    value: async () => ({ get: (name: string) => fields.get(name) ?? null }) as FormData,
  });
  return request;
}

function textStream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

describe("admin backup routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authorizeAdminReadRequest.mockResolvedValue(null);
    authorizeMutationRequest.mockResolvedValue(null);
  });

  it("rejects unauthenticated backup exports without creating an archive stream", async () => {
    authorizeAdminReadRequest.mockResolvedValueOnce(401);
    const { GET } = await import("./export/route");
    const response = await GET(new Request("https://family.example/admin/backup/export"));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(createStream).not.toHaveBeenCalled();
  });

  it("streams the complete versioned NDJSON archive", async () => {
    createStream.mockResolvedValue(textStream("archive\n"));
    const { GET } = await import("./export/route");
    const response = await GET(new Request("https://family.example/admin/backup/export"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
    expect(response.headers.get("content-disposition")).toContain("testvibe-backup");
    expect(response.headers.get("content-disposition")).toContain(".ndjson");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("archive\n");
  });

  it("marks failed backup export responses as private and non-cacheable", async () => {
    createStream.mockRejectedValueOnce(new Error("disk error"));
    const { GET } = await import("./export/route");
    const response = await GET(new Request("https://family.example/admin/backup/export"));
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("validates without restoring, requires REPLACE confirmation, and passes through DR metadata", async () => {
    restore.mockResolvedValueOnce({ valid: true, formatVersion: "1.2" });
    const { POST } = await import("./restore/route");
    const dryRun = new Map<string, FormDataEntryValue>([
      ["archive", new NodeFile(["archive"], "backup.ndjson") as unknown as File],
      ["mode", "validate"],
    ]);
    const dryResponse = await POST(restoreRequest(dryRun) as never);
    expect(dryResponse.status).toBe(200);
    expect(dryResponse.headers.get("cache-control")).toBe("private, no-store");
    expect(restore).toHaveBeenCalledWith(expect.any(Buffer), { mode: "validate", confirm: undefined });

    const replace = new Map<string, FormDataEntryValue>([
      ["archive", new NodeFile(["archive"], "backup.ndjson") as unknown as File],
      ["mode", "replace"],
    ]);
    const rejected = await POST(restoreRequest(replace) as never);
    expect(rejected.status).toBe(400);
    expect(rejected.headers.get("cache-control")).toBe("private, no-store");
    expect(restore).toHaveBeenCalledTimes(1);

    restore.mockResolvedValueOnce({
      safetyBackupPath: "/backups/safety.ndjson",
      cleanupPending: false,
      safetyMissingMediaFiles: ["lost.jpg"],
      report: { valid: true, formatVersion: "1.2", mediaFiles: 1, totalBytes: 12, tableCounts: { person: 2, unions: 0, union_partner: 0, filiation: 0, event: 0, media: 1 } },
    });
    const confirmed = new Map<string, FormDataEntryValue>([
      ["archive", new NodeFile(["archive"], "backup.ndjson") as unknown as File],
      ["mode", "replace"],
      ["confirm", "REPLACE"],
    ]);
    const replaced = await POST(restoreRequest(confirmed) as never);
    expect(replaced.status).toBe(200);
    expect(replaced.headers.get("cache-control")).toBe("private, no-store");
    expect(await replaced.json()).toMatchObject({ safetyMissingMediaFiles: ["lost.jpg"] });
  });
});
