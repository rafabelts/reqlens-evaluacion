import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTestDatabase } from './helpers/pglite-database';
import { migrate } from '../src/server/db/migrate';
import { PostgresParticipantRepository } from '../src/server/postgres-participant-repository';
import type { Profile } from '../src/features/participants/schema';

const profile: Profile = { semester: 6, ears_experience: 'Never', requirements_experience: 2, llm_usage: 'Daily', llm_usage_purpose: 'Programar' };

test('SQL migrations, participants, generation history and final metrics', async t => {
  const { database: db, close } = createTestDatabase();
  try {
    await t.test('migration is repeatable and detects altered history', async () => {
      assert.deepEqual(await migrate(db), ['001_initial.sql', '002_optional_llm_purpose.sql', '003_scenario_feedback.sql', '004_scenario_satisfaction.sql', '005_final_survey.sql', '006_group_sandbox.sql']);
      assert.deepEqual(await migrate(db), []);
      await db.query("UPDATE schema_migrations SET checksum = 'modified' WHERE name = '001_initial.sql'");
      await assert.rejects(migrate(db), /modificada/);
      // Restore the checksum without touching the migrated schema.
      const { createHash } = await import('node:crypto');
      const { readFile } = await import('node:fs/promises');
      const checksum = createHash('sha256').update(await readFile('db/migrations/001_initial.sql', 'utf8')).digest('hex');
      await db.query("UPDATE schema_migrations SET checksum = $1 WHERE name = '001_initial.sql'", [checksum]);
    });

    const repository = new PostgresParticipantRepository(db);
    await t.test('participant allocation and retry preserve identity and balanced groups', async () => {
      const keys = Array.from({ length: 8 }, () => randomUUID());
      const participants = await Promise.all(keys.map(key => repository.create(profile, key)));
      assert.equal(new Set(participants.map(p => p.participant_id)).size, 8);
      assert.equal(participants.filter(p => p.group === 'A').length, 4);
      assert.equal(participants.filter(p => p.group === 'B').length, 4);
      assert.deepEqual(await repository.create(profile, keys[0]), participants[0]);
      assert.equal((await db.query('SELECT * FROM participants')).rows.length, 8);
      assert.equal((await db.query('SELECT next_number FROM participant_allocation')).rows[0].next_number, 9);
    });

    await t.test('failed insert rolls back allocation and constraints reject invalid profiles', async () => {
      await assert.rejects(repository.create(profile, 'not-a-uuid'));
      assert.equal((await db.query('SELECT next_number FROM participant_allocation')).rows[0].next_number, 9);
      await assert.rejects(db.query('UPDATE participants SET semester = 0'));
      await db.query("UPDATE participants SET llm_usage_purpose = ''");
    });

    const runId = randomUUID();
    const firstId = randomUUID();
    const baselineId = randomUUID();
    const baseline = [{ id: 'r1', text: 'Primero' }, { id: 'r2', text: 'Segundo' }, { id: 'r3', text: 'Tercero' }];
    await db.query("INSERT INTO scenarios VALUES ('S001', 1, 'Caso de prueba', 'Instrucciones', now())");
    await db.query(`INSERT INTO case_runs (case_run_id, participant_id, scenario_id, scenario_version, start_timestamp)
      VALUES ($1, 'P001', 'S001', 1, '2026-09-21T12:00:00Z')`, [runId]);
    async function generation(id: string, number: number, requirements: unknown, output = 'Salida original') {
      return db.query(`INSERT INTO generations (generation_id, case_run_id, generation_number, request_id,
        model_id, model_version, prompt_version, prompt_text, status, generation_started_at,
        generation_completed_at, original_model_output, requirements)
        VALUES ($1,$2,$3,$4,'test-model','v1','v1','Prompt de prueba','completed',
          '2026-09-21T12:00:05Z','2026-09-21T12:00:10Z',$5,$6)`,
      [id, runId, number, randomUUID(), output, JSON.stringify(requirements)]);
    }
    await generation(firstId, 1, [{ id: 'initial', text: 'Requerimiento inicial' }], 'Primera salida');
    await generation(baselineId, 2, baseline, 'Segunda salida');

    await t.test('raw outputs are immutable and snapshots require unique stable IDs', async () => {
      await assert.rejects(db.query('UPDATE generations SET original_model_output = $1 WHERE generation_id = $2', ['Modificada', firstId]), /inmutables/);
      await assert.rejects(db.query('DELETE FROM generations WHERE generation_id = $1', [firstId]), /inmutables/);
      await assert.rejects(generation(randomUUID(), 3, [{ id: 'x', text: 'A' }, { id: 'x', text: 'B' }]));
      await assert.rejects(generation(randomUUID(), 3, [{ text: 'Sin identificador' }]));
    });

    const final = [{ id: 'r1', text: 'Primero editado' }, { id: 'r3', text: 'Tercero' }, { id: 'r4', text: 'Nuevo' }];
    await t.test('completion derives actual differences against accepted generation', async () => {
      await db.query(`UPDATE case_runs SET status = 'completed', finish_timestamp = '2026-09-21T12:03:00Z',
        accepted_generation_id = $2, final_student_output = 'Texto aceptado', final_requirements = $3,
        requirements_edited = 99, requirements_deleted = 99, requirements_added = 99 WHERE case_run_id = $1`,
      [runId, baselineId, JSON.stringify(final)]);
      const row = (await db.query('SELECT * FROM case_evaluation_results WHERE case_run_id = $1', [runId])).rows[0];
      assert.equal(row.requirements_generated, 3);
      assert.equal(row.requirements_edited, 1);
      assert.equal(row.requirements_deleted, 1);
      assert.equal(row.requirements_added, 1);
      assert.equal(row.regeneration_count, 1);
      assert.equal(row.original_model_output, 'Primera salida');
      assert.equal(row.baseline_model_output, 'Segunda salida');
      assert.equal(Number(row.total_duration_seconds), 180);
    });

    await t.test('completion rejects missing or unrelated generations and backwards timestamps', async () => {
      await assert.rejects(db.query(`UPDATE case_runs SET finish_timestamp = '2026-09-21T12:00:01Z' WHERE case_run_id = $1`, [runId]));
      await assert.rejects(db.query('UPDATE case_runs SET accepted_generation_id = $2 WHERE case_run_id = $1', [runId, randomUUID()]));
      const otherRun = randomUUID();
      await db.query(`INSERT INTO case_runs (case_run_id, participant_id, scenario_id, scenario_version, start_timestamp)
        VALUES ($1, 'P002', 'S001', 1, now())`, [otherRun]);
      await assert.rejects(db.query('UPDATE case_runs SET accepted_generation_id = $2 WHERE case_run_id = $1', [otherRun, firstId]));
    });
  } finally { await close(); }
});

test('a failed migration rolls back schema changes', async () => {
  const { database, close } = createTestDatabase();
  const directory = await mkdtemp(join(tmpdir(), 'reqlens-migration-test-'));
  try {
    await writeFile(join(directory, '001_broken.sql'), 'CREATE TABLE rollback_probe(id int); SELECT missing_column;');
    await assert.rejects(migrate(database, directory));
    assert.equal((await database.query("SELECT to_regclass('rollback_probe') AS table_name")).rows[0].table_name, null);
  } finally { await close(); await rm(directory, { recursive: true, force: true }); }
});
