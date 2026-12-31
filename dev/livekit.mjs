/** Dev only: runs LiveKit's own server on this computer, reachable only from it. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bundled = fileURLToPath(new URL('../.tools/livekit/livekit-server.exe', import.meta.url));
/** `--dev` always uses this key and secret; they protect nothing. */
export const DEV_SETTINGS = { LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret' };

export async function startLiveKit(port = 7880) {
  const child = spawn(existsSync(bundled) ? bundled : 'livekit-server',
    ['--dev', '--bind', '127.0.0.1', '--node-ip', '127.0.0.1', '--config-body',
      JSON.stringify({ port, rtc: { tcp_port: port + 1, udp_port: port + 2 } })],   // JSON is valid YAML
    { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  let error = null;
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log = (log + d).slice(-4000); });
  child.on('error', (e) => { error = e; });
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (error || child.exitCode !== null) throw new Error(`LiveKit did not start. ${error?.message ?? log}`);
    if (await fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok, () => false))
      return { url: `ws://127.0.0.1:${port}`, stop: () => child.kill(), log: () => log };
  }
  child.kill();
  throw new Error(`LiveKit did not answer. ${log}`);
}
