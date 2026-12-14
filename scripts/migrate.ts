import { loadEnvConfig } from '@next/env';
import { getDatabase } from '../src/server/db/postgres';
import { migrate } from '../src/server/db/migrate';

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');
async function main() {
  const database = getDatabase();
  try {
    const applied = await migrate(database);
    console.log(applied.length ? `Migraciones aplicadas: ${applied.join(', ')}` : 'La base de datos está actualizada.');
  } finally { await database.pool.end(); }
}
main().catch(error => { console.error('No se pudieron aplicar las migraciones:', error.message); process.exitCode = 1; });
