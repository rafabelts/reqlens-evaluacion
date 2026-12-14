import { getCases } from '@/server/cases/catalog';
import { caseDemoRequirements } from '@/server/cases/demo';
import { handleCaseRequest } from '@/server/cases/handle-request';
export const runtime = 'nodejs';
export async function POST(request: Request, { params }: { params: Promise<{ scenarioId: string }> }) {
  if (process.env.APP_MODE === 'sandbox') return new Response(null, { status: 404 });
  const { scenarioId } = await params;
  const scenario = (await getCases()).find(item => item.id === scenarioId);
  if (!scenario) return Response.json({ error: 'El escenario no existe.' }, { status: 404 });
  return handleCaseRequest(request, scenario, caseDemoRequirements[scenario.id]);
}
