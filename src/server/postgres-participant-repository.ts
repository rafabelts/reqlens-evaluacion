import { invitationGroup } from './invitation-group';
import { randomInt } from 'node:crypto';
import { profileSchema, type Participant, type Profile } from '../features/participants/schema';
import type { ParticipantRepository } from './participant-repository';
import type { Database } from './db/database';

type ParticipantRow = Profile & { participant_id: string; study_group: 'A' | 'B'; created_at: Date | string };
function toParticipant(row: ParticipantRow): Participant {
  return {
    participant_id: row.participant_id, group: row.study_group,
    semester: row.semester, ears_experience: row.ears_experience,
    requirements_experience: row.requirements_experience,
    llm_usage: row.llm_usage, llm_usage_purpose: row.llm_usage_purpose,
    created_at: new Date(row.created_at).toISOString(),
  };
}

export class PostgresParticipantRepository implements ParticipantRepository {
  constructor(private readonly database: Database) {}
  async create(input: Profile, requestId: string): Promise<Participant> {
    const profile = profileSchema.parse(input);
    return this.database.transaction(async client => {
      // One locked allocation row serializes assignment across all app instances.
      const { rows: [allocation] } = await client.query<{ next_number: number }>(
        'SELECT next_number FROM participant_allocation WHERE singleton = true FOR UPDATE',
      );
      if (!allocation) throw new Error('Ejecuta las migraciones de PostgreSQL antes de registrar participantes.');
      const { rows: [existing] } = await client.query<ParticipantRow>(
        'SELECT * FROM participants WHERE request_id = $1', [requestId],
      );
      if (existing) return toParticipant(existing);
      const { rows: [counts] } = await client.query<{ a: number; b: number }>(
        `SELECT count(*) FILTER (WHERE study_group = 'A')::int AS a,
                count(*) FILTER (WHERE study_group = 'B')::int AS b FROM participants`,
      );
      const group = invitationGroup(requestId) ?? (counts.a === counts.b ? (randomInt(2) === 0 ? 'A' : 'B') : counts.a < counts.b ? 'A' : 'B');
      const id = `P${String(allocation.next_number).padStart(3, '0')}`;
      const { rows: [row] } = await client.query<ParticipantRow>(
        `INSERT INTO participants (participant_id, request_id, study_group, semester,
          ears_experience, requirements_experience, llm_usage, llm_usage_purpose)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [id, requestId, group, profile.semester, profile.ears_experience,
          profile.requirements_experience, profile.llm_usage, profile.llm_usage_purpose],
      );
      await client.query('UPDATE participant_allocation SET next_number = next_number + 1 WHERE singleton = true');
      return toParticipant(row);
    });
  }
}
