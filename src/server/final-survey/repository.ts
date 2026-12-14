import type { FinalSurveyAnswers, SavedFinalSurvey, SurveyIdentity } from '../../features/final-survey/schema';
export interface FinalSurveyRepository {
  submit(identity: SurveyIdentity, answers: FinalSurveyAnswers, scenarioIds: string[]): Promise<SavedFinalSurvey>;
}
export class FinalSurveyError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
