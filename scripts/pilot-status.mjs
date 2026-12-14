import nextEnv from '@next/env';
import pg from 'pg';
nextEnv.loadEnvConfig(process.cwd());
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  const { rows } = await pool.query('SELECT study_group, count(*)::int AS participants FROM participants GROUP BY study_group ORDER BY study_group');
  const { rows: counts } = await pool.query('SELECT (SELECT count(*) FROM generations)::int AS generations, (SELECT count(*) FROM final_surveys)::int AS final_surveys');
  console.log(JSON.stringify({ groups: rows, ...counts[0] }, null, 2));
  const health = await fetch(`${process.env.INFERENCE_URL || 'http://127.0.0.1:8080'}/health`, { signal: AbortSignal.timeout(5000) });
  console.log(`Inferencia: ${health.ok ? 'disponible' : 'no disponible'}`);
} finally { await pool.end(); }
