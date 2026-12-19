/**
 * Read-only CLI auditing legacy non-canonical genealogical dates.
 * Usage:
 *   pnpm --filter @testvibe/db audit:dates [--strict] [--url <database-url>]
 */
import { createDb } from "./index.js";
import { auditNonCanonicalDates } from "./date-audit.js";

function parseArgs(argv: string[]): { strict: boolean; url: string } {
  let strict = false;
  let url = process.env.DATABASE_URL ?? "file:./local.db";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--strict") {
      strict = true;
    } else if (arg === "--url") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("Option --url requires a database URL argument.");
      }
      url = next;
      i += 1;
    }
  }
  return { strict, url };
}

async function main() {
  const { strict, url } = parseArgs(process.argv.slice(2));
  const { client } = createDb(url);
  try {
    const report = await auditNonCanonicalDates(client);
    console.log(JSON.stringify(report, null, 2));
    if (strict && !report.clean) {
      process.exitCode = 1;
    }
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("Échec de l’audit des dates :", err);
  process.exit(1);
});
