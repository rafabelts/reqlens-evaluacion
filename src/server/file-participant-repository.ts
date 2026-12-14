import { invitationGroup } from './invitation-group';
import { mkdir, readFile, writeFile, rename, open, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { profileSchema, type Profile, type Participant } from '../features/participants/schema';
import type { ParticipantRepository } from './participant-repository';

const recordSchema = z.object({ request_id: z.uuid(), participant: z.object({
  participant_id: z.string().regex(/^P\d{3,}$/), group: z.enum(['A', 'B']), created_at: z.iso.datetime(),
}).and(profileSchema.loose()) });
const databaseSchema = z.object({ version: z.literal(1), records: z.array(recordSchema) });

/** Local filesystem adapter. Lock and atomic rename protect concurrent local requests. */
export class FileParticipantRepository implements ParticipantRepository {
  constructor(private readonly path: string) {}
  async create(profile: Profile, requestId: string): Promise<Participant> {
    await mkdir(dirname(this.path), { recursive: true });
    const lockPath = `${this.path}.lock`;
    let lock;
    for (let attempt = 0; attempt < 100; attempt++) {
      try { lock = await open(lockPath, 'wx', 0o600); break; }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    if (!lock) throw new Error('No fue posible obtener el bloqueo de almacenamiento.');
    try {
      let database: z.infer<typeof databaseSchema> = { version: 1, records: [] };
      try { database = databaseSchema.parse(JSON.parse(await readFile(this.path, 'utf8'))); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      const existing = database.records.find(record => record.request_id === requestId);
      if (existing) return existing.participant;
      const countA = database.records.filter(record => record.participant.group === 'A').length;
      const countB = database.records.length - countA;
      const nextId = Math.max(0, ...database.records.map(record => Number(record.participant.participant_id.slice(1)))) + 1;
      const participant: Participant = {
        ...profile,
        participant_id: `P${String(nextId).padStart(3, '0')}`,
        group: invitationGroup(requestId) ?? (countA === countB ? (randomInt(2) === 0 ? 'A' : 'B') : countA < countB ? 'A' : 'B'),
        created_at: new Date().toISOString(),
      };
      database.records.push({ request_id: requestId, participant });
      const temporaryPath = `${this.path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporaryPath, JSON.stringify(database, null, 2) + '\n', { mode: 0o600 });
        await rename(temporaryPath, this.path);
      } finally { await unlink(temporaryPath).catch(() => {}); }
      return participant;
    } finally { await lock.close(); await unlink(lockPath); }
  }
}
