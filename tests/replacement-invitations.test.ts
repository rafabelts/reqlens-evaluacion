import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createTestDatabase } from './helpers/pglite-database';
import { migrate } from '../src/server/db/migrate';
import { PostgresParticipantRepository } from '../src/server/postgres-participant-repository';

test('replacement invitations preserve assigned groups and leave original registrations unchanged', async () => {
  const db = createTestDatabase();
  const previous = process.env.PILOT_GROUP_ASSIGNMENTS;
  const profile = { semester: 7, ears_experience: 'Sometimes' as const, requirements_experience: 2, llm_usage: 'Daily' as const, llm_usage_purpose: '' };
  try {
    await migrate(db.database);
    const repository = new PostgresParticipantRepository(db.database);
    const originalKey = randomUUID();
    const original = await repository.create(profile, originalKey);
    const keys = [randomUUID(), randomUUID(), randomUUID()];
    process.env.PILOT_GROUP_ASSIGNMENTS = JSON.stringify({ [keys[0]]: 'B', [keys[1]]: 'B', [keys[2]]: 'A', [originalKey]: original.group === 'A' ? 'B' : 'A' });
    const replacements = [];
    for (const key of keys) replacements.push(await repository.create(profile, key));
    assert.deepEqual(replacements.map(row => row.group), ['B', 'B', 'A']);
    assert.deepEqual(await repository.create(profile, originalKey), original);
    assert.deepEqual(await repository.create(profile, keys[0]), replacements[0]);
    assert.equal((await db.database.query('SELECT count(*)::int AS n FROM participants')).rows[0].n, 4);
  } finally {
    if (previous === undefined) delete process.env.PILOT_GROUP_ASSIGNMENTS; else process.env.PILOT_GROUP_ASSIGNMENTS = previous;
    await db.close();
  }
});
