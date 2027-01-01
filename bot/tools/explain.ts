/**
 * Prints how the strong bots decided, from a file saved by the local bots.
 *   npm run bot:explain                     the newest file, its last game
 *   npm run bot:explain -- FILE GAME NAME   a given file, game number and bot
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { explain } from '../explain.ts';
import type { Decision } from '../strong.ts';

const folder = new URL('../../bot-logs/', import.meta.url);
let [file, game, name] = process.argv.slice(2);
if (!file) {
  let files: string[] = [];
  try { files = readdirSync(folder).filter((f) => f.endsWith('.jsonl')); } catch { /* no folder yet */ }
  if (!files.length) { console.log('No saved games yet. Play one with: npm run bots -- --watch'); process.exit(0); }
  file = files.map((f) => new URL(f, folder)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] as unknown as string;
}
const records = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Decision & { names: string[] });
const wanted = game ? Number(game) : Math.max(...records.map((r) => r.game));
for (const r of records) if (r.game === wanted && (!name || r.names[r.seat].toLowerCase().startsWith(name.toLowerCase()))) console.log(`${explain(r, r.names)}\n`);
