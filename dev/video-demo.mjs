/**
 * Dev only: `npm run demo:video`. A private demo of live video on this computer:
 * LiveKit's own server, the game on the offline backend, and four bots, three of
 * them with drawn faces. Your browser opens in the first bot's chair. No account
 * is needed and nothing leaves this computer. Ctrl+C stops everything.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { DEV_SETTINGS, startLiveKit } from './livekit.mjs';

const port = Number(process.env.PORT ?? 5173);
const livekit = await startLiveKit();
Object.assign(process.env, DEV_SETTINGS, {
  LIVEKIT_URL: livekit.url, VITE_LIVEKIT_URL: livekit.url,
  VITE_SUPABASE_URL: '', VITE_SUPABASE_KEY: '',   // empty: use the offline backend, not production
});
let bots;
let server;
let stopping = false;
const stop = async (code = 0) => {
  if (stopping) return;
  stopping = true;
  bots?.kill();
  livekit.stop();
  await server?.close();
  process.exit(code);
};
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
try {
  server = await createServer({ configLoader: 'native', server: { port, strictPort: true }, logLevel: 'warn' });
  await server.listen();
  const base = `http://localhost:${port}`;
  console.log(`Game running at ${base}`);
  bots = spawn(process.execPath, [fileURLToPath(new URL('bots.mjs', import.meta.url)), '--watch', base],
    { stdio: 'inherit', env: { ...process.env, BOT_FACES: '1' } });
  bots.on('exit', () => stop());
} catch (e) {
  console.error(e.message);
  await stop(1);
}
