import { test } from 'node:test';
import { FileFinalSurveyRepository } from '../src/server/final-survey/file-repository';
import { PostgresFinalSurveyRepository } from '../src/server/final-survey/postgres-repository';
import { scenarioFeedbackSchema } from '../src/features/cases/feedback-schema';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCases, parseCases } from '../src/server/cases/catalog';
import { caseDemoRequirements } from '../src/server/cases/demo';
import { executePractice } from '../src/server/practice/service';
import { FilePracticeRepository } from '../src/server/practice/file-repository';
import { PostgresPracticeRepository } from '../src/server/practice/postgres-repository';
import { FileParticipantRepository } from '../src/server/file-participant-repository';
import { PostgresParticipantRepository } from '../src/server/postgres-participant-repository';
import { createTestDatabase } from './helpers/pglite-database';
import { migrate } from '../src/server/db/migrate';
import type { Profile } from '../src/features/participants/schema';

const profile: Profile = { semester: 5, ears_experience: 'Never', requirements_experience: 2, llm_usage: 'Never', llm_usage_purpose: '' };

test('CASES.md remains the source of all three complete scenario descriptions', async () => {
  const text = await readFile('CASES.md', 'utf8');
  const cases = await getCases();
  assert.deepEqual(cases.map(item => item.id), ['CASE-001', 'CASE-002', 'CASE-003']);
  assert.deepEqual(cases.map(item => item.description.length), [6, 7, 5]);
  for (const scenario of cases) for (const paragraph of scenario.description) assert.ok(text.includes(paragraph));
  assert.throws(() => parseCases('# Escenario 1\nSin el resto de casos'));
  assert.throws(() => parseCases('# Escenario 1\nA\n# Escenario 1\nB\n# Escenario 3\nC'));
});

