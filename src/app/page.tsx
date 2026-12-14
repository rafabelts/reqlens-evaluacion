import { Evaluation } from '@/features/participants/evaluation';
import { Sandbox } from '@/features/sandbox/sandbox';
import { getCases } from '@/server/cases/catalog';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (process.env.APP_MODE === 'sandbox') return <Sandbox/>;
  return <Evaluation demo={process.env.INFERENCE_PROVIDER !== 'local'} pilot={!!process.env.PILOT_INVITATIONS} cases={await getCases()}/>;
}
