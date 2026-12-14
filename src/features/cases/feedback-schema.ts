import { z } from 'zod';

export const difficultySchema = z.string().trim().min(1, 'Describe la dificultad o escribe «Ninguna».').max(3000, 'Usa un máximo de 3000 caracteres.');
export const satisfactionSchema = z.number().int().min(1, 'Selecciona tu nivel de satisfacción.').max(5);
export const feedbackAnswerSchema = z.object({ principal_difficulty: difficultySchema, satisfaction: satisfactionSchema });
export type FeedbackAnswer = z.infer<typeof feedbackAnswerSchema>;
const common = { principal_difficulty: difficultySchema, submitted_at: z.iso.datetime() };
export const scenarioFeedbackSchema = z.discriminatedUnion('questionnaire_version', [
  z.object({ ...common, questionnaire_version: z.literal(1), satisfaction: z.null().default(null) }),
  z.object({ ...common, questionnaire_version: z.literal(2), satisfaction: satisfactionSchema }),
]);
