import { z } from 'zod';

export const frequencies = [
  { value: 'Never', label: 'Nunca' },
  { value: 'Sometimes', label: 'A veces' },
  { value: 'Frequently', label: 'Frecuentemente' },
  { value: 'Daily', label: 'A diario' },
] as const;
const frequency = z.enum(['Never', 'Sometimes', 'Frequently', 'Daily'], { error: 'Selecciona una frecuencia.' });
export const profileSchema = z.object({
  semester: z.number().int().min(1, 'Indica un semestre válido.').max(20, 'Indica un semestre entre 1 y 20.'),
  ears_experience: frequency,
  requirements_experience: z.number().int().min(1).max(5),
  llm_usage: frequency,
  llm_usage_purpose: z.string().trim().max(1000, 'Usa un máximo de 1000 caracteres.').default(''),
}).strict();
export const submissionSchema = z.object({ request_id: z.uuid(), profile: profileSchema }).strict();
export type Profile = z.infer<typeof profileSchema>;
export type Participant = Profile & { participant_id: string; group: 'A' | 'B'; created_at: string };
