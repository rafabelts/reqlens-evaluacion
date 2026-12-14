import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTestDatabase } from './helpers/pglite-database';
import { migrate } from '../src/server/db/migrate';
import { PostgresParticipantRepository } from '../src/server/postgres-participant-repository';
import { FileParticipantRepository } from '../src/server/file-participant-repository';
import { FilePracticeRepository } from '../src/server/practice/file-repository';
import { PostgresPracticeRepository } from '../src/server/practice/postgres-repository';
import { executePractice } from '../src/server/practice/service';
import { countChanges, requirementsSchema } from '../src/features/practice/schema';
import type { Profile } from '../src/features/participants/schema';

const profile: Profile = { semester: 5, ears_experience: 'Never', requirements_experience: 2, llm_usage: 'Never', llm_usage_purpose: '' };
for (const provider of ['file', 'postgres'] as const) {
  test(`practice lifecycle persists original and final output (${provider})`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'reqlens-practice-test-'));
    const path = join(directory, 'participants.json');
    const db = provider === 'postgres' ? createTestDatabase() : null;
    try {
      if (db) await migrate(db.database);
      const participants = db ? new PostgresParticipantRepository(db.database) : new FileParticipantRepository(path);
      const repository = db ? new PostgresPracticeRepository(db.database) : new FilePracticeRepository(path);
      const key = randomUUID();
      const participant = await participants.create(profile, key);
      const identity = { participant_id: participant.participant_id, participant_key: key, case_run_id: randomUUID() };
      await assert.rejects(executePractice(repository, { ...identity, participant_key: randomUUID(), action: 'start' }), /verificar/);
      await assert.rejects(executePractice(repository, { ...identity, action: 'generate' }), /inicia/);
      const start = await executePractice(repository, { ...identity, action: 'start' });
      assert.equal(start.generation, null);
      assert.deepEqual(await executePractice(repository, { ...identity, action: 'start' }), start);
      await assert.rejects(executePractice(repository, { ...identity, action: 'finish', requirements: [{ id: 'new', text: 'Texto' }] }), /Genera/);
      let generated = await executePractice(repository, { ...identity, action: 'generate' });
      assert.equal(generated.generation!.requirements.length, 5);
      const retry = await executePractice(repository, { ...identity, action: 'generate' });
      assert.deepEqual(retry, generated);
      const first = generated.generation!;
      const regenerationRequest = { ...identity, action: 'regenerate', request_id: randomUUID(), base_generation_id: first.id };
      const attempts = await Promise.all([executePractice(repository, regenerationRequest), executePractice(repository, regenerationRequest)]);
      assert.deepEqual(attempts[0], attempts[1]);
      generated = attempts[0];
      assert.equal(generated.regenerations, 1);
      assert.equal(generated.generations.length, 2);
      assert.deepEqual(generated.generations[0], first);
      assert.notEqual(generated.generation!.id, first.id);
      assert.equal(generated.generation!.requirements.length, 6);
      await assert.rejects(executePractice(repository, { ...regenerationRequest, request_id: randomUUID() }), /cambió/);
      await assert.rejects(executePractice(repository, { ...identity, action: 'finish', generation_id: first.id, requirements: first.requirements }), /cambió/);

      const final = generated.generation!.requirements.slice(0, -1).map((item, index) => ({ ...item, text: index === 0 ? 'Texto modificado' : item.text }));
      final.push({ id: randomUUID(), text: 'Un requisito adicional' });
      await assert.rejects(executePractice(repository, { ...identity, action: 'finish', requirements: [{ id: 'empty', text: ' ' }] }));
      const completed = await executePractice(repository, { ...identity, action: 'finish', requirements: final });
      assert.equal(completed.requirements_edited, 1);
      assert.equal(completed.requirements_deleted, 1);
      assert.equal(completed.requirements_added, 1);
      assert.equal(completed.regenerations, 1);
      assert.deepEqual(completed.generation, generated.generation);
      assert.deepEqual(completed.final_requirements, final);
      assert.equal(completed.final_student_output, final.map(item => item.text).join('\n'));
      assert.ok(completed.finish_timestamp! >= completed.generation!.completed_at);
      // A lost response followed by a different delivery cannot overwrite the accepted result.
      const repeated = await executePractice(repository, { ...identity, action: 'finish', requirements: [{ id: 'changed', text: 'No sobrescribir' }] });
      assert.deepEqual(repeated, completed);
      await assert.rejects(executePractice(repository, { ...identity, action: 'regenerate', request_id: randomUUID(), base_generation_id: generated.generation!.id }), /enviada/);
      const otherKey = randomUUID();
      const other = await participants.create(profile, otherKey);
      await assert.rejects(executePractice(repository, { ...identity, participant_id: other.participant_id, participant_key: otherKey, action: 'start' }), /otro registro/);
      if (db) {
        const row = (await db.database.query('SELECT * FROM case_evaluation_results WHERE case_run_id = $1', [identity.case_run_id])).rows[0];
        assert.equal(row.requirements_generated, 6);
        assert.equal(row.requirements_edited, 1);
        assert.equal(row.requirements_deleted, 1);
        assert.equal(row.requirements_added, 1);
        assert.equal(row.regeneration_count, 1);
        assert.equal(row.original_model_output, first.original_model_output);
        assert.equal((await db.database.query('SELECT * FROM generations')).rows.length, 2);
      } else {
        const saved = JSON.parse(await readFile(join(directory, 'practice', `${identity.case_run_id}.json`), 'utf8'));
        assert.deepEqual(saved, completed);
      }
    } finally { await db?.close(); await rm(directory, { recursive: true, force: true }); }
  });
}

test('requirement validation and metrics handle unchanged, empty and duplicate entries', () => {
  const original = [{ id: 'one', text: 'Original' }];
  assert.deepEqual(countChanges(original, original), { requirements_edited: 0, requirements_deleted: 0, requirements_added: 0 });
  assert.equal(requirementsSchema.safeParse([]).success, false);
  assert.equal(requirementsSchema.safeParse([{ id: 'a', text: 'A' }, { id: 'a', text: 'B' }]).success, false);
  assert.equal(requirementsSchema.safeParse([{ id: 'a', text: 'x'.repeat(3001) }]).success, false);
});
