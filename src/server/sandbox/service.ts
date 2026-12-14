import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { getDatabase } from '../db/postgres';
import { completionConfig, completionPrompt, generateLocal, parseRequirements } from '../inference/local';
import type { Requirement } from '../../features/practice/schema';
import { requirementsSchema } from '../../features/practice/schema';

const descriptionSchema = z.string().trim().min(50, 'Escribe al menos 50 caracteres.').max(10000);
export const sandboxRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('enter'), code: z.string().min(1).max(128), alias: z.string().trim().min(1).max(60) }).strict(),
  z.object({ action: z.literal('create'), description: descriptionSchema }).strict(),
  z.object({ action: z.literal('generate'), run_id: z.uuid(), request_id: z.uuid() }).strict(),
  z.object({ action: z.literal('save'), run_id: z.uuid(), requirements: requirementsSchema }).strict(),
]);
export type SandboxRequest = z.infer<typeof sandboxRequestSchema>;

export class SandboxError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const limit = (name: string, fallback: number) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} debe ser un entero positivo.`);
  return value;
};
const limits = () => ({ total: limit('SANDBOX_MAX_TOTAL_GENERATIONS', 120), perPerson: limit('SANDBOX_MAX_GENERATIONS_PER_PERSON', 4) });

function requireCode(code: string) {
  const configured = process.env.SANDBOX_ACCESS_CODE;
  if (!configured || configured.length < 20) throw new Error('Configura SANDBOX_ACCESS_CODE con al menos 20 caracteres.');
  const received = Buffer.from(hash(code), 'hex');
  const expected = Buffer.from(hash(configured), 'hex');
  if (!timingSafeEqual(received, expected)) throw new SandboxError('Código de acceso incorrecto.', 403);
}

export async function enterSandbox(code: string, alias: string) {
  requireCode(code);
  const token = randomBytes(32).toString('base64url');
  const sessionId = randomUUID();
  await getDatabase().query('INSERT INTO sandbox_sessions(session_id, token_hash, alias) VALUES ($1,$2,$3)', [sessionId, hash(token), alias]);
  return { token, alias, session_id: sessionId };
}

async function sessionFromToken(token: string) {
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) throw new SandboxError('Vuelve a ingresar el código de acceso.', 401);
  const { rows: [session] } = await getDatabase().query<{ session_id: string; alias: string }>(
    'SELECT session_id, alias FROM sandbox_sessions WHERE token_hash = $1', [hash(token)],
  );
  if (!session) throw new SandboxError('Tu acceso venció. Ingresa el código nuevamente.', 401);
  return session;
}

export async function sandboxOverview(token: string) {
  const session = await sessionFromToken(token);
  const { rows } = await getDatabase().query(
    `SELECT run_id, description, status, generation_count, requirements, created_at, updated_at
     FROM sandbox_runs WHERE session_id = $1 ORDER BY created_at DESC`, [session.session_id],
  );
  return { alias: session.alias, runs: rows, limits: limits() };
}

export async function createSandboxRun(token: string, description: string) {
  const session = await sessionFromToken(token);
  const runId = randomUUID();
  const { rows: [run] } = await getDatabase().query(
    `INSERT INTO sandbox_runs(run_id, session_id, description) VALUES ($1,$2,$3)
     RETURNING run_id, description, status, generation_count, requirements, created_at, updated_at`,
    [runId, session.session_id, description],
  );
  return run;
}

async function specializedRequirements(description: string): Promise<{ original_model_output: string; texts: string[]; model_id: string; model_config: Record<string, unknown> }> {
  const provider = process.env.SANDBOX_INFERENCE_PROVIDER ?? 'local';
  if (provider === 'local') {
    const generated = await generateLocal({ id: 'SANDBOX', version: 1, title: 'Descripción propia', description: [description] }, 'A');
    if (!generated.metadata) throw new Error('La generación local no incluyó la versión del modelo.');
    return { original_model_output: generated.original_model_output, texts: generated.texts,
      model_id: generated.metadata.model_id, model_config: generated.metadata.model_config };
  }
  assertInferenceConfigured();
  const endpoint = process.env.SANDBOX_MODAL_URL;
  const key = process.env.SANDBOX_MODAL_KEY;
  if (!endpoint || !key) throw new Error('Configura SANDBOX_MODAL_URL y SANDBOX_MODAL_KEY.');
  const instruction = await readFile('inference/prompt.txt', 'utf8');
  const prompt = completionPrompt(instruction, description);
  const config = completionConfig(1);
  const deadline = Date.now() + 240000;
  let response: Response;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new SandboxError('La generación tardó demasiado. Inténtalo más tarde.', 503);
    response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ prompt, ...config }), signal: AbortSignal.timeout(remaining), cache: 'no-store',
    });
    if (response.status !== 429 && response.status !== 503) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(3000, Math.max(0, deadline - Date.now()))));
  }
  if (!response.ok) throw new SandboxError('El modelo no pudo generar requisitos. Inténtalo de nuevo.', 503);
  const payload = await response.json();
  if (typeof payload.content !== 'string' || payload.truncated || payload.stop_type === 'limit' || payload.stopped_limit) {
    throw new SandboxError('La generación quedó incompleta. Inténtalo de nuevo.', 502);
  }
  const applied = payload.generation_settings?.lora?.find((adapter: { id: number; scale: number }) => adapter.id === 0);
  if (Number(applied?.scale ?? 0) !== 1) throw new SandboxError('No se pudo verificar el adaptador EARS.', 503);
  const texts = parseRequirements(payload.content);
  return { original_model_output: payload.content, texts, model_id: 'rafabelts/mistral-7b-ears-v2',
    model_config: { mode: 'modal', engine: 'llama.cpp', prompt_version: 'sandbox-v1',
      model: 'mistralai/Mistral-7B-Instruct-v0.3', adapter: 'rafabelts/mistral-7b-ears-v2',
      adapter_revision: 'e9592679a57433a6c6b8b4cbb71ab73e7e076ea7', config,
      timings: payload.timings ?? null } };
}

function assertInferenceConfigured() {
  const provider = process.env.SANDBOX_INFERENCE_PROVIDER ?? 'local';
  if (provider === 'local') return;
  if (provider !== 'modal') throw new Error('SANDBOX_INFERENCE_PROVIDER debe ser local o modal.');
  if (process.env.SANDBOX_MODAL_SPEND_LIMIT_CONFIRMED !== '0') {
    throw new SandboxError('Modal está deshabilitado hasta confirmar un límite de gasto de US$0 en la cuenta.', 503);
  }
  if (!process.env.SANDBOX_MODAL_URL || !process.env.SANDBOX_MODAL_KEY) {
    throw new Error('Configura SANDBOX_MODAL_URL y SANDBOX_MODAL_KEY.');
  }
}

export async function generateSandboxRun(token: string, runId: string, requestId: string) {
  assertInferenceConfigured();
  const session = await sessionFromToken(token);
  const db = getDatabase();
  const caps = limits();
  const reservation = await db.transaction(async client => {
    await client.query('SELECT session_id FROM sandbox_sessions WHERE session_id = $1 FOR UPDATE', [session.session_id]);
    const { rows: [run] } = await client.query<{ status: string; current_request_id: string | null; description: string; generation_count: number; requirements: Requirement[] | null; updated_at: Date }>(
      'SELECT status, current_request_id, description, generation_count, requirements, updated_at FROM sandbox_runs WHERE run_id = $1 AND session_id = $2 FOR UPDATE',
      [runId, session.session_id],
    );
    if (!run) throw new SandboxError('La prueba no existe.', 404);
    if (run.status === 'saved') throw new SandboxError('Esta prueba ya está guardada. Crea otra para continuar.', 409);
    if (run.status === 'generating' && Date.now() - new Date(run.updated_at).getTime() < 300000) {
      return { pending: true as const };
    }
    if (run.current_request_id === requestId && run.status === 'generated') return { complete: true as const };
    if (run.generation_count >= 3) throw new SandboxError('Llegaste al límite de tres generaciones para esta prueba.', 429);
    const { rows: [usage] } = await client.query<{ count: number }>(
      'SELECT COALESCE(sum(generation_count), 0)::int AS count FROM sandbox_runs WHERE session_id = $1', [session.session_id],
    );
    if (usage.count >= caps.perPerson) throw new SandboxError('Llegaste al límite de generaciones de este acceso.', 429);
    const { rows: quotaRows } = await client.query(
      'UPDATE sandbox_quota SET dispatched = dispatched + 1 WHERE singleton = true AND dispatched < $1 RETURNING dispatched', [caps.total],
    );
    if (!quotaRows.length) throw new SandboxError('Se agotó el cupo de generaciones del sandbox.', 429);
    await client.query(
      `UPDATE sandbox_runs SET status = 'generating', current_request_id = $2,
       generation_count = generation_count + 1, updated_at = now() WHERE run_id = $1`, [runId, requestId],
    );
    return { description: run.description, generationNumber: run.generation_count + 1 };
  });
  if ('pending' in reservation || 'complete' in reservation) return sandboxOverview(token);
  try {
    const output = await specializedRequirements(reservation.description);
    const requirements = output.texts.map(text => ({ id: randomUUID(), text }));
    await db.transaction(async client => {
      const { rows: [run] } = await client.query<{ current_request_id: string; status: string }>(
        'SELECT current_request_id, status FROM sandbox_runs WHERE run_id = $1 FOR UPDATE', [runId],
      );
      if (run.status !== 'generating' || run.current_request_id !== requestId) return;
      await client.query(
        `INSERT INTO sandbox_generations(generation_id, run_id, request_id, generation_number,
         original_model_output, requirements, model_id, model_config)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [randomUUID(), runId, requestId, reservation.generationNumber, output.original_model_output,
          JSON.stringify(requirements), output.model_id, JSON.stringify(output.model_config)],
      );
      await client.query(
        `UPDATE sandbox_runs SET status = 'generated', requirements = $2, updated_at = now() WHERE run_id = $1`,
        [runId, JSON.stringify(requirements)],
      );
    });
    return sandboxOverview(token);
  } catch (error) {
    await db.query(
      `UPDATE sandbox_runs SET status = CASE WHEN requirements IS NULL THEN 'draft' ELSE 'generated' END,
       current_request_id = NULL, updated_at = now() WHERE run_id = $1 AND current_request_id = $2 AND status = 'generating'`,
      [runId, requestId],
    );
    throw error;
  }
}

export async function saveSandboxRun(token: string, runId: string, requirements: Requirement[]) {
  const session = await sessionFromToken(token);
  const { rows: [run] } = await getDatabase().query(
    `UPDATE sandbox_runs SET status = 'saved', requirements = $3, updated_at = now()
     WHERE run_id = $1 AND session_id = $2 AND status = 'generated'
     RETURNING run_id`, [runId, session.session_id, JSON.stringify(requirements)],
  );
  if (!run) throw new SandboxError('Genera una propuesta antes de guardar esta prueba.', 409);
  return sandboxOverview(token);
}