for (const provider of ['file', 'postgres'] as const) {
  test(`three cases retain separate histories and final edits (${provider})`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'reqlens-cases-test-'));
    const file = join(directory, 'participants.json');
    const db = provider === 'postgres' ? createTestDatabase() : null;
    try {
      if (db) await migrate(db.database);
      const participants = db ? new PostgresParticipantRepository(db.database) : new FileParticipantRepository(file);
      const key = randomUUID();
      const participant = await participants.create(profile, key);
      const cases = await getCases();
      const surveyRepo = db ? new PostgresFinalSurveyRepository(db.database) : new FileFinalSurveyRepository(file);
      const surveyIdentity = { participant_id: participant.participant_id, participant_key: key };
      const scenarioIds = cases.map(scenario => scenario.id);
      const surveyAnswers = { overall_satisfaction: 4, perceived_usefulness: 5, ease_of_use: 3, open_comment: 'Me gustaría comparar las propuestas.' };
      await assert.rejects(surveyRepo.submit(surveyIdentity, surveyAnswers, scenarioIds), /Completa los escenarios/);
      await assert.rejects(surveyRepo.submit({ ...surveyIdentity, participant_key: randomUUID() }, surveyAnswers, scenarioIds), /verificar/);
      for (const scenario of cases) {
        const repo = db ? new PostgresPracticeRepository(db.database, scenario) : new FilePracticeRepository(file, 'cases');
        const identity = { participant_id: participant.participant_id, participant_key: key, case_run_id: randomUUID() };
        const call = (action: object) => executePractice(repo, { ...identity, ...action }, scenario, caseDemoRequirements[scenario.id]);
        const start = await call({ action: 'start' });
        assert.equal(start.scenario_id, scenario.id);
        await assert.rejects(call({ action: 'feedback', satisfaction: 4, principal_difficulty: 'Texto' }), /Envía los requisitos/);
        const generated = await call({ action: 'generate' });
        assert.deepEqual(generated.generation!.requirements.map(item => item.text), caseDemoRequirements[scenario.id]);
        const regeneration = { action: 'regenerate', request_id: randomUUID(), base_generation_id: generated.generation!.id };
        const regenerated = await call(regeneration);
        assert.deepEqual(await call(regeneration), regenerated);
        const requirements = regenerated.generation!.requirements.map((item, index) => ({ ...item, text: index === 0 ? 'Texto final modificado por el estudiante.' : item.text }));
        const final = await call({ action: 'finish', generation_id: regenerated.generation!.id, requirements });
        assert.equal(final.requirements_edited, 1);
        assert.equal(final.regenerations, 1);
        assert.deepEqual(final.generations[0], generated.generation);
        assert.equal(final.start_timestamp, start.start_timestamp);
        await assert.rejects(call({ action: 'feedback', satisfaction: 4, principal_difficulty: '   ' }));
        await assert.rejects(call({ action: 'feedback', satisfaction: 4, principal_difficulty: 'x'.repeat(3001) }));
        for (const satisfaction of [undefined, 0, 6, 2.5, '4']) {
          await assert.rejects(call({ action: 'feedback', satisfaction, principal_difficulty: 'Ninguna' }));
        }
        const response = await call({ action: 'feedback', satisfaction: 4, principal_difficulty: 'Identificar requisitos incompletos.' });
        assert.equal(response.feedback!.satisfaction, 4);
        assert.equal(response.feedback!.questionnaire_version, 2);
        assert.equal(response.feedback!.principal_difficulty, 'Identificar requisitos incompletos.');
        assert.ok(response.feedback!.submitted_at >= final.finish_timestamp!);
        assert.equal(response.finish_timestamp, final.finish_timestamp);
        assert.deepEqual(response.final_requirements, final.final_requirements);
        assert.deepEqual(await call({ action: 'feedback', satisfaction: 4, principal_difficulty: 'No sobrescribir' }), response);

        const wrongScenario = cases.find(item => item.id !== scenario.id)!;
        await assert.rejects(executePractice(repo, { ...identity, action: 'start' }, wrongScenario), /otro escenario/);
        if (!db) {
          const saved = JSON.parse(await readFile(join(directory, 'cases', `${identity.case_run_id}.json`), 'utf8'));
          assert.deepEqual(saved.final_requirements, requirements);
          assert.equal(saved.scenario_id, scenario.id);
          assert.deepEqual(saved.feedback, response.feedback);
        }
      }
      const [survey, duplicate] = await Promise.all([
        surveyRepo.submit(surveyIdentity, surveyAnswers, scenarioIds),
        surveyRepo.submit(surveyIdentity, surveyAnswers, scenarioIds),
      ]);
      assert.deepEqual(survey, duplicate);
      assert.equal(survey.open_comment, surveyAnswers.open_comment);
      assert.equal(survey.participant_id, participant.participant_id);
      assert.deepEqual(await surveyRepo.submit(surveyIdentity, { ...surveyAnswers, open_comment: 'No sobrescribir' }, scenarioIds), survey);
      if (!db) {
        assert.deepEqual(JSON.parse(await readFile(join(directory, 'final-surveys', `${participant.participant_id}.json`), 'utf8')), survey);
      }
      if (db) {
        assert.equal((await db.database.query('SELECT * FROM final_surveys')).rows.length, 1);
        await assert.rejects(db.database.query('UPDATE final_surveys SET ease_of_use = 6'));
        const rows = (await db.database.query('SELECT * FROM case_evaluation_results')).rows;
        assert.equal(rows.length, 3);
        assert.equal(new Set(rows.map(row => row.scenario_id)).size, 3);
        for (const row of rows) {
          assert.equal(row.status, 'completed');
          assert.equal(row.requirements_edited, 1);
          assert.equal(row.regeneration_count, 1);
        }
        const feedbackRows = (await db.database.query('SELECT * FROM scenario_feedback')).rows;
        assert.equal(feedbackRows.length, 3);
        assert.ok(feedbackRows.every(row => row.satisfaction === 4 && row.questionnaire_version === 2));
        await assert.rejects(db.database.query('UPDATE scenario_feedback SET satisfaction = 0'));
        await assert.rejects(db.database.query('UPDATE scenario_feedback SET satisfaction = NULL'));
        const generations = (await db.database.query('SELECT * FROM generations')).rows;
        assert.equal(generations.length, 6);
        assert.ok(generations.every(row => row.model_id === 'case-demo'));
      }
    } finally { await db?.close(); await rm(directory, { recursive: true, force: true }); }
  });
}


test('legacy feedback retains an absent rating while version two requires a score', () => {
  const original = { questionnaire_version: 1, principal_difficulty: 'Ninguna', submitted_at: '2026-09-24T12:00:00.000Z' };
  assert.equal(scenarioFeedbackSchema.parse(original).satisfaction, null);
  assert.equal(scenarioFeedbackSchema.safeParse({ ...original, questionnaire_version: 2 }).success, false);
  for (const satisfaction of [1, 2, 3, 4, 5]) {
    assert.equal(scenarioFeedbackSchema.parse({ ...original, questionnaire_version: 2, satisfaction }).satisfaction, satisfaction);
  }
});
