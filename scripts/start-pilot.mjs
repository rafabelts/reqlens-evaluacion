import nextEnv from '@next/env';
import { parseEnv } from 'node:util';
import { spawn } from 'node:child_process';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
nextEnv.loadEnvConfig(process.cwd());
const sandbox = process.argv.includes('--sandbox');
if (sandbox) Object.assign(process.env, parseEnv(await readFile('.env.sandbox.local', 'utf8')));
const port = sandbox ? '3002' : '3001';
const localOnly = process.argv.includes('--local');
const label = sandbox ? 'sandbox' : 'pilot';
const count = process.env.PILOT_INVITATIONS?.split(',').filter(Boolean).length ?? 0;
if (sandbox && new URL(process.env.DATABASE_URL).pathname !== '/reqlens_sandbox') throw new Error('La base de pruebas debe ser reqlens_sandbox.');
if (sandbox) {
  if (process.env.DATABASE_PROVIDER !== 'postgres' || process.env.APP_MODE !== 'sandbox' || !process.env.SANDBOX_ACCESS_CODE)
    throw new Error('Ejecuta sandbox:setup y revisa .env.sandbox.local.');
} else if (process.env.DATABASE_PROVIDER !== 'postgres' || process.env.INFERENCE_PROVIDER !== 'local' || count === 0) {
  throw new Error('Ejecuta pilot:setup y revisa .env.local.');
}
if (!sandbox || process.env.SANDBOX_INFERENCE_PROVIDER === 'local') {
  const model = await fetch('http://127.0.0.1:8080/health').catch(() => null);
  if (!model?.ok) throw new Error('Inicia primero npm run pilot:model y espera a que cargue.');
}
await mkdir('.local/logs', { recursive: true });
const children = [];
let stopping = false;
function stop() { if (stopping) return; stopping = true; for (const child of children) child.kill('SIGTERM'); }
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
function launch(command, args, env = process.env) {
  const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  child.on('error', error => { console.error(error.message); stop(); process.exitCode = 1; });
  child.on('exit', code => { if (!stopping) { console.error(`${command} terminó (${code}).`); stop(); process.exitCode = code || 1; } });
  return child;
}
async function startApp(origin) {
  const app = launch(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', port], { ...process.env, APP_ORIGIN: origin });
  app.stdout.pipe(process.stdout); app.stderr.pipe(process.stderr);
  const keepAwake = launch('caffeinate', ['-i']);
  keepAwake.stderr.pipe(process.stderr);
  const links = sandbox ? `Enlace del sandbox: ${origin}/\nCódigo de acceso: ${process.env.SANDBOX_ACCESS_CODE}`
    : process.env.PILOT_INVITATIONS.split(',').map((id, i) => `Participante ${i + 1}: ${origin}/?invitacion=${id}`).join('\n');
  await writeFile(`.local/${label}${localOnly ? '-local' : ''}-links.txt`, links + '\n', { mode: 0o600 });
  console.log(`\n${sandbox ? 'Enlace y código grupal' : `${count} invitaciones`} guardados en .local/${label}${localOnly ? '-local' : ''}-links.txt.\nMantén esta terminal abierta y la Mac conectada. Ctrl+C cierra este túnel y esta interfaz.\n`);
}

if (localOnly) {
  await startApp(`http://localhost:${port}`);
} else {
  const tunnel = launch('cloudflared', ['tunnel', '--protocol', 'http2', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate']);
  const log = createWriteStream(`.local/logs/${label}-tunnel.log`, { flags: 'a', mode: 0o600 });
  tunnel.stderr.pipe(log); tunnel.stdout.pipe(log);
  let buffer = ''; let launched = false;
  tunnel.stderr.on('data', async chunk => {
    buffer = (buffer + chunk.toString()).slice(-20000);
    const origin = buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0];
    if (!origin || launched) return;
    launched = true;
    await startApp(origin);
  });
}
