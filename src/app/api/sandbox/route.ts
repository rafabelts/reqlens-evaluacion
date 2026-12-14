import { ZodError } from 'zod';
import { allowedOrigin } from '@/server/request-origin';
import { generationJob } from '@/server/inference/jobs';
import { SandboxError, sandboxRequestSchema, enterSandbox, sandboxOverview, createSandboxRun, generateSandboxRun, saveSandboxRun } from '@/server/sandbox/service';

export const runtime = 'nodejs';
export const maxDuration = 300;

function tokenFrom(request: Request) {
  return request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
}
function errorResponse(error: unknown) {
  if (error instanceof SandboxError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return Response.json({ error: error.issues[0]?.message ?? 'Solicitud inválida.' }, { status: 400 });
  console.error('Error en el sandbox:', error);
  return Response.json({ error: 'No pudimos completar la operación. Inténtalo de nuevo.' }, { status: 503 });
}

export async function GET(request: Request) {
  if (process.env.APP_MODE !== 'sandbox') return new Response(null, { status: 404 });
  try { return Response.json(await sandboxOverview(tokenFrom(request)), { headers: { 'Cache-Control': 'no-store' } }); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  if (process.env.APP_MODE !== 'sandbox') return new Response(null, { status: 404 });
  if (!allowedOrigin(request)) return Response.json({ error: 'Origen no permitido.' }, { status: 403 });
  try {
    const raw = await request.text();
    if (raw.length > 20000) return Response.json({ error: 'La solicitud es demasiado grande.' }, { status: 413 });
    const input = sandboxRequestSchema.parse(JSON.parse(raw));
    if (input.action === 'enter') return Response.json(await enterSandbox(input.code, input.alias), { status: 201 });
    const token = tokenFrom(request);
    if (input.action === 'create') return Response.json(await createSandboxRun(token, input.description), { status: 201 });
    if (input.action === 'generate') {
      if ((process.env.SANDBOX_INFERENCE_PROVIDER ?? 'local') === 'local') {
        const result = await generationJob(
          [token, input.run_id, input.request_id],
          () => generateSandboxRun(token, input.run_id, input.request_id),
        );
        if (!result) return Response.json({ pending: true }, { status: 202, headers: { 'Cache-Control': 'no-store', 'Retry-After': '2' } });
        if ('error' in result) throw result.error;
        return Response.json(result.run);
      }
      return Response.json(await generateSandboxRun(token, input.run_id, input.request_id));
    }
    return Response.json(await saveSandboxRun(token, input.run_id, input.requirements));
  } catch (error) { return errorResponse(error); }
}
