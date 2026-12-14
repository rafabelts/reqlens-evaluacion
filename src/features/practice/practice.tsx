'use client';
import { CaseWorkspace } from '../cases/case-workspace';
import { practiceScenario } from './scenario';

export function Practice({ participantId, participantKey, onContinue, demo }: {
  demo?: boolean; participantId: string; participantKey: string; onContinue: () => void;
}) {
  return <CaseWorkspace demo={demo} participantId={participantId} participantKey={participantKey}
    scenario={practiceScenario} endpoint="/api/practice" eyebrow="03 — PRÁCTICA"
    onContinue={onContinue} continueLabel="Continuar a los escenarios"/>;
}
