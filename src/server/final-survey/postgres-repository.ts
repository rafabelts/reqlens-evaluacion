import { savedFinalSurveySchema, type FinalSurveyAnswers, type SurveyIdentity } from '../../features/final-survey/schema';
import type { Database } from '../db/database';
import { FinalSurveyError, type FinalSurveyRepository } from './repository';

export class PostgresFinalSurveyRepository implements FinalSurveyRepository {
  constructor(private readonly database: Database) {}
  async submit(identity: SurveyIdentity, answers: FinalSurveyAnswers, scenarioIds: string[]) {
    return this.database.transaction(async client => {
      const { rows: [participant] } = await client.query('SELECT participant_id FROM participants WHERE participant_id = $1 AND request_id = $2 FOR UPDATE', [identity.participant_id, identity.participant_key]);
      if (!participant) throw new FinalSurveyError('No se pudo verificar tu registro.', 403);
      const { rows: [existing] } = await client.query('SELECT * FROM final_surveys WHERE participant_id = $1', [identity.participant_id]);
      if (existing) return savedFinalSurveySchema.parse({ ...existing, submitted_at: new Date(existing.submitted_at as Date).toISOString() });
      const { rows } = await client.query(`SELECT DISTINCT r.scenario_id FROM case_runs r
        JOIN scenario_feedback f USING (case_run_id)
        WHERE r.participant_id = $1 AND r.status = 'completed' AND r.scenario_id = ANY($2::text[])`, [identity.participant_id, scenarioIds]);
      if (!scenarioIds.length || rows.length !== new Set(scenarioIds).size) throw new FinalSurveyError('Completa los escenarios y sus cuestionarios antes de la encuesta final.', 409);
      const { rows: [saved] } = await client.query(`INSERT INTO final_surveys
        (participant_id, questionnaire_version, overall_satisfaction, perceived_usefulness, ease_of_use, open_comment)
        VALUES ($1,1,$2,$3,$4,$5) RETURNING *`, [identity.participant_id, answers.overall_satisfaction, answers.perceived_usefulness, answers.ease_of_use, answers.open_comment]);
      return savedFinalSurveySchema.parse({ ...saved, submitted_at: new Date(saved.submitted_at as Date).toISOString() });
    });
  }
}
