import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
const password = randomBytes(24).toString('hex');
const invitations = Array.from({ length: 4 }, () => randomUUID());
await mkdir('.local', { recursive: true });
// Never overwrite an existing environment or rotate active participant invitations.
await writeFile('.env.local', `DATABASE_PROVIDER=postgres\nDATABASE_URL=postgresql://reqlens:${password}@127.0.0.1:5433/reqlens_pilot\nPILOT_DB_PASSWORD=${password}\nPILOT_INVITATIONS=${invitations.join(',')}\nINFERENCE_PROVIDER=local\nINFERENCE_URL=http://127.0.0.1:8080\n`, { flag: 'wx', mode: 0o600 });
console.log('Configuración del piloto creada. Las invitaciones se conservan en .env.local.');
