'use client';
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button, ChoiceGroup, SectionHeading } from '@/components/ui';
import { feedbackAnswerSchema, type FeedbackAnswer } from './feedback-schema';
import type { Requirement } from '../practice/schema';

export function ScenarioFeedback({ eyebrow, requirements, finalScenario, onSave }: {
  eyebrow: string; requirements: Requirement[]; finalScenario: boolean; onSave: (answer: FeedbackAnswer) => Promise<void>;
}) {
  const [answer, setAnswer] = useState('');
  const [satisfaction, setSatisfaction] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const parsed = feedbackAnswerSchema.safeParse({ principal_difficulty: answer, satisfaction: Number(satisfaction) });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setSaving(true); setError('');
    try { await onSave(parsed.data); }
    catch (error) { setError(error instanceof Error ? error.message : 'No pudimos guardar tu respuesta. Inténtalo de nuevo.'); }
    finally { setSaving(false); }
  }
  return <section className="scenario-feedback">
    <SectionHeading eyebrow={eyebrow} description="Tus requisitos ya se guardaron. Antes de continuar, cuéntanos cómo fue trabajar con ellos.">Satisfacción del escenario</SectionHeading>
    <form onSubmit={submit} aria-busy={saving}>
      <fieldset className="form-fields" disabled={saving}>
        <ChoiceGroup name="scenario-satisfaction" label="¿Qué tan satisfecho/a estás con los requisitos generados?"
          hint="Valora la última propuesta generada, antes de tus modificaciones."
          options={[
            { value: '1', label: '1 · Nada satisfecho/a' },
            { value: '2', label: '2 · Poco satisfecho/a' },
            { value: '3', label: '3 · Moderadamente satisfecho/a' },
            { value: '4', label: '4 · Satisfecho/a' },
            { value: '5', label: '5 · Muy satisfecho/a' },
          ]} value={satisfaction} onChange={setSatisfaction}/>
      <div className="field">
        <label htmlFor="scenario-difficulty">¿Cuál fue la principal dificultad que encontraste al trabajar con los requisitos generados? <span className="required">*</span></label>
        <p id="difficulty-hint" className="field-hint">Si no tuviste dificultades, puedes escribir «Ninguna».</p>
        <textarea id="scenario-difficulty" rows={5} required maxLength={3000} disabled={saving}
          aria-describedby="difficulty-hint" value={answer} onChange={event => setAnswer(event.target.value)} placeholder="Describe tu experiencia…"/>
        <span className="character-count">{answer.length}/3000</span>
      </div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="receipt-actions"><Button type="submit" disabled={saving}>{saving ? 'Guardando…' : finalScenario ? 'Guardar y finalizar' : 'Guardar y continuar'}<ArrowRight size={16}/></Button></div>
    </form>
    <details className="feedback-requirements"><summary>Ver requisitos enviados</summary>
      <ol className="submitted-requirements">{requirements.map(item => <li key={item.id}>{item.text}</li>)}</ol>
    </details>
  </section>;
}
