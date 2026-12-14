'use client';
import { useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Button, ChoiceGroup, SectionHeading } from '@/components/ui';
import { finalSurveyAnswersSchema } from './schema';

const questions = [
  { name: 'overall_satisfaction', label: 'En general, ¿qué tan satisfecho/a estás con la herramienta?', labels: ['Nada satisfecho/a', 'Poco satisfecho/a', 'Moderadamente satisfecho/a', 'Satisfecho/a', 'Muy satisfecho/a'] },
  { name: 'perceived_usefulness', label: '¿Qué tan útil te resultó la herramienta para elaborar requisitos?', labels: ['Nada útil', 'Poco útil', 'Moderadamente útil', 'Útil', 'Muy útil'] },
  { name: 'ease_of_use', label: '¿Qué tan fácil te resultó usar la herramienta?', labels: ['Muy difícil', 'Difícil', 'Ni fácil ni difícil', 'Fácil', 'Muy fácil'] },
] as const;

export function FinalSurvey({ participantId, participantKey, onSaved }: {
  participantId: string; participantKey: string; onSaved: () => void;
}) {
  const [ratings, setRatings] = useState({ overall_satisfaction: '', perceived_usefulness: '', ease_of_use: '' });
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const answers = finalSurveyAnswersSchema.safeParse({
      overall_satisfaction: Number(ratings.overall_satisfaction), perceived_usefulness: Number(ratings.perceived_usefulness),
      ease_of_use: Number(ratings.ease_of_use), open_comment: comment,
    });
    if (!answers.success) { setError(answers.error.issues[0].message); return; }
    inFlight.current = true; setSaving(true); setError('');
    try {
      const response = await fetch('/api/final-survey', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participant_id: participantId, participant_key: participantKey, answers: answers.data }),
      }).catch(() => { throw new Error('No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.'); });
      const data = await response.json().catch(() => { throw new Error('No pudimos leer la respuesta. Inténtalo de nuevo.'); });
      if (!response.ok) throw new Error(data.error || 'No pudimos guardar la encuesta. Inténtalo de nuevo.');
      onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : 'No pudimos guardar tus respuestas. Inténtalo de nuevo.'); }
    finally { setSaving(false); inFlight.current = false; }
  }
  return <section>
    <SectionHeading eyebrow="05 — ENCUESTA FINAL" description="Piensa en tu experiencia a lo largo de todos los escenarios. No hay respuestas correctas o incorrectas.">Tu experiencia general</SectionHeading>
    <form className="profile-form" onSubmit={submit} aria-busy={saving}>
      <p className="form-note">* Preguntas obligatorias. El comentario es opcional.</p>
      <fieldset className="form-fields" disabled={saving}>
        {questions.map(question => <ChoiceGroup key={question.name} name={question.name} label={question.label}
          options={question.labels.map((label, index) => ({ value: String(index + 1), label: `${index + 1} · ${label}` }))}
          value={ratings[question.name]} onChange={value => setRatings(current => ({ ...current, [question.name]: value }))}/>)}
        <div className="field">
          <label htmlFor="final-comment">¿Hay algo más que quieras compartir sobre tu experiencia?</label>
          <p className="field-hint" id="final-comment-hint">Puedes compartir sugerencias, algo que te ayudó o algo que mejorarías. Evita incluir datos personales.</p>
          <textarea id="final-comment" aria-describedby="final-comment-hint" rows={5} maxLength={3000} value={comment} onChange={event => setComment(event.target.value)} placeholder="Comentario abierto (opcional)…"/>
          <span className="character-count">{comment.length}/3000</span>
        </div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="receipt-actions"><Button type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Enviar y finalizar'}<Check size={16}/></Button></div>
    </form>
  </section>;
}
