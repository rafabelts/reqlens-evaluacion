import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseRequirements } from '../src/server/inference/local';
import { executePractice, type RequirementGenerator } from '../src/server/practice/service';
import { PostgresPracticeRepository } from '../src/server/practice/postgres-repository';
import { PostgresParticipantRepository } from '../src/server/postgres-participant-repository';
import { createTestDatabase } from './helpers/pglite-database';
import { migrate } from '../src/server/db/migrate';
import { generationJob } from '../src/server/inference/jobs';
import { allowedOrigin } from '../src/server/request-origin';

test('local inference preserves assigned group, raw output and metadata through PostgreSQL; retries do not infer again', async () => {
  const db = createTestDatabase();
  try {
    await migrate(db.database);
    const participants = new PostgresParticipantRepository(db.database);
    const groups: string[] = [];
    let calls = 0;
    for (let i = 0; i < 4; i++) {
      const key = randomUUID();
      const participant = await participants.create({ semester: 5, ears_experience: 'Never', requirements_experience: 2, llm_usage: 'Never', llm_usage_purpose: '' }, key);
      groups.push(participant.group);
      const identity = { participant_id: participant.participant_id, participant_key: key, case_run_id: randomUUID() };
      const repo = new PostgresPracticeRepository(db.database);
      const generator: RequirementGenerator = async (_, group) => {
        assert.equal(group, participant.group); calls++;
        return { original_model_output: '1. El sistema debe guardar la reserva.\n', texts: ['El sistema debe guardar la reserva.'],
          metadata: { model_id: group === 'A' ? 'specialized' : 'generalist', model_version: 'revision', prompt_version: 'pilot-v1', prompt_text: 'Original prompt', model_config: { mode: 'local', lora: [{ id: 0, scale: group === 'A' ? 1 : 0 }] } } };
      };
      const call = (action: object) => executePractice(repo, { ...identity, ...action }, undefined, undefined, generator);
      await call({ action: 'start' });
      await assert.rejects(executePractice(repo, { ...identity, participant_key: randomUUID(), action: 'generate' }, undefined, undefined, generator));
      const generated = await call({ action: 'generate' });
      assert.deepEqual(await call({ action: 'generate' }), generated);
      const regeneration = { action: 'regenerate', request_id: randomUUID(), base_generation_id: generated.generation!.id };
      const regenerated = await call(regeneration);
      assert.deepEqual(await call(regeneration), regenerated);
      assert.equal(regenerated.generations[0].original_model_output, '1. El sistema debe guardar la reserva.\n');
      assert.equal(regenerated.generation!.metadata!.prompt_text, 'Original prompt');
    }
    assert.equal(calls, 8);
    assert.equal(groups.filter(g => g === 'A').length, 2);
    assert.equal(groups.filter(g => g === 'B').length, 2);
    const rows = (await db.database.query('SELECT model_id, model_config, original_model_output FROM generations')).rows;
    assert.equal(rows.length, 8);
    assert.equal(rows.filter(row => row.model_id === 'specialized').length, 4);
  } finally { await db.close(); }
});

test('generation polling shares work, returns pending and later the same completion', async () => {
  let calls = 0;
  let done!: (run: never) => void;
  const work = () => { calls++; return new Promise<never>(resolve => { done = resolve; }); };
  const key = randomUUID();
  assert.equal(await generationJob(key, work), null);
  const pending = generationJob(key, work);
  done({ marker: true } as never);
  assert.deepEqual(await pending, { run: { marker: true } });
  assert.equal(calls, 1);
});

test('numbered requirements are parsed without modifying the raw model response', () => {
  assert.deepEqual(parseRequirements('1. El sistema debe A.\n2. Cuando B, el sistema debe C.'), ['El sistema debe A.', 'Cuando B, el sistema debe C.']);
  assert.deepEqual(parseRequirements('**1. El sistema debe guardar la reserva.**'), ['El sistema debe guardar la reserva.']);
  assert.throws(() => parseRequirements(''));
  assert.throws(() => parseRequirements('No puedo generar requisitos.'));
  assert.deepEqual(parseRequirements('1. Cuando llegue un pedido,\nel sistema debe registrarlo.'), ['Cuando llegue un pedido, el sistema debe registrarlo.']);
  assert.throws(() => parseRequirements(Array.from({ length: 51 }, (_, i) => `${i + 1}. Requisito`).join('\n')));
});

test('sandbox extracts EARS requirements from problem and requirement sections', () => {
  const output = [
    '**Problema:**',
    'La persona necesita reservar un aula.',
    '',
    '**Requisito EARS:**',
    'Cuando se solicite una reserva, el sistema debe registrar el aula.',
    '',
    '**Problema:**',
    'La persona necesita consultar su reserva.',
    '',
    '**Requisito EARS:**',
    'El sistema debe mostrar las reservas registradas.',
  ].join('\n');
  assert.deepEqual(parseRequirements(output), [
    'Cuando se solicite una reserva, el sistema debe registrar el aula.',
    'El sistema debe mostrar las reservas registradas.',
  ]);
});

test('origin accepts only the configured tunnel and direct same origin', () => {
  const previous = process.env.APP_ORIGIN;
  try {
    process.env.APP_ORIGIN = 'https://pilot.trycloudflare.com';
    assert.equal(allowedOrigin(new Request('http://localhost/api', { headers: { origin: process.env.APP_ORIGIN } })), true);
    assert.equal(allowedOrigin(new Request('http://localhost/api', { headers: { origin: 'https://attacker.example' } })), false);
  } finally { if (previous === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = previous; }
});
