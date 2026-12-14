import { readFile, mkdir, appendFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { requirementsSchema } from '../../features/practice/schema';
import { PracticeError, type RequirementGenerator } from '../practice/service';

const globalQueue = globalThis as typeof globalThis & { inferenceQueue?: Promise<unknown> };

export function completionPrompt(instruction: string, description: string) {
  return `[INST] ${instruction.trim()}\n\n${description}[/INST]`;
}

export function completionConfig(adapterScale: 0 | 1) {
  return {
    temperature: 0.3, top_p: 0.9, top_k: 40, min_p: 0, repeat_penalty: 1,
    n_predict: 1600, seed: Math.floor(Math.random() * 2147483647),
    lora: [{ id: 0, scale: adapterScale }],
    cache_prompt: false, stream: false,
  };
}

export function parseRequirements(output: string): string[] {
  const lines = output.trim().split(/\r?\n/).map(line => line.trim().replace(/^\*\*(.*)\*\*$/, '$1').replace(/^__(.*)__$/, '$1')).filter(Boolean);
  const texts: string[] = [];
  for (const line of lines) {
    if (/^(?:\d+[.)]|[-*•])\s+/.test(line)) texts.push(line.replace(/^(?:\d+[.)]|[-*•])\s+/, '').trim());
    else if (texts.length) texts[texts.length - 1] += ` ${line}`;
  }
  if (!texts.length) {
    for (const line of lines) {
      const candidate = line.replace(/^Requisito(?: EARS)?\s*:\s*/i, '').trim();
      if (/^(?:El sistema|Cuando\b|Mientras\b|Si\b|Donde\b)/i.test(candidate)
        && /\b(?:debe|deberá)\b/i.test(candidate)) texts.push(candidate);
    }
  }
  const valid = requirementsSchema.safeParse(texts.map(text => ({ id: randomUUID(), text })));
  if (!valid.success) throw new PracticeError('El modelo no devolvió una lista válida. Intenta generar de nuevo.', 502);
  return texts;
}

// The pilot serializes A/B requests so an adapter change cannot affect another group.
// The sandbox only uses group A, so its requests can occupy separate llama-server slots.
export const generateLocal: RequirementGenerator = async (scenario, group) => {
  const queuedAt = new Date().toISOString();
  const work = async () => {
    const manifest = JSON.parse(await readFile('.local/models/manifest.json', 'utf8'));
    const instruction = await readFile('inference/prompt.txt', 'utf8');
    const prompt = completionPrompt(instruction, scenario.description.join('\n\n'));
    const config = completionConfig(group === 'A' ? 1 : 0);
    const inferenceStarted = new Date().toISOString();
    const base = process.env.INFERENCE_URL || 'http://127.0.0.1:8080';
    let response;
    try {
      response = await fetch(`${base}/completion`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, ...config }), signal: AbortSignal.timeout(240000),
      });
    } catch { throw new PracticeError('La inferencia local no está disponible. Avisa al equipo y vuelve a intentarlo.', 503); }
    if (!response.ok) throw new PracticeError('El modelo no pudo procesar la solicitud. Inténtalo de nuevo.', 503);
    const output = await response.json();
    if (typeof output.content !== 'string' || output.truncated || output.stop_type === 'limit' || output.stopped_limit) {
      throw new PracticeError('La generación quedó incompleta. Avisa al equipo para revisar el límite de salida.', 502);
    }
    const appliedAdapter = output.generation_settings?.lora?.find((adapter: { id: number; scale: number }) => adapter.id === 0);
    if (Number(appliedAdapter?.scale ?? 0) !== config.lora[0].scale) throw new PracticeError('No se pudo verificar el modelo asignado. Avisa al equipo.', 503);
    let texts: string[];
    try { texts = parseRequirements(output.content); }
    catch (error) {
      await mkdir('.local/logs', { recursive: true });
      await appendFile('.local/logs/inference-errors.jsonl', JSON.stringify({ timestamp: new Date().toISOString(), scenario_id: scenario.id, group, prompt, config, output }) + '\n', { mode: 0o600 });
      throw error;
    }
    return {
      original_model_output: output.content, texts,
      metadata: {
        model_id: group === 'A' ? manifest.adapter.repo : manifest.base_model,
        model_version: group === 'A' ? manifest.adapter.revision : manifest.base.revision,
        prompt_version: 'pilot-v1', prompt_text: prompt,
        model_config: { ...config, mode: 'local', engine: 'llama.cpp', manifest,
          queued_at: queuedAt, inference_started_at: inferenceStarted, inference_completed_at: new Date().toISOString(),
          actual_generation_settings: output.generation_settings ?? null, timings: output.timings ?? null },
      },
    };
  };
  if (process.env.APP_MODE === 'sandbox') return work();
  const job = (globalQueue.inferenceQueue ?? Promise.resolve()).then(work);
  globalQueue.inferenceQueue = job.catch(() => {});
  return job;
};
