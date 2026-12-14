import { loadEnvConfig } from '@next/env';
import { parseEnv } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { migrate } from '../src/server/db/migrate';
import { PostgresDatabase } from '../src/server/db/postgres';
loadEnvConfig(process.cwd());
async function main() {
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/reqlens_sandbox';
  try {
    const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname='reqlens_sandbox'");
    if (!existing.rowCount) await admin.query('CREATE DATABASE reqlens_sandbox');
  } finally { await admin.end(); }
  const pool = new Pool({ connectionString: url.toString() });
  try { await migrate(new PostgresDatabase(pool)); }
  finally { await pool.end(); }
  try {
    await writeFile('.env.sandbox.local', `DATABASE_PROVIDER=postgres\nDATABASE_URL=${url}\nAPP_MODE=sandbox\nSANDBOX_ACCESS_CODE=${randomUUID()}\nSANDBOX_INFERENCE_PROVIDER=local\nSANDBOX_MAX_TOTAL_GENERATIONS=120\nSANDBOX_MAX_GENERATIONS_PER_PERSON=4\nINFERENCE_URL=http://127.0.0.1:8080\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  let contents = await readFile('.env.sandbox.local', 'utf8');
  const additions: string[] = [];
  const current = parseEnv(contents);
  if (!current.APP_MODE) additions.push('APP_MODE=sandbox');
  if (!current.SANDBOX_ACCESS_CODE) additions.push(`SANDBOX_ACCESS_CODE=${randomUUID()}`);
  if (!current.SANDBOX_INFERENCE_PROVIDER) additions.push('SANDBOX_INFERENCE_PROVIDER=local');
  if (!current.SANDBOX_MAX_TOTAL_GENERATIONS) additions.push('SANDBOX_MAX_TOTAL_GENERATIONS=120');
  if (!current.SANDBOX_MAX_GENERATIONS_PER_PERSON) additions.push('SANDBOX_MAX_GENERATIONS_PER_PERSON=4');
  if (additions.length) {
    contents += `${contents.endsWith('\n') ? '' : '\n'}${additions.join('\n')}\n`;
    await writeFile('.env.sandbox.local', contents, { mode: 0o600 });
  }
  const settings = parseEnv(contents);
  if (new URL(settings.DATABASE_URL!).pathname !== '/reqlens_sandbox') throw new Error('La configuración no corresponde a la base de pruebas.');
  if (settings.APP_MODE !== 'sandbox') throw new Error('APP_MODE debe ser sandbox en .env.sandbox.local.');
  console.log('Base reqlens_sandbox migrada y acceso grupal configurado en .env.sandbox.local.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
