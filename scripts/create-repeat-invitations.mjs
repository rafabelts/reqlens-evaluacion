import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
const path = '.local/pilot-round2.json';
let invitations;
try { invitations = JSON.parse(await readFile(path, 'utf8')); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  invitations = [
    { replaces: 'P001', group: 'B', invitation: randomUUID() },
    { replaces: 'P003', group: 'B', invitation: randomUUID() },
    { replaces: 'P004', group: 'A', invitation: randomUUID() },
  ];
  await writeFile(path, JSON.stringify(invitations, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}
let content = await readFile('.env.local', 'utf8');
const env = parseEnv(content);
const ids = [...new Set([...env.PILOT_INVITATIONS.split(','), ...invitations.map(row => row.invitation)])];
const groups = { ...JSON.parse(env.PILOT_GROUP_ASSIGNMENTS || '{}'), ...Object.fromEntries(invitations.map(row => [row.invitation, row.group])) };
content = content.replace(/^PILOT_INVITATIONS=.*$/m, `PILOT_INVITATIONS=${ids.join(',')}`);
content = content.replace(/^PILOT_GROUP_ASSIGNMENTS=.*\n?/m, '');
content += `\nPILOT_GROUP_ASSIGNMENTS=${JSON.stringify(groups)}\n`;
await writeFile('.env.local', content, { mode: 0o600 });
console.log('Tres nuevas invitaciones preparadas; invitaciones y registros previos conservados.');
