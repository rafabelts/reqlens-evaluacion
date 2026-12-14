import { PGlite, type Transaction } from '@electric-sql/pglite';
import type { Database, SqlClient } from '../../src/server/db/database';

function clientAdapter(engine: PGlite | Transaction): SqlClient {
  return {
    async query<T extends Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (values) return engine.query<T>(sql, values);
      // exec supports multi-statement SQL migrations, just like pg's simple protocol.
      const results = await engine.exec(sql);
      return { rows: (results.at(-1)?.rows ?? []) as T[] };
    },
  };
}
export function createTestDatabase() {
  const engine = new PGlite();
  const database: Database = {
    ...clientAdapter(engine),
    transaction: work => engine.transaction(tx => work(clientAdapter(tx))),
  };
  return { database, close: () => engine.close() };
}
