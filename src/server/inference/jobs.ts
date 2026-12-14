import { createHash } from 'node:crypto';
type Result<T> = { run: T } | { error: unknown };
const state = globalThis as typeof globalThis & { generationJobs?: Map<string, Promise<Result<unknown>>> };
const jobs = state.generationJobs ??= new Map();

// Polling keeps each HTTP request short, including behind a temporary tunnel.
export async function generationJob<T>(key: unknown, work: () => Promise<T>): Promise<Result<T> | null> {
  const id = createHash('sha256').update(JSON.stringify(key)).digest('hex');
  let job = jobs.get(id) as Promise<Result<T>> | undefined;
  if (!job) {
    job = work().then(run => ({ run }), error => ({ error }));
    jobs.set(id, job);
    void job.then(() => { const timer = setTimeout(() => { if (jobs.get(id) === job) jobs.delete(id); }, 60000); timer.unref(); });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([job, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 1000); })]);
    if (result && 'error' in result) jobs.delete(id);
    return result;
  }
  finally { clearTimeout(timer); }
}
