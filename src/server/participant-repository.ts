import type { Participant, Profile } from '../features/participants/schema';

export interface ParticipantRepository {
  create(profile: Profile, requestId: string): Promise<Participant>;
}
