import { resolve } from 'node:path';
import { FileParticipantRepository } from './file-participant-repository';
import { PostgresParticipantRepository } from './postgres-participant-repository';
import { getDatabase } from './db/postgres';
import type { ParticipantRepository } from './participant-repository';

// Resolve lazily: builds do not need a live database or production credentials.
function getParticipants(): ParticipantRepository {
  const provider = process.env.DATABASE_PROVIDER ?? 'file';
  if (provider === 'postgres') return new PostgresParticipantRepository(getDatabase());
  if (provider === 'file') return new FileParticipantRepository(resolve(process.env.PARTICIPANTS_FILE || './data/participants.json'));
  throw new Error('DATABASE_PROVIDER debe ser postgres o file.');
}
export const participants: ParticipantRepository = {
  create: (profile, requestId) => getParticipants().create(profile, requestId),
};
