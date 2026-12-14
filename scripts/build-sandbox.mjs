import { parseEnv } from 'node:util';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const values = parseEnv(await readFile('.env.sandbox.local', 'utf8'));
if (values.APP_MODE !== 'sandbox') throw new Error('Ejecuta primero npm run sandbox:setup.');
const result = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], {
  env: { ...process.env, ...values }, stdio: 'inherit',
});
process.exit(result.status ?? 1);
