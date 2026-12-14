'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Plus, Trash2, RotateCcw } from 'lucide-react';
import { Button, SectionHeading } from '@/components/ui';
import { ScenarioFeedback } from './scenario-feedback';
import type { Scenario } from './scenario';
import { requirementsSchema, type PracticeRun, type Requirement } from '../practice/schema';

export function CaseWorkspace({ participantId, participantKey, scenario, endpoint, eyebrow, onContinue, continueLabel, onSubmitted, demo = true }: {
  participantId: string; participantKey: string; scenario: Scenario; endpoint: string;
  demo?: boolean; eyebrow: string; onContinue: () => void; continueLabel: string; onSubmitted?: () => void;
}) {
  const storageKey = `case:${participantKey}:${scenario.id}`;
  const [caseRunId] = useState(() => {
    const existing = sessionStorage.getItem(`${storageKey}:id`);
    if (existing) return existing;
    const id = crypto.randomUUID(); sessionStorage.setItem(`${storageKey}:id`, id); return id;
  });
  const [run, setRun] = useState<PracticeRun | null>(null);
  const [items, setItems] = useState<Requirement[]>([]);
  const [pending, setPending] = useState<'start' | 'generate' | 'regenerate' | 'finish' | 'feedback' | null>('start');
  const [error, setError] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const regeneration = useRef<{ request_id: string; base_generation_id: string } | null>(null);
  const [confirmRegeneration, setConfirmRegeneration] = useState(false);

  const request = useCallback(async (action: 'start' | 'generate' | 'regenerate' | 'finish' | 'feedback', requirements?: Requirement[], extra: Record<string, string | number> = {}) => {
    for (;;) {
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, case_run_id: caseRunId, participant_id: participantId,
        participant_key: participantKey, ...(requirements ? { requirements } : {}), ...extra }),
    }).catch(() => { throw new Error('No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.'); });
    const data = await response.json().catch(() => { throw new Error('La respuesta no es válida. Inténtalo de nuevo.'); });
    if (response.status === 202) { await new Promise(resolve => setTimeout(resolve, 2000)); continue; }
    if (!response.ok) throw new Error(data.error || 'No pudimos guardar el escenario. Inténtalo de nuevo.');
    return data.run as PracticeRun;
    }
  }, [caseRunId, participantId, participantKey, endpoint]);

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setPending('start'); setError('');
    try {
      const saved = await request('start'); setRun(saved);
      if (saved.generation) {
        let draft: { generation: string; items: Requirement[] } | null = null;
        try { draft = JSON.parse(sessionStorage.getItem(`${storageKey}:draft`) || 'null'); } catch { /* Restore server output. */ }
        setItems(draft?.generation === saved.generation.id ? draft.items : saved.generation.requirements);
      }
    }
    catch { setError('No pudimos iniciar el escenario. Revisa tu conexión e inténtalo de nuevo.'); }
    finally { setPending(null); busy.current = false; }
  }, [request, storageKey]);
  useEffect(() => { void start(); document.getElementById('page-title')?.focus(); window.scrollTo(0, 0); }, [start]);
  useEffect(() => {
    if (run?.finish_timestamp) { document.getElementById('page-title')?.focus(); window.scrollTo(0, 0); }
  }, [run?.finish_timestamp]);
  useEffect(() => {
    if (focusId) { document.getElementById(`requirement-${focusId}`)?.focus(); setFocusId(null); }
  }, [focusId]);

  useEffect(() => {
    if (run?.generation && !pending) sessionStorage.setItem(`${storageKey}:draft`, JSON.stringify({ generation: run.generation.id, items }));
  }, [items, run, pending, storageKey]);

  async function generate() {
    if (busy.current) return;
    busy.current = true; setPending('generate'); setError('');
    try {
      const saved = await request('generate');
      setRun(saved); setItems(saved.generation!.requirements.map(item => ({ ...item })));
      setFocusId(saved.generation!.requirements[0].id);
    } catch (error) { setError(error instanceof Error ? error.message : 'No pudimos generar los requisitos. Inténtalo de nuevo.'); }
    finally { setPending(null); busy.current = false; }
  }
  async function regenerate(confirmed = false) {
    if (busy.current || !run?.generation) return;
    const changed = JSON.stringify(items) !== JSON.stringify(run.generation.requirements);
    if (changed && !confirmed) { setConfirmRegeneration(true); return; }
    setConfirmRegeneration(false);
    busy.current = true; setPending('regenerate'); setError('');
    regeneration.current ??= { request_id: crypto.randomUUID(), base_generation_id: run.generation.id };
    try {
      const saved = await request('regenerate', undefined, regeneration.current);
      setRun(saved); setItems(saved.generation!.requirements.map(item => ({ ...item })));
      regeneration.current = null;
      setFocusId(saved.generation!.requirements[0].id);
    } catch (error) { setError(error instanceof Error ? error.message : 'No pudimos regenerar los requisitos. Inténtalo de nuevo.'); }
    finally { setPending(null); busy.current = false; }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const result = requirementsSchema.safeParse(items);
    if (!result.success) { setError(result.error.issues[0].message); return; }
    busy.current = true; setPending('finish'); setError('');
    try { setRun(await request('finish', result.data, { generation_id: run!.generation!.id })); if (scenario.id === 'PRACTICE-001') onSubmitted?.(); document.getElementById('page-title')?.focus(); window.scrollTo(0, 0); }
    catch (error) { setError(error instanceof Error ? error.message : 'No pudimos enviar los requisitos. Inténtalo de nuevo.'); }
    finally { setPending(null); busy.current = false; }
  }
  function add() {
    const id = crypto.randomUUID();
    setItems(current => [...current, { id, text: '' }]); setFocusId(id);
  }

  if (run?.finish_timestamp && scenario.id !== 'PRACTICE-001' && !run.feedback) return <ScenarioFeedback
    eyebrow={eyebrow} requirements={run.final_requirements!} finalScenario={continueLabel === 'Finalizar evaluación'}
    onSave={async answer => {
      const saved = await request('feedback', undefined, answer);
      setRun(saved); onSubmitted?.(); onContinue();
    }}/>;

  if (run?.finish_timestamp) return <div className="practice-receipt">
    <SectionHeading eyebrow={eyebrow} description="Tus requisitos se guardaron correctamente. Puedes continuar cuando estés listo.">Requisitos enviados</SectionHeading>
    <p className="practice-reference">Participante {participantId} · {run.final_requirements!.length} requisitos entregados</p>
    <div className="receipt-actions"><Button className="continue-case" onClick={onContinue}>{continueLabel}<ArrowRight size={16}/></Button></div>
    <ol className="submitted-requirements">{run.final_requirements!.map(item => <li key={item.id}>{item.text}</li>)}</ol>
  </div>;

  const generated = !!run?.generation;
  return <div className={`case-workspace ${generated ? 'has-output' : 'reading-case'}`}>
    <div className="case-heading">
      <SectionHeading eyebrow={eyebrow} description={generated ? 'Compara la propuesta con el escenario y ajusta los requisitos antes de enviarlos.' : 'Lee la descripción. Cuando estés listo, genera una propuesta de requisitos.'}>{generated ? 'Revisa tus requisitos' : scenario.title}</SectionHeading>
      {demo && <p className="demo-note">Generación de demostración · Aún no hay un modelo conectado.</p>}
      {!demo && (pending === 'generate' || pending === 'regenerate') && <p role="status">Preparando tu propuesta. Puede tardar si hay otras solicitudes en espera.</p>}
    </div>
    <div className={`practice-layout ${generated ? 'is-generated' : ''}`}>
      <section className="scenario-panel" aria-labelledby="scenario-title">
        <p className="eyebrow">DESCRIPCIÓN DEL PROBLEMA</p>
        <h2 id="scenario-title" className={generated ? undefined : 'sr-only'}>{scenario.title}</h2>
        {scenario.description.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        {!generated && <div className="generation-action">
          <Button disabled={!run || !!pending} onClick={generate}>{pending === 'generate' ? 'Generando…' : 'Generar Requisitos'}<ArrowRight size={16}/></Button>
          {pending === 'start' && <span className="field-hint" role="status">Preparando escenario…</span>}
          {!run && !pending && <Button className="secondary" onClick={start}>Reintentar</Button>}
        </div>}
        {generated && <div className="regeneration-action">
          <Button className="secondary" disabled={!!pending} onClick={() => regenerate()}><RotateCcw size={16}/>{pending === 'regenerate' ? 'Regenerando…' : 'Regenerar requisitos'}</Button>
          <p className="field-hint" role="status">Regeneraciones: {run.regenerations}</p>
          {confirmRegeneration && <div className="regeneration-confirmation" role="alert">
            <p>La nueva propuesta reemplazará tus cambios actuales.</p>
            <div><Button disabled={!!pending} onClick={() => regenerate(true)}>Reemplazar y regenerar</Button><Button className="secondary" onClick={() => setConfirmRegeneration(false)}>Cancelar</Button></div>
          </div>}
        </div>}
      </section>
      {generated && <form className="requirements-panel" onSubmit={submit} aria-labelledby="requirements-title" aria-busy={pending === 'finish'}>
        <div className="requirements-heading"><h2 id="requirements-title">Tus requisitos</h2><span aria-live="polite">{items.length} {items.length === 1 ? 'requisito' : 'requisitos'}</span></div>
        <p className="field-hint">Edita el texto directamente. También puedes añadir o eliminar requisitos.</p>
        <fieldset className="requirements-editor" disabled={!!pending}>
          <legend className="sr-only">Lista editable de requisitos</legend>
          {items.length === 0 && <p className="empty-requirements">No hay requisitos. Añade uno para continuar.</p>}
          {items.map((item, index) => <div className="requirement-row" key={item.id}>
            <div className="requirement-label"><label htmlFor={`requirement-${item.id}`}>Requisito {String(index + 1).padStart(2, '0')}</label>
              <button type="button" className="icon-button" aria-label={`Eliminar requisito ${index + 1}`} onClick={() => {
                setItems(current => current.filter(value => value.id !== item.id)); addButton.current?.focus();
              }}><Trash2 size={15}/></button>
            </div>
            <textarea id={`requirement-${item.id}`} rows={3} required maxLength={3000} value={item.text}
              onChange={event => setItems(current => current.map(value => value.id === item.id ? { ...value, text: event.target.value } : value))}/>
          </div>)}
          <button ref={addButton} className="button secondary add-requirement" type="button" disabled={items.length >= 50} onClick={add}><Plus size={16}/>Añadir requisito</button>
        </fieldset>
        <div className="form-actions"><span className="submission-note">Revisa la lista antes de enviarla.</span><Button type="submit" disabled={!!pending || items.length === 0}>{pending === 'finish' ? 'Enviando…' : 'Enviar requisitos'}<ArrowRight size={16}/></Button></div>
      </form>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
