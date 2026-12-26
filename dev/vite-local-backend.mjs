/**
 * Dev only: lets `npm run dev` work with no Supabase project. It serves the same
 * database functions from an in-memory Postgres under /__local. `vite build`
 * never includes it. Data disappears when the dev server stops.
 */
import { createLocalDb, createUser, rpc } from './local-db.mjs';

const readBody = async (req) => {
  let s = '';
  for await (const chunk of req) s += chunk;
  return s ? JSON.parse(s) : {};
};

export function localBackend() {
  return {
    name: 'local-backend',
    apply: (_config, { command, isPreview }) =>
      command === 'serve' && !isPreview && !process.env.VITEST,
    async configureServer(server) {
      if (server.config.env.VITE_SUPABASE_URL) return; // a real project is configured
      const db = await createLocalDb();
      const listeners = new Set(); // { topic, res }
      await db.listen('room_events', (raw) => {
        const { topic, payload } = JSON.parse(raw);
        for (const l of listeners) if (l.topic === topic) l.res.write(`data: ${JSON.stringify(payload)}\n\n`);
      });
      const timer = setInterval(() => db.exec('select private.sweep()').catch(console.error), 15_000);
      server.httpServer?.on('close', () => clearInterval(timer));

      server.middlewares.use('/__local', async (req, res) => {
        const url = new URL(req.url, 'http://local');
        const send = (status, body) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(body ?? null));
        };
        try {
          if (url.pathname === '/session') return send(200, await createUser(db));
          if (url.pathname === '/events') {
            const topic = url.searchParams.get('topic');
            if (!(await rpc(db, url.searchParams.get('user'), 'can_listen', { p_topic: topic })))
              return send(403, { message: 'forbidden' });
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
            res.write(':ok\n\n');
            const l = { topic, res };
            listeners.add(l);
            req.on('close', () => listeners.delete(l));
            return;
          }
          const fn = url.pathname.replace('/rpc/', '');
          send(200, await rpc(db, req.headers['x-user'], fn, await readBody(req)));
        } catch (e) {
          send(400, { message: e.message });
        }
      });
      server.config.logger.info('\n  Using the offline in-memory backend (VITE_SUPABASE_URL is not set)\n');
    },
  };
}
