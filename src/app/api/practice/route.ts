import { practiceScenario } from '@/features/practice/scenario';
import { handleCaseRequest } from '@/server/cases/handle-request';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (process.env.APP_MODE === 'sandbox') return new Response(null, { status: 404 });
  return handleCaseRequest(request, practiceScenario);
}
