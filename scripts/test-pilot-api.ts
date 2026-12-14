import { loadEnvConfig } from '@next/env';
import { Pool } from 'pg';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { PostgresDatabase } from '../src/server/db/postgres';
import { migrate } from '../src/server/db/migrate';
loadEnvConfig(process.cwd());
async function main() {
  const schema = `pilot_smoke_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('options', `-c search_path=${schema},public`);
  const pool = new Pool({ connectionString: url.toString() });
  const keys = Array.from({ length: 4 }, () => randomUUID());
  const origin = 'http://127.0.0.1:3002';
  let app: ReturnType<typeof spawn> | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await migrate(new PostgresDatabase(pool));
    app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3002'], {
      env: { ...process.env, DATABASE_URL: url.toString(), PILOT_INVITATIONS: keys.join(','), APP_ORIGIN: origin }, stdio: ['ignore', 'ignore', 'inherit'],
    });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      if (app.exitCode !== null) throw new Error('El servidor de prueba terminó.');
      if ((await fetch(origin).catch(() => null))?.ok) { ready = true; break; }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.ok(ready, 'API de prueba disponible');
    async function post(path: string, body: object) {
      for (let poll = 0; poll < 180; poll++) {
        const response = await fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
        const data = await response.json();
        if (response.status === 202) { await new Promise(resolve => setTimeout(resolve, 1000)); continue; }
        return { status: response.status, data };
      }
      throw new Error('La inferencia de prueba agotó el tiempo.');
    }
    const profile = { semester: 5, ears_experience: 'Never', requirements_experience: 2, llm_usage: 'Never' };
    assert.equal((await post('/api/participants', { request_id: randomUUID(), profile })).status, 403);
    const registrations = await Promise.all(keys.map(request_id => post('/api/participants', { request_id, profile })));
    registrations.forEach(result => assert.equal(result.status, 201));
    const participants = (await pool.query('SELECT * FROM participants ORDER BY participant_id')).rows;
    assert.equal(participants.filter(row => row.study_group === 'A').length, 2);
    assert.equal(participants.filter(row => row.study_group === 'B').length, 2);
    for (const group of ['A', 'B']) {
      const participant = participants.find(row => row.study_group === group);
      const identity = { participant_id: participant.participant_id, participant_key: participant.request_id, case_run_id: randomUUID() };
      assert.equal((await post('/api/cases/CASE-001', { ...identity, action: 'start' })).status, 200);
      const generated = await post('/api/cases/CASE-001', { ...identity, action: 'generate' });
      assert.equal(generated.status, 200, JSON.stringify(generated.data));
      assert.equal(generated.data.run.generation.metadata, undefined);
      const retry = await post('/api/cases/CASE-001', { ...identity, action: 'generate' });
      assert.equal(retry.data.run.generation.id, generated.data.run.generation.id);
      const requirements = generated.data.run.generation.requirements;
      requirements[0].text += ' Ajuste de prueba.';
      const finish = await post('/api/cases/CASE-001', { ...identity, action: 'finish', generation_id: generated.data.run.generation.id, requirements });
      assert.equal(finish.status, 200);
      assert.equal(finish.data.run.requirements_edited, 1);
      assert.equal((await post('/api/cases/CASE-001', { ...identity, action: 'feedback', satisfaction: 4, principal_difficulty: 'Prueba técnica.' })).status, 200);
      const row = (await pool.query('SELECT * FROM generations WHERE case_run_id=$1', [identity.case_run_id])).rows[0];
      assert.equal(row.model_config.lora[0].scale, group === 'A' ? 1 : 0);
      assert.ok(row.original_model_output.length > 0);
      console.log(`API y PostgreSQL: grupo ${group}, ${requirements.length} requisitos reales, edición y cuestionario guardados.`);
    }
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM generations')).rows[0].n, 2);
    console.log('Reparto 2/2 y reintentos verificados. Las invitaciones del piloto no se utilizaron.');
  } finally {
    if (app && app.exitCode === null) {
      const stopped = new Promise(resolve => app!.once('exit', resolve));
      app.kill('SIGTERM'); await stopped;
    }
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
