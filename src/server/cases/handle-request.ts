import { allowedOrigin } from '../request-origin';
import { generateLocal } from '../inference/local';
import { generationJob } from '../inference/jobs';
import { resolve } from 'node:path';
import type { Scenario } from '../../features/cases/scenario';
import { practiceRequestSchema } from '../../features/practice/schema';
import { FilePracticeRepository } from '../practice/file-repository';
import { PostgresPracticeRepository } from '../practice/postgres-repository';
import { executePractice, PracticeError } from '../practice/service';
import { getDatabase } from '../db/postgres';

export async function handleCaseRequest(request: Request, scenario: Scenario, demoTexts?: string[]) {
  if (!allowedOrigin(request)) {
    return Response.json({ error: 'Origen de solicitud no permitido.' }, { status: 403 });
  }
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 200000) return Response.json({ error: 'La entrega es demasiado grande.' }, { status: 413 });
    body = JSON.parse(raw);
  } catch { return Response.json({ error: 'La solicitud no es válida.' }, { status: 400 }); }
  const parsed = practiceRequestSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Revisa los requisitos: cada uno debe tener texto y un identificador único.' }, { status: 400 });
  try {
    const provider = process.env.DATABASE_PROVIDER ?? 'file';
    if (!['file', 'postgres'].includes(provider)) throw new Error('Proveedor de datos inválido.');
    const repository = provider === 'postgres' ? new PostgresPracticeRepository(getDatabase(), scenario)
      : new FilePracticeRepository(resolve(process.env.PARTICIPANTS_FILE || './data/participants.json'), scenario.id === 'PRACTICE-001' ? 'practice' : 'cases');
    const mode = process.env.INFERENCE_PROVIDER ?? 'demo';
    if (!['demo', 'local'].includes(mode)) throw new Error('Proveedor de inferencia inválido.');
    const work = () => executePractice(repository, parsed.data, scenario, demoTexts, mode === 'local' ? generateLocal : undefined);
    const generating = parsed.data.action === 'generate' || parsed.data.action === 'regenerate';
    const result = mode === 'local' && generating ? await generationJob([scenario.id, parsed.data], work) : { run: await work() };
    if (!result) return Response.json({ pending: true }, { status: 202, headers: { 'Cache-Control': 'no-store', 'Retry-After': '2' } });
    if ('error' in result) throw result.error;
    // Do not reveal model/group assignments to participants.
    const run = { ...result.run, generation: result.run.generation ? { ...result.run.generation, metadata: undefined } : null,
      generations: result.run.generations.map(g => ({ ...g, metadata: undefined })) };
    return Response.json({ run }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof PracticeError) return Response.json({ error: error.message }, { status: error.status });
    console.error('Error al guardar caso:', error);
    return Response.json({ error: 'No pudimos guardar el escenario. Inténtalo de nuevo; tus cambios siguen aquí.' }, { status: 503 });
  }
}
