import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
async function hash(path) { const h = createHash('sha256'); for await (const bytes of createReadStream(path)) h.update(bytes); return h.digest('hex'); }
const manifest = {
  base_model: 'mistralai/Mistral-7B-Instruct-v0.3',
  base: { repo: 'bartowski/Mistral-7B-Instruct-v0.3-GGUF', revision: '61fd4167fff3ab01ee1cfe0da183fa27a944db48', file: 'Mistral-7B-Instruct-v0.3-Q4_K_M.gguf', quantization: 'Q4_K_M', sha256: await hash('.local/models/mistral-v0.3-Q4_K_M.gguf') },
  adapter: { repo: 'rafabelts/mistral-7b-ears-v2', revision: 'e9592679a57433a6c6b8b4cbb71ab73e7e076ea7', format: 'GGUF-F16', sha256: await hash('.local/models/ears-adapter.gguf') },
  converter_revision: execFileSync('git', ['-C', '.local/vendor/llama.cpp', 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  engine_version: spawnSync('llama-server', ['--version'], { encoding: 'utf8' }).stderr.trim(),
};
await writeFile('.local/models/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log('Manifest de pesos y versiones guardado.');
