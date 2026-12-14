import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { practiceRunSchema, type PracticeIdentity, type PracticeRun } from '../../features/practice/schema';
import { PracticeError, type PracticeRepository } from './service';

export class FilePracticeRepository implements PracticeRepository {
  constructor(private readonly participantsFile: string, private readonly directoryName: 'practice' | 'cases' = 'practice') {}
  async mutate(identity: PracticeIdentity, work: (run: PracticeRun | null, group: 'A' | 'B') => PracticeRun | Promise<PracticeRun>) {
    const participants = JSON.parse(await readFile(this.participantsFile, 'utf8')) as {
      records: { request_id: string; participant: { participant_id: string; group: 'A' | 'B' } }[];
    };
    const participant = participants.records.find(row => row.request_id === identity.participant_key && row.participant.participant_id === identity.participant_id)?.participant;
    if (!participant) {
      throw new PracticeError('No se pudo verificar tu registro.', 403);
    }
    const directory = join(dirname(this.participantsFile), this.directoryName);
    await mkdir(directory, { recursive: true });
    const path = join(directory, `${identity.case_run_id}.json`);
    let lock;
    for (let attempt = 0; attempt < 18000; attempt++) {
      try { lock = await open(`${path}.lock`, 'wx', 0o600); break; }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    if (!lock) throw new Error('Almacenamiento ocupado.');
    try {
      let previous: PracticeRun | null = null;
      try { previous = practiceRunSchema.parse(JSON.parse(await readFile(path, 'utf8'))); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (previous && previous.participant_id !== identity.participant_id) throw new PracticeError('Esta práctica pertenece a otro registro.', 403);
      const next = practiceRunSchema.parse(await work(previous, participant.group));
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
        await rename(temporary, path);
      } finally { await unlink(temporary).catch(() => {}); }
      return next;
    } finally { await lock.close(); await unlink(`${path}.lock`); }
  }
}
