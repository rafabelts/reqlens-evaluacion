import { loadEnvConfig } from '@next/env';
import { writeFile } from 'node:fs/promises';
import { generateLocal } from '../src/server/inference/local';
import { practiceScenario } from '../src/features/practice/scenario';
loadEnvConfig(process.cwd());
async function main() {
const results = [];
for (const group of ['A', 'B'] as const) {
  const start = Date.now();
  const result = await generateLocal(practiceScenario, group);
  results.push({ group, elapsed_seconds: (Date.now() - start) / 1000, ...result });
  console.log(`Grupo ${group}: ${result.texts.length} requisitos, ${((Date.now() - start) / 1000).toFixed(1)} s.`);
}
await writeFile('.local/smoke-results.json', JSON.stringify(results, null, 2));

}
main().catch(error => { console.error(error); process.exitCode = 1; });
