import type { Scenario } from '../../features/cases/scenario';
import type { Database } from '../db/database';
import { practiceScenario } from '../../features/practice/scenario';
import { practiceRunSchema, type PracticeIdentity, type PracticeRun } from '../../features/practice/schema';
import { PracticeError, type PracticeRepository } from './service';

const iso = (value: unknown) => value ? new Date(value as string | Date).toISOString() : null;

export class PostgresPracticeRepository implements PracticeRepository {
  constructor(private readonly database: Database, private readonly scenario: Scenario = practiceScenario) {}
  async mutate(identity: PracticeIdentity, work: (run: PracticeRun | null, group: 'A' | 'B') => PracticeRun | Promise<PracticeRun>) {
    return this.database.transaction(async client => {
      const { rows: [participant] } = await client.query(
        'SELECT participant_id, study_group FROM participants WHERE participant_id = $1 AND request_id = $2 FOR UPDATE',
        [identity.participant_id, identity.participant_key],
      );
      if (!participant) throw new PracticeError('No se pudo verificar tu registro.', 403);
      const { rows: [row] } = await client.query('SELECT * FROM case_runs WHERE case_run_id = $1', [identity.case_run_id]);
      if (row && (row.participant_id !== identity.participant_id || row.scenario_id !== this.scenario.id)) {
        throw new PracticeError('Esta práctica pertenece a otro registro.', 403);
      }
      let previous: PracticeRun | null = null;
      if (row) {
        const { rows: [feedback] } = await client.query('SELECT * FROM scenario_feedback WHERE case_run_id = $1', [identity.case_run_id]);
        const { rows: storedGenerations } = await client.query('SELECT * FROM generations WHERE case_run_id = $1 ORDER BY generation_number', [identity.case_run_id]);
        const generations = storedGenerations.map(g => ({ id: g.generation_id, request_id: g.request_id, started_at: iso(g.generation_started_at), completed_at: iso(g.generation_completed_at), original_model_output: g.original_model_output, requirements: g.requirements, ...((g.model_config as { mode?: string } | null)?.mode === 'local' ? { metadata: { model_id: g.model_id, model_version: g.model_version, prompt_version: g.prompt_version, prompt_text: g.prompt_text, model_config: g.model_config } } : {}) }));
        previous = practiceRunSchema.parse({
          case_run_id: row.case_run_id, participant_id: row.participant_id, scenario_id: row.scenario_id,
          start_timestamp: iso(row.start_timestamp), finish_timestamp: iso(row.finish_timestamp),
          generation: generations.at(-1) ?? null, generations,
          feedback: feedback ? { questionnaire_version: feedback.questionnaire_version, satisfaction: feedback.satisfaction, principal_difficulty: feedback.principal_difficulty, submitted_at: iso(feedback.submitted_at) } : null,
          final_requirements: row.final_requirements, final_student_output: row.final_student_output,
          requirements_edited: row.requirements_edited ?? 0, requirements_deleted: row.requirements_deleted ?? 0,
          requirements_added: row.requirements_added ?? 0, regenerations: Math.max(0, generations.length - 1),
        });
      }
      const next = practiceRunSchema.parse(await work(previous, participant.study_group as 'A' | 'B'));
      if (!previous) {
        await client.query(`INSERT INTO scenarios (scenario_id, version, title, instructions) VALUES ($1,$2,$3,$4)
          ON CONFLICT (scenario_id, version) DO NOTHING`,
        [this.scenario.id, this.scenario.version, this.scenario.title, this.scenario.description.join('\n\n')]);
        await client.query(`INSERT INTO case_runs (case_run_id, participant_id, scenario_id, scenario_version, start_timestamp)
          VALUES ($1,$2,$3,$4,$5)`, [next.case_run_id, next.participant_id, this.scenario.id, this.scenario.version, next.start_timestamp]);
      }
      if (next.generation && next.generation.id !== previous?.generation?.id) {
        const g = next.generation;
        const meta = g.metadata;
        await client.query(`INSERT INTO generations (generation_id, case_run_id, generation_number, request_id,
          model_id, model_version, prompt_version, prompt_text, model_config, status, generation_started_at,
          generation_completed_at, original_model_output, requirements)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'completed',$10,$11,$12,$13)`,
        [g.id, next.case_run_id, next.generations.length, g.request_id ?? g.id,
          meta?.model_id ?? (this.scenario.id === 'PRACTICE-001' ? 'practice-demo' : 'case-demo'),
          meta?.model_version ?? '1', meta?.prompt_version ?? `${this.scenario.id}-v${this.scenario.version}`,
          meta?.prompt_text ?? this.scenario.description.join('\n\n'), JSON.stringify(meta?.model_config ?? { mode: 'demo' }),
          g.started_at, g.completed_at, g.original_model_output, JSON.stringify(g.requirements)]);
      }
      if (next.finish_timestamp && !previous?.finish_timestamp) {
        await client.query(`UPDATE case_runs SET status = 'completed', finish_timestamp = $2,
          accepted_generation_id = $3, final_student_output = $4, final_requirements = $5 WHERE case_run_id = $1`,
        [next.case_run_id, next.finish_timestamp, next.generation!.id, next.final_student_output, JSON.stringify(next.final_requirements)]);
      }
      if (next.feedback && !previous?.feedback) {
        await client.query(`INSERT INTO scenario_feedback (case_run_id, questionnaire_version, principal_difficulty, submitted_at, satisfaction)
          VALUES ($1,$2,$3,$4,$5)`, [next.case_run_id, next.feedback.questionnaire_version, next.feedback.principal_difficulty, next.feedback.submitted_at, next.feedback.satisfaction]);
      }
      return next;
    });
  }
}
