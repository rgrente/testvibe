/**
 * Client Drizzle ORM connecté à une base SQLite locale (libSQL).
 *
 * `createDb` est une factory réutilisable : elle permet de créer des
 * instances isolées (ex. base en mémoire `file::memory:` pour les
 * tests unitaires de `@testvibe/core`) sans dépendre du fichier
 * `local.db` partagé par l'application. Le client par défaut exporté
 * (`db`/`client`) reste basé sur `DATABASE_URL` (ou `file:./local.db`)
 * pour compatibilité avec les scripts existants (`pnpm db:migrate`).
 */
import {
  createClient,
  type Client,
  type InArgs,
  type InStatement,
  type ResultSet,
  type Transaction,
  type TransactionMode,
} from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema.js";

export type Database = LibSQLDatabase<typeof schema>;

function deriveProtocol(url: string): string {
  if (url === ":memory:" || url.startsWith("file:")) {
    return "file";
  }
  try {
    return new URL(url).protocol.replace(/:$/, "");
  } catch {
    return "file";
  }
}

function createManagedClient(resolvedUrl: string): Client {
  let rawClient: Client | null = null;
  let closed = false;
  let walInitialized = false;
  let connectionInitialized = false;
  let queue: Promise<void> = Promise.resolve();

  function getRawClient(): Client {
    if (closed) {
      if (rawClient) return rawClient;
      throw new Error("The client is closed");
    }
    if (!rawClient) {
      rawClient = createClient({ url: resolvedUrl, timeout: 5000 });
    }
    return rawClient;
  }

  async function ensureConnectionPragmas(target: Client): Promise<void> {
    if (connectionInitialized) return;
    await target.execute("PRAGMA busy_timeout = 5000");
    if (!walInitialized) {
      await target.execute("PRAGMA journal_mode = WAL");
      walInitialized = true;
    }
    await target.execute("PRAGMA foreign_keys = ON");
    connectionInitialized = true;
  }

  function runWithInitializedClient<T>(
    work: (target: Client) => Promise<T>,
    options: { resetsConnection?: boolean } = {},
  ): Promise<T> {
    const run = async (): Promise<T> => {
      const target = getRawClient();
      await ensureConnectionPragmas(target);
      try {
        return await work(target);
      } finally {
        if (options.resetsConnection) {
          connectionInitialized = false;
        }
      }
    };
    const result = queue.then(run, run);
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  function execute(stmt: InStatement): Promise<ResultSet>;
  function execute(sql: string, args?: InArgs): Promise<ResultSet>;
  function execute(stmt: InStatement | string, args?: InArgs): Promise<ResultSet> {
    return runWithInitializedClient((target) =>
      typeof stmt === "string"
        ? target.execute({ sql: stmt, args: args ?? [] })
        : target.execute(stmt),
    );
  }

  function transaction(mode?: TransactionMode): Promise<Transaction>;
  function transaction(): Promise<Transaction>;
  function transaction(mode?: TransactionMode): Promise<Transaction> {
    return runWithInitializedClient(
      (target) => (mode === undefined ? target.transaction() : target.transaction(mode)),
      { resetsConnection: true },
    );
  }

  return {
    execute,
    batch(stmts: Array<InStatement | [string, InArgs?]>, mode?: TransactionMode) {
      return runWithInitializedClient((target) => target.batch(stmts, mode));
    },
    migrate(stmts: Array<InStatement>) {
      return runWithInitializedClient((target) => target.migrate(stmts));
    },
    transaction,
    executeMultiple(sqlText: string) {
      return runWithInitializedClient((target) => target.executeMultiple(sqlText));
    },
    sync() {
      return runWithInitializedClient((target) => target.sync());
    },
    reconnect() {
      closed = false;
      connectionInitialized = false;
      walInitialized = false;
      if (rawClient) {
        rawClient.reconnect();
      }
    },
    close() {
      const shouldCheckpoint =
        !closed
        && rawClient !== null
        && !rawClient.closed
        && walInitialized
        && rawClient.protocol === "file";
      closed = true;
      connectionInitialized = false;
      walInitialized = false;
      if (rawClient) {
        if (shouldCheckpoint) {
          try {
            void rawClient.execute("PRAGMA wal_checkpoint(TRUNCATE)").catch(() => undefined);
          } catch {
            // Best-effort WAL flush before closing the local handle.
          }
        }
        rawClient.close();
      }
    },
    get closed() {
      return rawClient ? rawClient.closed : closed;
    },
    get protocol() {
      return rawClient ? rawClient.protocol : deriveProtocol(resolvedUrl);
    },
  };
}

export function createDb(url?: string): { db: Database; client: Client } {
  const resolvedUrl = url ?? process.env.DATABASE_URL ?? "file:./local.db";
  const client = createManagedClient(resolvedUrl);
  const db = drizzle(client, { schema });
  return { db, client };
}
const defaultInstance = createDb();

export const client = defaultInstance.client;
export const db = defaultInstance.db;

export * from "./schema.js";
export * from "./migration-backup.js";
export * from "./genealogy-audit.js";
export * from "./date-audit.js";
