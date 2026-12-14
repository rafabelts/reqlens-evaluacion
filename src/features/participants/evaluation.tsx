'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowLeft, Check } from 'lucide-react';
import { EvaluationShell } from '@/components/evaluation-shell';
import { Button, ChoiceGroup, SectionHeading } from '@/components/ui';
import { frequencies, profileSchema } from './schema';
import { CaseWorkspace } from '@/features/cases/case-workspace';
import type { Scenario } from '@/features/cases/scenario';
import { FinalSurvey } from '@/features/final-survey/final-survey';
import { Practice } from '@/features/practice/practice';

export function Evaluation({ cases, demo = true, pilot = false }: { cases: Scenario[]; demo?: boolean; pilot?: boolean }) {
  const [completedScenarioIds, setCompletedScenarioIds] = useState<string[]>([]);
  const [caseIndex, setCaseIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [semester, setSemester] = useState('');
  const [ears, setEars] = useState('');
  const [requirements, setRequirements] = useState('');
  const [llm, setLlm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [participantId, setParticipantId] = useState('');
  const requestId = useRef('');
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (pilot) {
      const invitation = new URLSearchParams(window.location.search).get('invitacion') || '';
      requestId.current = invitation;
      try {
        const saved = JSON.parse(sessionStorage.getItem(`evaluation:${invitation}`) || 'null');
        if (saved?.participantId && saved.step >= 2 && saved.step <= 5 && saved.caseIndex >= 0 && saved.caseIndex < cases.length) {
          setParticipantId(saved.participantId); setStep(saved.step); setCaseIndex(saved.caseIndex);
          setCompletedScenarioIds(saved.completedScenarioIds ?? []);
        }
      } catch { /* A missing local snapshot never prevents entry. */ }
    }
    setRestored(true);
  }, [pilot, cases.length]);
  useEffect(() => {
    if (pilot && restored && participantId) {
      sessionStorage.setItem(`evaluation:${requestId.current}`, JSON.stringify({ participantId, step, caseIndex, completedScenarioIds }));
    }
  }, [pilot, restored, participantId, step, caseIndex, completedScenarioIds]);
  useEffect(() => { document.getElementById('page-title')?.focus(); window.scrollTo(0, 0); }, [step]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const profile = profileSchema.safeParse({ semester: Number(semester), ears_experience: ears, requirements_experience: Number(requirements), llm_usage: llm });
    if (!profile.success) { setError(profile.error.issues[0].message); return; }
    setError(''); setSaving(true);
    requestId.current ||= (pilot ? new URLSearchParams(window.location.search).get('invitacion') || '' : crypto.randomUUID());
    if (!requestId.current) { setError('Abre el enlace personal de invitación que te compartió el equipo.'); setSaving(false); return; }
    try {
      const response = await fetch('/api/participants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request_id: requestId.current, profile: profile.data }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setParticipantId(data.participant_id); setStep(2);
    } catch (error) { setError(error instanceof Error && error.message !== 'Failed to fetch' ? error.message : 'No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.'); }
    finally { setSaving(false); }
  }
  if (!restored) return <p role="status">Preparando evaluación…</p>;
  return <EvaluationShell step={step} wide={step === 2 || step === 3} scenarios={cases} currentScenarioIndex={caseIndex} completedScenarioIds={completedScenarioIds}>
    {step === 0 && <>
      <SectionHeading eyebrow="ESTUDIO DE INVESTIGACIÓN" description="Evaluaremos cómo los modelos de lenguaje apoyan la elaboración de requerimientos de software con la sintaxis EARS.">Antes de comenzar</SectionHeading>
      <section className="instructions" aria-labelledby="instructions-title">
        <h2 id="instructions-title">Tu participación</h2>
        <ol className="instruction-list">
          <li>Completa tu perfil académico y de experiencia.</li>
          <li>Realiza la actividad con la herramienta asignada por el equipo.</li>
          <li>Comparte tu experiencia y responde con honestidad.</li>
        </ol>
      </section>
      <section className="conditions" aria-labelledby="conditions-title">
        <h2 id="conditions-title">Ten en cuenta</h2>
        <p>La participación es individual. No necesitas experiencia previa con EARS para completar el perfil.</p>
        <p>No solicitamos tu nombre. Tus respuestas se guardarán con un código de participante.</p>
      </section>
      <div className="intro-action"><label className="acknowledgement"><input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)}/><span>He leído el objetivo y las indicaciones de la actividad.</span></label><Button disabled={!acknowledged} onClick={() => setStep(1)}>Comenzar <ArrowRight size={18}/></Button></div>
    </>}
    {step === 1 && <>
      <SectionHeading eyebrow="CUESTIONARIO INICIAL" description="Cuéntanos sobre tu formación y las herramientas que utilizas. No hay respuestas correctas o incorrectas.">Tu perfil</SectionHeading>
      <form onSubmit={submit} className="profile-form"><p className="form-note">* Campos obligatorios</p>
        <fieldset disabled={saving} className="form-fields">
          <div className="field"><label htmlFor="semester">¿Qué semestre cursas actualmente? <span className="required">*</span></label><p className="field-hint" id="semester-hint">Escribe el número de tu semestre.</p><input className="semester-input" id="semester" aria-describedby="semester-hint" type="number" placeholder="Ej. 6" min={1} max={20} required value={semester} onChange={e => setSemester(e.target.value)}/></div>
          <ChoiceGroup name="ears" label="¿Con qué frecuencia has utilizado EARS?" hint="EARS es una sintaxis estructurada para redactar requerimientos de software (Easy Approach to Requirements Syntax)." options={frequencies} value={ears} onChange={setEars}/>
          <ChoiceGroup name="requirements" label="¿Cuál es tu experiencia en levantamiento de requerimientos?" hint="Selecciona el nivel que mejor describe tu experiencia." options={[{value:'1',label:'Ninguna'},{value:'2',label:'Básica'},{value:'3',label:'Intermedia'},{value:'4',label:'Avanzada'},{value:'5',label:'Experta'}]} value={requirements} onChange={setRequirements}/>
          <ChoiceGroup name="llm" label="¿Con qué frecuencia utilizas modelos de lenguaje (LLMs)?" hint="Por ejemplo, ChatGPT, Claude o Gemini." options={frequencies} value={llm} onChange={setLlm}/>
        </fieldset>
        {error && <div className="error" role="alert">{error}</div>}
        <div className="form-actions"><Button type="button" className="secondary" disabled={saving} onClick={() => setStep(0)}><ArrowLeft size={17}/>Volver</Button><Button type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar y continuar'}<Check size={18}/></Button></div>
      </form><p className="privacy-note">Tus respuestas se vincularán a un código de participante.</p>
    </>}
    {step === 2 && <Practice demo={demo} participantId={participantId} participantKey={requestId.current} onContinue={() => setStep(3)}/>}
    {step === 3 && <CaseWorkspace demo={demo} key={cases[caseIndex].id} participantId={participantId} participantKey={requestId.current}
      scenario={cases[caseIndex]} endpoint={`/api/cases/${cases[caseIndex].id}`} eyebrow={`04 — ESCENARIO ${caseIndex + 1} DE ${cases.length}`}
      onSubmitted={() => setCompletedScenarioIds(ids => ids.includes(cases[caseIndex].id) ? ids : [...ids, cases[caseIndex].id])}
      continueLabel={caseIndex + 1 < cases.length ? 'Continuar al siguiente escenario' : 'Continuar a la encuesta final'}
      onContinue={() => { if (caseIndex + 1 < cases.length) setCaseIndex(index => index + 1); else setStep(4); }}/>}
    {step === 4 && <FinalSurvey participantId={participantId} participantKey={requestId.current} onSaved={() => setStep(5)}/>}
    {step === 5 && <div className="evaluation-complete"><SectionHeading eyebrow="EVALUACIÓN COMPLETADA"
      description="Tus respuestas de los escenarios y la encuesta final se guardaron correctamente. Gracias por participar.">Gracias por tu tiempo</SectionHeading>
      <p className="practice-reference">Código de participante: {participantId}</p></div>}

  </EvaluationShell>;
}
