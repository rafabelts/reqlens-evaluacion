import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Scenario } from '../../features/cases/scenario';

export function parseCases(markdown: string): Scenario[] {
  const sections = markdown.split(/^#[ \t]+Escenario[ \t]+(\d+)[ \t]*\r?$/m);
  const scenarios: Scenario[] = [];
  for (let index = 1; index < sections.length; index += 2) {
    const number = Number(sections[index]);
    const description = sections[index + 1].trim().split(/\r?\n[ \t]*\r?\n/).map(text => text.trim());
    if (!number || !description[0]) throw new Error('CASES.md contiene un escenario vacío o inválido.');
    scenarios.push({ id: `CASE-${String(number).padStart(3, '0')}`, version: 1, title: `Escenario ${number}`, description });
  }
  if (scenarios.length !== 3 || new Set(scenarios.map(s => s.id)).size !== 3) throw new Error('CASES.md debe contener los tres escenarios, sin duplicados.');
  return scenarios;
}
export async function getCases() {
  return parseCases(await readFile(join(process.cwd(), 'CASES.md'), 'utf8'));
}
