/**
 * Supabase Edge Function: POST {}. Plays the current bot's turn in the caller's room.
 * The caller must hold a seat there (checked by the database with their own login).
 * The bot's cards are read with the service key and never leave this function.
 *
 * Deploy: supabase functions deploy bot-turn --no-verify-jwt
 * (the login is verified by the database call below, so the gateway need not).
 */
import { playBotTurn } from '../_shared/bot.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

const rpc = (fn: string, args: unknown, headers: Record<string, string>) =>
  fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST', body: JSON.stringify(args), headers: { 'content-type': 'application/json', ...headers },
  });

/** Supabase provides one of these to every function; nothing needs setting up. */
function serviceHeaders(): Record<string, string> {
  const secret = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default;
  if (secret) return { apikey: secret };
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  return { apikey: legacy, authorization: `Bearer ${legacy}` };
}
async function asService(fn: string, args: unknown) {
  const res = await rpc(fn, args, serviceHeaders());
  if (!res.ok) throw new Error(`${fn}: ${res.status} ${await res.text()}`);
  return res.json();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const seat = await rpc('video_access', {}, { // the seat check, shared with live video
      apikey: req.headers.get('apikey') ?? '', authorization: req.headers.get('authorization') ?? '',
    });
    if (!seat.ok) return reply(403, { message: 'not_member' });
    const { roomId: p_room } = await seat.json();
    return reply(200, await playBotTurn({
      view: () => asService('bot_view', { p_room }),
      move: (p_version, p_move) => asService('bot_move', { p_room, p_version, p_move }),
    }));
  } catch (e) {
    console.error(e);
    return reply(500, { message: 'bot_unavailable' });
  }
});
