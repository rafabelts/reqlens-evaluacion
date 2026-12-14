'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button, SectionHeading } from '@/components/ui';
import type { Requirement } from '@/features/practice/schema';

type Run = {
  run_id: string; description: string; status: 'draft' | 'generating' | 'generated' | 'saved';
  generation_count: number; requirements: Requirement[] | null; created_at: string; updated_at: string;
};
type Overview = { alias: string; runs: Run[]; limits: { total: number; perPerson: number } };
const storageKey = 'reqlens-sandbox-token';

export function Sandbox() {
  const [token, setToken] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [alias, setAlias] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<Requirement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editorKey = useRef('');
  const selected = overview?.runs.find(run => run.run_id === selectedId) ?? null;

  const request = useCallback(async (method: 'GET' | 'POST', currentToken: string, body?: unknown) => {
    const response = await fetch('/api/sandbox', {
      method, headers: { ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const failure = new Error(data.error || 'No pudimos conectar con el sandbox.');
      (failure as Error & { status?: number }).status = response.status;
      throw failure;
    }
    return data;
  }, []);

  const refresh = useCallback(async (currentToken: string) => {
    try {
      const data = await request('GET', currentToken) as Overview;
      setOverview(data);
      setSelectedId(current => current ?? data.runs[0]?.run_id ?? null);
      return data;
    } catch (failure) {
      if ((failure as Error & { status?: number }).status === 401) {
        localStorage.removeItem(storageKey); setToken(''); setOverview(null);
      } else setError(failure instanceof Error ? failure.message : 'No pudimos cargar tus pruebas.');
      return null;
    }
  }, [request]);

  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    if (saved) { setToken(saved); void refresh(saved).finally(() => setLoading(false)); }
    else setLoading(false);
  }, [refresh]);
  useEffect(() => {
    if (selected?.status !== 'generating' || !token) return;
    const timer = setInterval(() => { void refresh(token); }, 3000);
    return () => clearInterval(timer);
  }, [selected?.status, token, refresh]);
  useEffect(() => {
    if (!selected) return;
    const key = `${selected.run_id}:${selected.generation_count}:${selected.status === 'saved'}`;
    if (editorKey.current !== key) { editorKey.current = key; setItems(selected.requirements ?? []); }
  }, [selected]);

  async function enter(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const data = await request('POST', '', { action: 'enter', alias, code });
      localStorage.setItem(storageKey, data.token); setToken(data.token); setCode('');
      await refresh(data.token);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'No pudimos abrir tu acceso.'); }
    finally { setBusy(false); }
  }
  async function create(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const run = await request('POST', token, { action: 'create', description });
      setDescription(''); await refresh(token); setSelectedId(run.run_id);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'No pudimos crear la prueba.'); }
    finally { setBusy(false); }
  }
  async function generate() {
    if (!selected) return;
    if (selected.requirements && JSON.stringify(items) !== JSON.stringify(selected.requirements)
      && !window.confirm('La nueva generación reemplazará las ediciones actuales. ¿Continuar?')) return;
    setBusy(true); setError('');
    try {
      const input = { action: 'generate', run_id: selected.run_id, request_id: crypto.randomUUID() };
      let result = await request('POST', token, input);
      if (result.pending) await refresh(token);
      while (result.pending) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        result = await request('POST', token, input);
      }
      await refresh(token);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'No pudimos generar los requisitos.'); await refresh(token); }
    finally { setBusy(false); }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    if (!items.length || items.length > 50 || items.some(item => !item.text.trim() || item.text.length > 3000)) {
      setError('Revisa los requisitos: se requiere al menos uno y cada texto debe tener entre 1 y 3000 caracteres.'); return;
    }
    setBusy(true); setError('');
    try { setOverview(await request('POST', token, { action: 'save', run_id: selected.run_id, requirements: items })); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'No pudimos guardar tu prueba.'); }
    finally { setBusy(false); }
  }

  if (loading) return <main id="main-content"><p role="status">Preparando sandbox…</p></main>;
  if (!overview) return <main id="main-content" className="sandbox-entry">
    <SectionHeading eyebrow="REQ LENS · SANDBOX" description="Escribe una situación propia y prueba el modelo especializado en requisitos EARS.">Entra al sandbox</SectionHeading>
    <form className="profile-form" onSubmit={enter}>
      <div className="field"><label htmlFor="alias">¿Cómo quieres identificar tus pruebas?</label>
        <p className="field-hint">Puede ser un alias; no necesitas usar tu nombre.</p>
        <input id="alias" className="sandbox-input" required minLength={1} maxLength={60} value={alias} onChange={event => setAlias(event.target.value)}/></div>
      <div className="field"><label htmlFor="access-code">Código de acceso del grupo</label>
        <input id="access-code" className="sandbox-input" type="password" required value={code} onChange={event => setCode(event.target.value)}/></div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions"><span className="form-note">Tus pruebas se recuperan en este navegador.</span><Button type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}<ArrowRight size={16}/></Button></div>
    </form>
  </main>;

  return <div className="app-shell sandbox-shell">
    <aside className="sidebar sandbox-sidebar">
      <a className="brand" href="/" aria-label="ReqLens, inicio">ReqLens<span>.</span></a>
      <p className="eyebrow sandbox-side-label">SANDBOX EARS</p>
      <p className="sandbox-alias">{overview.alias}</p>
      <button className={`sandbox-nav-button ${selectedId === null ? 'active' : ''}`} onClick={() => { setSelectedId(null); setError(''); }}>+ Nueva prueba</button>
      <h2 className="sandbox-history-title">Tus pruebas</h2>
      <nav aria-label="Historial de pruebas"><ol className="sandbox-history">
        {overview.runs.map((run, index) => <li key={run.run_id}><button className={selectedId === run.run_id ? 'active' : ''}
          onClick={() => { setSelectedId(run.run_id); setError(''); }}>
          <span>Prueba {overview.runs.length - index}</span><small>{run.status === 'saved' ? 'Guardada' : run.status === 'generating' ? 'Generando' : 'En curso'}</small>
        </button></li>)}
      </ol></nav>
      <p className="sandbox-quota">Hasta {overview.limits.perPerson} generaciones por acceso.</p>
    </aside>
    <div className="main-area"><main id="main-content" className={selected?.requirements ? 'main-wide' : undefined}>
      {!selected && <>
        <SectionHeading eyebrow="NUEVA PRUEBA" description="Describe un sistema, problema o proceso. El modelo generará requisitos EARS a partir de tu texto.">¿Qué quieres probar?</SectionHeading>
        <form onSubmit={create} className="sandbox-create-form">
          <label htmlFor="sandbox-description">Descripción del problema</label>
          <p className="field-hint">Incluye actores, acciones y condiciones relevantes. Entre 50 y 10 000 caracteres.</p>
          <textarea id="sandbox-description" rows={12} minLength={50} maxLength={10000} required value={description}
            placeholder="Por ejemplo: Necesitamos un sistema para…" onChange={event => setDescription(event.target.value)}/>
          <div className="form-actions"><span className="form-note">{description.length} / 10 000 caracteres</span><Button type="submit" disabled={busy}>Crear prueba<ArrowRight size={16}/></Button></div>
        </form>
      </>}
      {selected && <>
        <SectionHeading eyebrow={`PRUEBA · ${selected.status === 'saved' ? 'GUARDADA' : 'EN CURSO'}`}
          description="Tu descripción se conserva para esta prueba. Puedes crear otra cuando quieras.">Requisitos para tu descripción</SectionHeading>
        <div className={`practice-layout ${selected.requirements ? 'is-generated' : ''}`}>
          <section className="scenario-panel" aria-labelledby="sandbox-problem-title">
            <p className="eyebrow">TU DESCRIPCIÓN</p><h2 id="sandbox-problem-title" className="sr-only">Descripción del problema</h2>
            <p className="sandbox-description-text">{selected.description}</p>
            {!selected.requirements && <div className="generation-action"><Button disabled={busy || selected.status === 'generating'} onClick={generate}>
              {selected.status === 'generating' || busy ? 'Generando…' : 'Generar requisitos'}<ArrowRight size={16}/></Button></div>}
            {selected.status === 'generating' && <p className="field-hint" role="status">El modelo está preparando tu propuesta. Esta página se actualiza automáticamente.</p>}
            {selected.requirements && selected.status !== 'saved' && <div className="regeneration-action">
              <Button className="secondary" disabled={busy || selected.status === 'generating'} onClick={generate}><RotateCcw size={16}/>Regenerar requisitos</Button>
              <p className="field-hint">Generaciones usadas en esta prueba: {selected.generation_count} de 3.</p>
            </div>}
          </section>
          {selected.requirements && <form className="requirements-panel" onSubmit={save}>
            <div className="requirements-heading"><h2>Requisitos</h2><span>{items.length} en la lista</span></div>
            <p className="field-hint">{selected.status === 'saved' ? 'Resultado guardado.' : 'Edita, añade o elimina antes de guardar.'}</p>
            {items.map((item, index) => <div className="requirement-row" key={item.id}>
              <div className="requirement-label"><label htmlFor={`sandbox-requirement-${item.id}`}>Requisito {index + 1}</label>
                {selected.status !== 'saved' && <button type="button" className="icon-button" aria-label={`Eliminar requisito ${index + 1}`}
                  onClick={() => setItems(current => current.filter(entry => entry.id !== item.id))}><Trash2 size={15}/></button>}</div>
              <textarea id={`sandbox-requirement-${item.id}`} rows={3} maxLength={3000} disabled={selected.status === 'saved'} value={item.text}
                onChange={event => setItems(current => current.map(entry => entry.id === item.id ? { ...entry, text: event.target.value } : entry))}/>
            </div>)}
            {selected.status !== 'saved' && <>
              <Button type="button" className="secondary add-requirement" disabled={items.length >= 50} onClick={() => setItems(current => [...current, { id: crypto.randomUUID(), text: '' }])}><Plus size={16}/>Añadir requisito</Button>
              <div className="form-actions"><span className="submission-note">Se guardará la versión que ves aquí.</span><Button type="submit" disabled={busy || !items.length}>Guardar resultado<Check size={16}/></Button></div>
            </>}
            {selected.status === 'saved' && <div className="form-actions"><span className="submission-note">Puedes consultar este resultado desde tu historial.</span><Button type="button" onClick={() => setSelectedId(null)}>Nueva prueba<ArrowRight size={16}/></Button></div>}
          </form>}
        </div>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </main></div>
  </div>;
}
