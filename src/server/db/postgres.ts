import { Pool } from 'pg';
import type { Database, SqlClient } from './database';

export class PostgresDatabase implements Database {
  constructor(readonly pool: Pool) {}
  query<T extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: unknown[]) {
    return this.pool.query<T>(text, values);
  }
  async transaction<T>(work: (client: SqlClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }
}

const globalDatabase = globalThis as typeof globalThis & { reqlensDatabase?: PostgresDatabase };
export function getDatabase(): PostgresDatabase {
  if (!globalDatabase.reqlensDatabase) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('Configura DATABASE_URL para utilizar PostgreSQL.');
    const pool = new Pool({ connectionString, max: process.env.APP_MODE === 'sandbox' ? 1 : 10,
      connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000 });
    pool.on('error', error => console.error('Error en conexión inactiva de PostgreSQL:', error.message));
    globalDatabase.reqlensDatabase = new PostgresDatabase(pool);
  }
  return globalDatabase.reqlensDatabase;
}
