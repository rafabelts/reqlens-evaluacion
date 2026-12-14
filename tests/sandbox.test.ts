import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createTestDatabase } from './helpers/pglite-database';
import { migrate } from '../src/server/db/migrate';
import type { Requirement } from '../src/features/practice/schema';
import { createSandboxRun, enterSandbox, generateSandboxRun, sandboxOverview, saveSandboxRun } from '../src/server/sandbox/service';

test('group sandbox keeps descriptions private and enforces generation caps', async () => {
  const { database, close } = createTestDatabase();
  const globalDatabase = globalThis as typeof globalThis & { reqlensDatabase?: unknown };
  const previousDatabase = globalDatabase.reqlensDatabase;
  const previousFetch = globalThis.fetch;
  const envNames = ['SANDBOX_ACCESS_CODE', 'SANDBOX_INFERENCE_PROVIDER', 'SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED', 'SANDBOX_MODAL_URL', 'SANDBOX_MODAL_KEY', 'SANDBOX_MAX_TOTAL_GENERATIONS', 'SANDBOX_MAX_GENERATIONS_PER_PERSON'] as const;
  const previousEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  try {
    await migrate(database);
    globalDatabase.reqlensDatabase = database;
    process.env.SANDBOX_ACCESS_CODE = 'a-long-group-code-that-is-private';
    process.env.SANDBOX_INFERENCE_PROVIDER = 'modal';
    process.env.SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED = '0';
    process.env.SANDBOX_MODAL_URL = 'https://modal.invalid/completion';
    process.env.SANDBOX_MODAL_KEY = 'proxy-token';
    process.env.SANDBOX_MAX_TOTAL_GENERATIONS = '1';
    process.env.SANDBOX_MAX_GENERATIONS_PER_PERSON = '1';
    let calls = 0;
    globalThis.fetch = async (_url, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.match(body.prompt, /Sistema para reservar aulas/);
      assert.equal(body.lora[0].scale, 1);
      assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer proxy-token');
      return Response.json({ content: '1. Cuando se solicite una reserva, el sistema debe registrar el aula.', generation_settings: { lora: [{ id: 0, scale: 1 }] } });
    };

    await assert.rejects(enterSandbox('wrong', 'A'), /incorrecto/);
    const first = await enterSandbox(process.env.SANDBOX_ACCESS_CODE, 'A');
    const second = await enterSandbox(process.env.SANDBOX_ACCESS_CODE, 'B');
    const description = 'Sistema para reservar aulas. Cuando se solicite una reserva, registra el aula disponible.';
    const run = await createSandboxRun(first.token, description) as { run_id: string };
    assert.equal((await sandboxOverview(second.token)).runs.length, 0);
    await assert.rejects(generateSandboxRun(second.token, run.run_id, randomUUID()), /no existe/);

    delete process.env.SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED;
    await assert.rejects(generateSandboxRun(first.token, run.run_id, randomUUID()), /límite de gasto/);
    assert.equal((await database.query('SELECT dispatched FROM sandbox_quota')).rows[0].dispatched, 0);
    process.env.SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED = '0';

    const result = await generateSandboxRun(first.token, run.run_id, randomUUID());
    assert.equal(result.runs[0].status, 'generated');
    assert.equal(result.runs[0].generation_count, 1);
    assert.equal(calls, 1);
    await saveSandboxRun(first.token, run.run_id, result.runs[0].requirements as Requirement[]);
    assert.equal((await sandboxOverview(first.token)).runs[0].status, 'saved');

    const otherRun = await createSandboxRun(second.token, description) as { run_id: string };
    await assert.rejects(generateSandboxRun(second.token, otherRun.run_id, randomUUID()), /agotó el cupo/);
    assert.equal(calls, 1);
  } finally {
    globalDatabase.reqlensDatabase = previousDatabase;
    globalThis.fetch = previousFetch;
    for (const name of envNames) {
      const value = previousEnv[name];
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    await close();
  }
});
