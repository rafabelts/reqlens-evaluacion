import { Check } from 'lucide-react';
import type { ReactNode } from 'react';

export function EvaluationShell({ step, children, wide = false, scenarios = [], currentScenarioIndex = 0, completedScenarioIds = [] }: {
  step: number; children: ReactNode; wide?: boolean;
  scenarios?: { id: string; title: string }[];
  currentScenarioIndex?: number; completedScenarioIds?: string[];
}) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="ReqLens, inicio">ReqLens<span>.</span></a>
        <nav aria-label="Etapas de la evaluación">
          <ol className="steps">
            {['Introducción', 'Tu perfil', 'Práctica', 'Escenarios', 'Encuesta final'].map((title, index) => (
              <li key={title} className={`${step === index ? 'active' : step > index ? 'complete' : ''} ${index === 3 ? 'scenarios-step' : ''}`}
                aria-current={step === index ? 'step' : undefined}>
                <span className="step-marker" aria-hidden="true">
                  {step > index ? <Check size={14} /> : `0${index + 1}`}
                </span>
                <span>{title}</span>
                {index === 3 && step >= 3 && <ol className="scenario-substeps" aria-label="Progreso de escenarios">
                  {scenarios.map((scenario, scenarioIndex) => {
                    const current = step === 3 && scenarioIndex === currentScenarioIndex;
                    const completed = completedScenarioIds.includes(scenario.id);
                    const status = completed ? 'enviado' : current ? 'en curso' : 'pendiente';
                    return <li key={scenario.id} className={current ? 'current-scenario' : ''}
                      aria-current={current ? 'step' : undefined} aria-label={`${scenario.title}: ${status}${current && completed ? ', actual' : ''}`}>
                      <span className="scenario-status" aria-hidden="true">{completed ? <Check size={13}/> : <span className="scenario-dot"/>}</span>
                      <span>{scenario.title}</span>
                    </li>;
                  })}
                </ol>}
              </li>
            ))}
          </ol>
        </nav>
      </aside>
      <div className="main-area">
        <main id="main-content" className={wide ? 'main-wide' : undefined}>{children}</main>
      </div>
    </div>
  );
}
