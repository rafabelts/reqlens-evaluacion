import { z } from 'zod';

const rating = z.number().int().min(1, 'Responde todas las preguntas de valoración.').max(5);
export const finalSurveyAnswersSchema = z.object({
  overall_satisfaction: rating,
  perceived_usefulness: rating,
  ease_of_use: rating,
  open_comment: z.string().trim().max(3000, 'Usa un máximo de 3000 caracteres.').default(''),
}).strict();
export const finalSurveyRequestSchema = z.object({
  participant_id: z.string().regex(/^P\d{3,}$/), participant_key: z.uuid(),
  answers: finalSurveyAnswersSchema,
}).strict();
export type FinalSurveyAnswers = z.infer<typeof finalSurveyAnswersSchema>;
export type SurveyIdentity = Pick<z.infer<typeof finalSurveyRequestSchema>, 'participant_id' | 'participant_key'>;
export const savedFinalSurveySchema = finalSurveyAnswersSchema.extend({
  participant_id: z.string().regex(/^P\d{3,}$/), questionnaire_version: z.literal(1), submitted_at: z.iso.datetime(),
});
export type SavedFinalSurvey = z.infer<typeof savedFinalSurveySchema>;
