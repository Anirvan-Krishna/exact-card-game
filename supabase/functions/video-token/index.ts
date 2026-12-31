/**
 * Supabase Edge Function: POST { action: 'join' | 'tidy' }.
 * The database checks the caller's login and seat (video_access), using the
 * caller's own token. The LiveKit secret never leaves this function.
 *
 * Deploy: supabase functions deploy video-token --no-verify-jwt
 * (the login is verified by the database call below, so the gateway need not).
 */
import { handleVideo, type VideoAccess } from '../_shared/video.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const [url, key, secret] = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'].map((k) => Deno.env.get(k));
  if (!url || !key || !secret) return reply(503, { message: 'video_not_configured' });
  try {
    const { action } = await req.json();
    const seat = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/video_access`, {
      method: 'POST', body: '{}',
      headers: {
        'content-type': 'application/json',
        apikey: req.headers.get('apikey') ?? '', authorization: req.headers.get('authorization') ?? '',
      },
    });
    if (!seat.ok) return reply(403, { message: 'not_member' });
    return reply(200, await handleVideo({ url, key, secret }, action, await seat.json() as VideoAccess));
  } catch (e) {
    console.error(e);
    return reply(500, { message: 'video_unavailable' });
  }
});
