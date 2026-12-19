import { access, readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

async function filesRecursively(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(async (entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? filesRecursively(path) : [path];
  }))).flat();
}

describe("mutating security surfaces", () => {
  it("defends every admin Server Action inside the action itself", async () => {
    const root = resolve(process.cwd(), "src/app/admin");
    const files = (await filesRecursively(root)).filter((file) => /\.tsx?$/.test(file));
    for (const file of files) {
      const source = await readFile(file, "utf8");
      if (source.startsWith('"use server";')) {
        for (const action of source.matchAll(/export async function \w+\([^)]*\)\s*\{/g)) {
          expect(source.slice(action.index + action[0].length, action.index + action[0].length + 300), file)
            .toMatch(/requireAdminMutation\(/);
        }
        continue;
      }
      const actions = source.split(/^[\t ]*["']use server["'];/m).slice(1);
      for (const action of actions) {
        expect(action.slice(0, 500), file).toMatch(/require(Admin|Login)Mutation\(/);
      }
    }
  });

  it("defends every admin Route Handler internally for GET and mutating methods", async () => {
    const root = resolve(process.cwd(), "src/app/admin");
    const routeFiles = (await filesRecursively(root)).filter((file) => file.endsWith("/route.ts"));
    expect(routeFiles.length).toBeGreaterThanOrEqual(4);

    for (const file of routeFiles) {
      const source = await readFile(file, "utf8");
      const getIndex = source.indexOf("export async function GET");
      if (getIndex >= 0) {
        const body = source.slice(getIndex);
        const guardIndex = body.indexOf("authorizeAdminReadRequest(");
        expect(guardIndex, `${file} GET guard`).toBeGreaterThanOrEqual(0);
        expect(source, `${file} Cache-Control`).toContain("private, no-store");
        expect(body, `${file} GET uses private no-store header`).toMatch(/private,\s*no-store|NO_STORE_HEADERS/);
        for (const call of ["adminCreateBackup(", "adminCreateBackupStream(", "adminExportGedcom(", "geocodeSuggestions("]) {
          const callIndex = body.indexOf(call);
          if (callIndex >= 0) {
            expect(guardIndex, `${file} guard before ${call}`).toBeLessThan(callIndex);
          }
        }
      }

      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        const handlerIndex = source.indexOf(`export async function ${method}`);
        if (handlerIndex >= 0) {
          const body = source.slice(handlerIndex);
          const guardIndex = body.indexOf("authorizeMutationRequest(");
          expect(guardIndex, `${file} ${method} guard`).toBeGreaterThanOrEqual(0);
          const formDataIndex = body.indexOf("request.formData");
          if (formDataIndex >= 0) {
            expect(guardIndex, `${file} ${method} guard before formData`).toBeLessThan(formDataIndex);
          }
        }
      }
    }
  });

  it("guards AdminLayout and Lot 1 RSC pages with requireAdminSession and isolates /admin/login", async () => {
    const protectedFiles = [
      "src/app/admin/layout.tsx",
      "src/app/admin/page.tsx",
      "src/app/admin/filiations/page.tsx",
      "src/app/admin/filiations/[id]/edit/page.tsx",
      "src/app/admin/gedcom/page.tsx",
      "src/app/admin/backup/page.tsx",
    ];
    for (const relativePath of protectedFiles) {
      const source = await readFile(resolve(process.cwd(), relativePath), "utf8");
      expect(source, relativePath).toMatch(/requireAdminSession\(/);
    }

    const adminFiles = await filesRecursively(resolve(process.cwd(), "src/app/admin"));
    expect(adminFiles.some((file) => /\/login(\/|$)/.test(file))).toBe(false);
    await expect(
      access(resolve(process.cwd(), "src/app/(admin-auth)/admin/login/page.tsx")),
    ).resolves.toBeUndefined();
  });

  it("authorizes both mutating media handlers before processing input", async () => {
    const upload = await readFile(resolve(process.cwd(), "src/app/api/media/upload/route.ts"), "utf8");
    const media = await readFile(resolve(process.cwd(), "src/app/api/media/[filename]/route.ts"), "utf8");
    const uploadGuard = upload.indexOf("authorizeMutationRequest");
    const deleteGuard = media.indexOf("authorizeMutationRequest", media.indexOf("export async function DELETE"));
    expect(uploadGuard).toBeGreaterThanOrEqual(0);
    expect(uploadGuard).toBeLessThan(upload.indexOf("request.formData"));
    expect(deleteGuard).toBeGreaterThanOrEqual(0);
    expect(deleteGuard).toBeLessThan(media.indexOf("adminGetMedia", media.indexOf("export async function DELETE")));
  });
});
