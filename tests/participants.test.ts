import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { FileParticipantRepository } from '../src/server/file-participant-repository';
import { profileSchema, submissionSchema, type Profile } from '../src/features/participants/schema';
const profile: Profile = { semester: 6, ears_experience: 'Never', requirements_experience: 2, llm_usage: 'Daily', llm_usage_purpose: 'Programar' };

test('validates profile ranges, optional legacy purpose and server-owned fields', () => {
  assert.equal(profileSchema.safeParse(profile).success, true);
  for (const change of [{semester:0},{semester:1.5},{requirements_experience:6},{ears_experience:'Nunca'},{llm_usage_purpose:'a'.repeat(1001)},{group:'A'}]) {
    assert.equal(profileSchema.safeParse({...profile,...change}).success, false);
  }
  assert.equal(profileSchema.safeParse({...profile,llm_usage:'Daily',llm_usage_purpose:''}).success, true);
  const { llm_usage_purpose, ...withoutPurpose } = profile;
  assert.equal(profileSchema.parse(withoutPurpose).llm_usage_purpose, '');
  assert.equal(submissionSchema.safeParse({request_id:'invalid',profile}).success,false);
});

test('concurrent writes produce unique IDs, balanced groups and persistent idempotency', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reqlens-test-'));
  try {
    const path = join(directory, 'participants.json');
    const repository = new FileParticipantRepository(path);
    const keys = Array.from({length:12}, () => randomUUID());
    const results = await Promise.all(keys.map(key => repository.create(profile,key)));
    assert.equal(new Set(results.map(p => p.participant_id)).size,12);
    assert.equal(results.filter(p => p.group === 'A').length,6);
    assert.equal(results.filter(p => p.group === 'B').length,6);
    assert.ok(results.some(p => p.participant_id === 'P001'));
    const restarted = new FileParticipantRepository(path);
    assert.deepEqual(await restarted.create(profile,keys[0]),results[0]);
    assert.equal(JSON.parse(await readFile(path,'utf8')).records.length,12);
  } finally { await rm(directory,{recursive:true,force:true}); }
});

test('invalid existing data is not overwritten', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reqlens-test-'));
  try {
    const path = join(directory,'participants.json');
    await writeFile(path,'broken');
    await assert.rejects(new FileParticipantRepository(path).create(profile,randomUUID()));
    assert.equal(await readFile(path,'utf8'),'broken');
  } finally { await rm(directory,{recursive:true,force:true}); }
});
