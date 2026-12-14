import { allowedOrigin } from '@/server/request-origin';
import { submissionSchema } from '@/features/participants/schema';
import { participants } from '@/server/repositories';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (process.env.APP_MODE === 'sandbox') return new Response(null, { status: 404 });
  if (!allowedOrigin(request)) {
    return Response.json({ error: 'Origen de solicitud no permitido.' }, { status: 403 });
  }
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return Response.json({ error: 'La solicitud es demasiado grande.' }, { status: 413 });
    body = JSON.parse(raw);
  } catch { return Response.json({ error: 'La solicitud no es válida.' }, { status: 400 }); }
  const result = submissionSchema.safeParse(body);
  if (!result.success) return Response.json({ error: 'Revisa los campos del cuestionario.', issues: result.error.flatten() }, { status: 400 });
  if (process.env.PILOT_INVITATIONS && !process.env.PILOT_INVITATIONS.split(',').includes(result.data.request_id)) {
    return Response.json({ error: 'Utiliza tu enlace personal de invitación para participar en el piloto.' }, { status: 403 });
  }
  try {
    const participant = await participants.create(result.data.profile, result.data.request_id);
    return Response.json({ participant_id: participant.participant_id }, { status: 201 });
  } catch (error) {
    console.error('Error al guardar participante:', error);
    return Response.json({ error: 'No pudimos guardar tu perfil. Inténtalo de nuevo; tus respuestas siguen aquí.' }, { status: 503 });
  }
}
