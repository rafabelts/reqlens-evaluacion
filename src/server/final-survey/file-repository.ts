import { mkdir, open, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { savedFinalSurveySchema, type FinalSurveyAnswers, type SurveyIdentity } from '../../features/final-survey/schema';
import { practiceRunSchema } from '../../features/practice/schema';
import { FinalSurveyError, type FinalSurveyRepository } from './repository';

export class FileFinalSurveyRepository implements FinalSurveyRepository {
  constructor(private readonly participantsFile: string) {}
  async submit(identity: SurveyIdentity, answers: FinalSurveyAnswers, scenarioIds: string[]) {
    const participants = JSON.parse(await readFile(this.participantsFile, 'utf8')) as { records: { request_id: string; participant: { participant_id: string } }[] };
    if (!participants.records.some(row => row.request_id === identity.participant_key && row.participant.participant_id === identity.participant_id)) throw new FinalSurveyError('No se pudo verificar tu registro.', 403);
    const directory = join(dirname(this.participantsFile), 'final-surveys');
    await mkdir(directory, { recursive: true });
    const path = join(directory, `${identity.participant_id}.json`);
    let lock;
    for (let attempt = 0; attempt < 100; attempt++) {
      try { lock = await open(`${path}.lock`, 'wx', 0o600); break; }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    if (!lock) throw new Error('Almacenamiento ocupado.');
    try {
      try { return savedFinalSurveySchema.parse(JSON.parse(await readFile(path, 'utf8'))); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      const casesDirectory = join(dirname(this.participantsFile), 'cases');
      let files: string[] = [];
      try { files = await readdir(casesDirectory); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      const completed = new Set<string>();
      for (const file of files.filter(name => name.endsWith('.json'))) {
        const run = practiceRunSchema.parse(JSON.parse(await readFile(join(casesDirectory, file), 'utf8')));
        if (run.participant_id === identity.participant_id && run.finish_timestamp && run.feedback) completed.add(run.scenario_id);
      }
      if (!scenarioIds.length || !scenarioIds.every(id => completed.has(id))) throw new FinalSurveyError('Completa los escenarios y sus cuestionarios antes de la encuesta final.', 409);
      const saved = savedFinalSurveySchema.parse({ ...answers, participant_id: identity.participant_id, questionnaire_version: 1, submitted_at: new Date().toISOString() });
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(saved, null, 2) + '\n', { mode: 0o600 });
        await rename(temporary, path);
      } finally { await unlink(temporary).catch(() => {}); }
      return saved;
    } finally { await lock.close(); await unlink(`${path}.lock`); }
  }
}
