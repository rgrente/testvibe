import { adminCreateBackupStream } from "@testvibe/core";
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
    const stream = await adminCreateBackupStream();
    const timestamp = new Date().toISOString().replaceAll(":", "-");
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": `attachment; filename="testvibe-backup-${timestamp}.ndjson"`,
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
