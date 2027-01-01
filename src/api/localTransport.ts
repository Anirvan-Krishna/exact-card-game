/** Offline development only; talks to dev/vite-local-backend.mjs. */
import { ApiError, type Transport } from './transport';

const KEY = 'local-user'; // sessionStorage, so every browser TAB is its own player

export function localTransport(): Transport {
  // `npm run bots -- --watch` opens a tab that shows the game from a bot's chair.
  const watch = /^#watch=([0-9a-f-]{36})$/.exec(location.hash);
  if (watch) {
    sessionStorage.setItem(KEY, watch[1]);
    history.replaceState(null, '', location.pathname);
  }
  const user = () => sessionStorage.getItem(KEY);
  const post = async (path: string, body: unknown = {}) => {
    const res = await fetch(`/__local${path}`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'x-user': user() ?? '' },
    });
    const json = await res.json();
    if (!res.ok) throw new ApiError(json.message);
    return json;
  };
  return {
    hasSession: async () => user() !== null,
    async ensureSession() { if (!user()) sessionStorage.setItem(KEY, await post('/session')); },
    async dropSession() { sessionStorage.removeItem(KEY); },
    rpc: (fn, args) => post(`/rpc/${fn}`, args),
    video: (action) => post('/video', { action }),
    async botTurn() { await post('/bot'); },
    subscribe(roomId, onChange) {
      const es = new EventSource(`/__local/events?topic=room:${roomId}&user=${user()}`);
      es.onopen = es.onmessage = onChange;
      return () => es.close();
    },
  };
}
