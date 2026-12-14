import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PostgresDatabase } from '../src/server/db/postgres';
import { migrate } from '../src/server/db/migrate';
import { PostgresParticipantRepository } from '../src/server/postgres-participant-repository';
import type { Profile } from '../src/features/participants/schema';

const connectionString = process.env.TEST_DATABASE_URL;
test('PostgreSQL server: concurrent connections preserve allocation and idempotency', {
  skip: !connectionString && 'Define TEST_DATABASE_URL para probar contra un servidor PostgreSQL.',
}, async () => {
  const schema = `reqlens_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
  const pool = new Pool({ connectionString, max: 12, connectionTimeoutMillis: 5000, options: `-c search_path=${schema},public` });
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    const database = new PostgresDatabase(pool);
    await migrate(database);
    const repository = new PostgresParticipantRepository(database);
    const profile: Profile = { semester: 4, ears_experience: 'Never', requirements_experience: 1, llm_usage: 'Never', llm_usage_purpose: '' };
    const keys = Array.from({ length: 20 }, () => randomUUID());
    const submissions = keys.flatMap(key => [repository.create(profile, key), repository.create(profile, key)]);
    const results = await Promise.all(submissions);
    assert.equal(new Set(results.map(result => result.participant_id)).size, 20);
    const rows = (await database.query('SELECT * FROM participants')).rows;
    assert.equal(rows.length, 20);
    assert.equal(rows.filter(row => row.study_group === 'A').length, 10);
    assert.equal(rows.filter(row => row.study_group === 'B').length, 10);
    assert.equal((await database.query('SELECT next_number FROM participant_allocation')).rows[0].next_number, 21);
  } finally {
    await pool.end();
    try { if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
    finally { await admin.end(); }
  }
});
