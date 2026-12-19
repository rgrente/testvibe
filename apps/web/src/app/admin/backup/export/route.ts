import { adminCreateBackup } from "@testvibe/core";
import { authorizeAdminReadRequest } from "@/lib/session";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const unauthorized = await authorizeAdminReadRequest(request);
  if (unauthorized) {
    return Response.json(
      { error: "Unauthorized" },
      { status: unauthorized, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const archive = await adminCreateBackup();
    const timestamp = new Date().toISOString().replaceAll(":", "-");
    return new Response(new Uint8Array(archive), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="testvibe-backup-${timestamp}.json"`,
        ...NO_STORE_HEADERS,
      },
    });
  } catch {
    return Response.json(
      { error: "Backup creation failed." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
