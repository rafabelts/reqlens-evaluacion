import { z } from 'zod';

// Explicit replacement invitations preserve the intended group of an incomplete run.
const assignmentSchema = z.record(z.uuid(), z.enum(['A', 'B']));
export function invitationGroup(requestId: string): 'A' | 'B' | undefined {
  const configured = process.env.PILOT_GROUP_ASSIGNMENTS;
  if (!configured) return undefined;
  return assignmentSchema.parse(JSON.parse(configured))[requestId];
}
