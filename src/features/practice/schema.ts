import { z } from 'zod';
import { difficultySchema, satisfactionSchema, scenarioFeedbackSchema } from '../cases/feedback-schema';

export const requirementSchema = z.object({
  id: z.string().min(1).max(100).refine(value => value.trim().length > 0),
  text: z.string().max(3000).refine(value => value.trim().length > 0, 'Completa el texto de todos los requisitos.'),
}).strict();
export const requirementsSchema = z.array(requirementSchema).min(1, 'Añade al menos un requisito.').max(50)
  .refine(items => new Set(items.map(item => item.id)).size === items.length, 'Los identificadores deben ser únicos.');
export type Requirement = z.infer<typeof requirementSchema>;
export const identitySchema = z.object({
  participant_id: z.string().regex(/^P\d{3,}$/), participant_key: z.uuid(), case_run_id: z.uuid(),
});
export type PracticeIdentity = z.infer<typeof identitySchema>;
export const practiceRequestSchema = z.discriminatedUnion('action', [
  identitySchema.extend({ action: z.literal('feedback'), principal_difficulty: difficultySchema, satisfaction: satisfactionSchema }).strict(),
  identitySchema.extend({ action: z.literal('start') }).strict(),
  identitySchema.extend({ action: z.literal('generate') }).strict(),
  identitySchema.extend({ action: z.literal('regenerate'), request_id: z.uuid(), base_generation_id: z.uuid() }).strict(),
  identitySchema.extend({ action: z.literal('finish'), requirements: requirementsSchema, generation_id: z.uuid().optional() }).strict(),
]);
export const generationSchema = z.object({
  id: z.uuid(), request_id: z.uuid().optional(), started_at: z.iso.datetime(), completed_at: z.iso.datetime(),
  original_model_output: z.string(), requirements: requirementsSchema,
  metadata: z.object({ model_id: z.string(), model_version: z.string(), prompt_version: z.string(),
    prompt_text: z.string(), model_config: z.record(z.string(), z.unknown()), }).optional(),
});
export const practiceRunSchema = z.object({
  case_run_id: z.uuid(), participant_id: z.string(), scenario_id: z.string().regex(/^(PRACTICE-001|CASE-00[123])$/),
  start_timestamp: z.iso.datetime(), finish_timestamp: z.iso.datetime().nullable(),
  generation: generationSchema.nullable(), generations: z.array(generationSchema).default([]), final_requirements: requirementsSchema.nullable(),
  final_student_output: z.string().nullable(),
  feedback: scenarioFeedbackSchema.nullable().default(null),
  requirements_edited: z.number().int().nonnegative(), requirements_deleted: z.number().int().nonnegative(),
  requirements_added: z.number().int().nonnegative(), regenerations: z.number().int().nonnegative(),
}).transform(run => ({ ...run, generations: run.generations.length ? run.generations : run.generation ? [run.generation] : [] }));
export type PracticeRun = z.infer<typeof practiceRunSchema>;

export function countChanges(original: Requirement[], final: Requirement[]) {
  const before = new Map(original.map(item => [item.id, item.text]));
  const after = new Map(final.map(item => [item.id, item.text]));
  return {
    requirements_edited: final.filter(item => before.has(item.id) && before.get(item.id) !== item.text).length,
    requirements_deleted: original.filter(item => !after.has(item.id)).length,
    requirements_added: final.filter(item => !before.has(item.id)).length,
  };
}
