/**
 * V29 — DuckDB-Wasm, opened on demand and served entirely from our origin.
 *
 * Three LabML constraints shape this file:
 *
 * 1. The library's default is jsDelivr; the strict CSP (`connect-src 'self'`)
 *    refuses it, so the bundle paths below are ours, copied at build time.
 * 2. No COOP/COEP headers and no SharedArrayBuffer, so the `coi` (threaded)
 *    build is not shipped — single-threaded is the assumed mode, not a
 *    degraded one.
 * 3. duckdb-wasm is pinned to 1.28.0: from 1.29 the binaries pass Cloudflare
 *    Pages' 25 MiB per-file limit. See vite.config.ts for the measurement.
 */
import type { SqlTable } from '@/features/data/sql/table';
import { toSqlTable } from '@/features/data/sql/table';

/** Announced to the user before the download starts (bytes, decimal MB). */
export const BUNDLE_BYTES: Record<'eh' | 'mvp', number> = {
  eh: 18_157_568,
  mvp: 22_167_552,
};

export interface SqlEngine {
  /** Which build this browser can run — `mvp` lacks exception handling. */
  readonly flavour: 'eh' | 'mvp';
  /** Makes a file readable by SQL under `name`; the bytes stay in the tab. */
  register(name: string, bytes: Uint8Array): Promise<void>;
  /**
   * V80: frees a registered file. A table built from one keeps its rows; the
   * bytes it was read from would otherwise stay in the Wasm heap.
   */
  drop(name: string): Promise<void>;
  run(sql: string, cap: number): Promise<SqlTable>;
  /**
   * V40: runs a query and returns the result as Parquet bytes. Nearly free
   * here — DuckDB is already loaded and the file already registered, so this
   * is one `COPY … TO` and a read of the buffer it wrote. The bytes never
   * leave the tab: the caller turns them into a download.
   */
  toParquet(sql: string): Promise<Uint8Array>;
  /**
   * V69: the WHOLE result of a query as CSV text, written by DuckDB itself.
   * The table the console paints holds 200 rows; an export built from it
   * carried 200 rows, whatever the query returned. A NULL is an empty cell
   * here, as in any file, and not the mark the console shows for it.
   */
  toCsv(sql: string): Promise<string>;
  close(): Promise<void>;
}

export async function openEngine(): Promise<SqlEngine> {
  const duckdb = await import('@duckdb/duckdb-wasm');
  const bundles = {
    mvp: {
      mainModule: '/duckdb/duckdb-mvp.wasm',
      mainWorker: '/duckdb/duckdb-browser-mvp.worker.js',
    },
    eh: {
      mainModule: '/duckdb/duckdb-eh.wasm',
      mainWorker: '/duckdb/duckdb-browser-eh.worker.js',
    },
  };
  const bundle = await duckdb.selectBundle(bundles);
  const flavour: 'eh' | 'mvp' = bundle.mainModule.includes('eh') ? 'eh' : 'mvp';
  if (!bundle.mainWorker) throw new Error('duckdb-no-worker');

  const worker = new Worker(bundle.mainWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING), worker);
  let connection: Awaited<ReturnType<typeof db.connect>>;
  try {
    await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
    connection = await db.connect();
  } catch (error) {
    // V47: a failed start used to leave the worker, and the Wasm heap it had
    // begun to fill, alive for the rest of the tab's life.
    worker.terminate();
    throw error;
  }
  let exports = 0;

  return {
    flavour,
    async register(name, bytes) {
      await db.registerFileBuffer(name, bytes);
    },
    async drop(name) {
      await db.dropFile(name).catch(() => undefined);
    },
    async run(sql, cap) {
      // Arrow's own types are structurally loose here; the narrow shapes we
      // actually use are spelled out so the formatting layer stays typed.
      const result = (await connection.query(sql)) as unknown as {
        schema: { fields: { name: unknown }[] };
        toArray(): { toJSON(): Record<string, unknown> }[];
      };
      const columns = result.schema.fields.map((field) => String(field.name));
      const records = result.toArray().map((row) => row.toJSON());
      return toSqlTable(columns, records, cap);
    },
    async toParquet(sql) {
      // A per-call name so two exports can never collide on the virtual FS —
      // V47: a counter, because two clicks can share one millisecond.
      exports += 1;
      const name = `export-${exports}.parquet`;
      try {
        await connection.query(`COPY (${sql}) TO '${name}' (FORMAT PARQUET, COMPRESSION ZSTD)`);
        return await db.copyFileToBuffer(name);
      } finally {
        // Registered files live in the Wasm heap: dropping it keeps a session
        // of repeated exports — failed ones included — from growing without bound.
        await db.dropFile(name).catch(() => undefined);
      }
    },
    async toCsv(sql) {
      exports += 1;
      const name = `export-${exports}.csv`;
      try {
        await connection.query(`COPY (${sql}) TO '${name}' (FORMAT CSV, HEADER)`);
        return new TextDecoder().decode(await db.copyFileToBuffer(name));
      } finally {
        await db.dropFile(name).catch(() => undefined);
      }
    },
    async close() {
      await connection.close();
      await db.terminate();
      worker.terminate();
    },
  };
}
