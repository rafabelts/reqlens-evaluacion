import { allowedOrigin } from '@/server/request-origin';
import { resolve } from 'node:path';
import { finalSurveyRequestSchema } from '@/features/final-survey/schema';
import { getCases } from '@/server/cases/catalog';
import { getDatabase } from '@/server/db/postgres';
import { FileFinalSurveyRepository } from '@/server/final-survey/file-repository';
import { PostgresFinalSurveyRepository } from '@/server/final-survey/postgres-repository';
import { FinalSurveyError } from '@/server/final-survey/repository';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (process.env.APP_MODE === 'sandbox') return new Response(null, { status: 404 });
  if (!allowedOrigin(request)) return Response.json({ error: 'Origen de solicitud no permitido.' }, { status: 403 });
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 16000) return Response.json({ error: 'La respuesta es demasiado larga.' }, { status: 413 });
    body = JSON.parse(raw);
  } catch { return Response.json({ error: 'La solicitud no es válida.' }, { status: 400 }); }
  const parsed = finalSurveyRequestSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Responde las tres valoraciones del 1 al 5 y revisa la longitud del comentario.' }, { status: 400 });
  try {
    const provider = process.env.DATABASE_PROVIDER ?? 'file';
    if (!['file', 'postgres'].includes(provider)) throw new Error('Proveedor de datos inválido.');
    const repository = provider === 'postgres' ? new PostgresFinalSurveyRepository(getDatabase()) : new FileFinalSurveyRepository(resolve(process.env.PARTICIPANTS_FILE || './data/participants.json'));
    const survey = await repository.submit(parsed.data, parsed.data.answers, (await getCases()).map(scenario => scenario.id));
    return Response.json({ survey }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof FinalSurveyError) return Response.json({ error: error.message }, { status: error.status });
    console.error('Error al guardar encuesta final:', error);
    return Response.json({ error: 'No pudimos guardar la encuesta. Inténtalo de nuevo; tus respuestas siguen aquí.' }, { status: 503 });
  }
}
