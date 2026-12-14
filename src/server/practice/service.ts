import type { Scenario } from '../../features/cases/scenario';
import { practiceScenario } from '../../features/practice/scenario';
import { randomUUID } from 'node:crypto';
import { countChanges, practiceRequestSchema, type PracticeIdentity, type PracticeRun } from '../../features/practice/schema';

export class PracticeError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}
export interface PracticeRepository {
  mutate(identity: PracticeIdentity, work: (run: PracticeRun | null, group: 'A' | 'B') => PracticeRun | Promise<PracticeRun>): Promise<PracticeRun>;
}

// A fixed practice example, deliberately identified as a demo, not an LLM result.
export const demoRequirements = [
  'El sistema deberá permitir que los estudiantes inicien sesión con su cuenta institucional.',
  'Cuando un estudiante solicite una reserva y la sala esté disponible, el sistema deberá registrar la reserva y mostrar una confirmación.',
  'Si la sala ya está reservada para el horario seleccionado, el sistema deberá informar que no está disponible.',
  'El sistema deberá permitir que un estudiante consulte sus reservas.',
  'Cuando un estudiante cancele una reserva antes de su inicio, el sistema deberá liberar la sala para ese horario.',
];

export type RequirementGenerator = (scenario: Scenario, group: 'A' | 'B') => Promise<{
  original_model_output: string; texts: string[];
  metadata: NonNullable<PracticeRun['generation']>['metadata'];
}>;

export async function executePractice(repository: PracticeRepository, input: unknown, scenario: Scenario = practiceScenario, demoTexts?: string[], generator?: RequirementGenerator) {
  const request = practiceRequestSchema.parse(input);
  return repository.mutate(request, async (existing, group) => {
    if (existing && existing.scenario_id !== scenario.id) throw new PracticeError('Esta ejecución pertenece a otro escenario.', 403);
    if (request.action === 'start') return existing ?? {
      case_run_id: request.case_run_id, participant_id: request.participant_id, scenario_id: scenario.id,
      start_timestamp: new Date().toISOString(), finish_timestamp: null,
      feedback: null, generation: null, generations: [], final_requirements: null, final_student_output: null,
      requirements_edited: 0, requirements_deleted: 0, requirements_added: 0, regenerations: 0,
    };
    if (!existing) throw new PracticeError('Primero inicia el escenario.');
    if (request.action === 'feedback') {
      if (scenario.id === 'PRACTICE-001') throw new PracticeError('El cuestionario corresponde a los escenarios de evaluación.');
      if (!existing.finish_timestamp) throw new PracticeError('Envía los requisitos antes de responder el cuestionario.');
      if (existing.feedback) return existing;
      return { ...existing, feedback: { questionnaire_version: 2, satisfaction: request.satisfaction, principal_difficulty: request.principal_difficulty, submitted_at: new Date().toISOString() } };
    }
    if (request.action === 'generate' || request.action === 'regenerate') {
      if (request.action === 'generate' && existing.generation) return existing;
      if (existing.finish_timestamp) throw new PracticeError('La entrega ya fue enviada.');
      if (request.action === 'regenerate') {
        if (existing.generations.some(g => g.request_id === request.request_id)) return existing;
        if (!existing.generation) throw new PracticeError('Primero genera los requisitos.');
        if (existing.generation.id !== request.base_generation_id) throw new PracticeError('La propuesta cambió. Actualiza el escenario antes de regenerar.');
      }
      const started_at = new Date().toISOString();
      const number = existing.generations.length;
      const output = generator ? await generator(scenario, group) : null;
      const texts = output?.texts ?? (demoTexts ? (number % 2 === 0 ? demoTexts : [...demoTexts.slice(1), demoTexts[0]]) : number % 2 === 0 ? demoRequirements : [
        'Mientras el estudiante no haya iniciado sesión con su cuenta institucional, el sistema deberá impedir que realice reservas.',
        'Cuando un estudiante seleccione una sala, fecha y horario disponibles, el sistema deberá registrar la reserva.',
        'Cuando se registre una reserva, el sistema deberá mostrar una confirmación al estudiante.',
        'Si existe una reserva para la sala y el horario seleccionados, el sistema deberá informar que la sala no está disponible.',
        'El sistema deberá permitir que cada estudiante consulte sus reservas.',
        'Cuando un estudiante cancele su reserva antes de la hora de inicio, el sistema deberá dejar disponible la sala para ese horario.',
      ]);
      const id = randomUUID();
      const generation = {
        id, request_id: request.action === 'regenerate' ? request.request_id : id,
        started_at, completed_at: new Date().toISOString(), original_model_output: output?.original_model_output ?? texts.join('\n'),
        ...(output?.metadata ? { metadata: output.metadata } : {}),
        requirements: texts.map(text => ({ id: randomUUID(), text })),
      };
      return { ...existing, generation, generations: [...existing.generations, generation], regenerations: number };
    }
    // A repeated delivery returns the original receipt; never replaces a completed run.
    if (existing.finish_timestamp) return existing;
    if (!existing.generation) throw new PracticeError('Genera los requisitos antes de enviarlos.');
    if (request.generation_id && request.generation_id !== existing.generation.id) throw new PracticeError('La propuesta cambió. Revisa la última generación antes de enviarla.');
    return {
      ...existing, finish_timestamp: new Date().toISOString(), final_requirements: request.requirements,
      final_student_output: request.requirements.map(item => item.text).join('\n'),
      ...countChanges(existing.generation.requirements, request.requirements),
    };
  });
}
