/**
 * Issues LiveKit passes and removes players who have left the game. Plain web
 * APIs only, so the same file runs in the Supabase function (Deno), in the
 * offline dev server and in the tests (Node).
 */
export interface VideoAccess { roomId: string; seat: number; nickname: string; seated: number[] }
export interface LiveKitSettings { url: string; key: string; secret: string }

const PASS_SECONDS = 10 * 60; // only checked when connecting; it never ends a call
export const identityOf = (seat: number) => `seat-${seat}`;

const base64url = (data: Uint8Array) =>
  btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function sign(lk: LiveKitSettings, seconds: number, claims: Record<string, unknown>) {
  const text = new TextEncoder();
  const now = Math.floor(Date.now() / 1000);
  const body = [{ alg: 'HS256', typ: 'JWT' }, { iss: lk.key, nbf: now, exp: now + seconds, ...claims }]
    .map((part) => base64url(text.encode(JSON.stringify(part)))).join('.');
  const key = await crypto.subtle.importKey('raw', text.encode(lk.secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${body}.${base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(body))))}`;
}

/** A pass for one seat in one room: camera and microphone, nothing else. */
export const createPass = (lk: LiveKitSettings, who: VideoAccess) =>
  sign(lk, PASS_SECONDS, {
    sub: identityOf(who.seat), name: who.nickname,
    video: {
      room: who.roomId, roomJoin: true, canSubscribe: true,
      canPublish: true, canPublishSources: ['camera', 'microphone'],
      canPublishData: false, canUpdateOwnMetadata: false,
    },
  });

/** Removes anyone in the call whose seat is no longer occupied. */
export async function removeLeavers(lk: LiveKitSettings, who: VideoAccess): Promise<string[]> {
  const token = await sign(lk, 60, { video: { room: who.roomId, roomAdmin: true } });
  const ask = async (method: string, body: object) => {
    const res = await fetch(`${lk.url.replace(/^ws/, 'http').replace(/\/$/, '')}/twirp/livekit.RoomService/${method}`, {
      method: 'POST', body: JSON.stringify({ room: who.roomId, ...body }),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return {}; // the call, or that person, is already gone
    if (!res.ok) throw new Error(`livekit ${method}: ${res.status}`);
    return res.json();
  };
  const seated = new Set(who.seated.map(identityOf));
  const { participants = [] } = await ask('ListParticipants', {}) as { participants?: { identity: string }[] };
  const leavers = participants.map((p) => p.identity).filter((id) => !seated.has(id));
  await Promise.all(leavers.map((identity) => ask('RemoveParticipant', { identity })));
  return leavers;
}

/** The whole service: `who` must come from the database, never from the browser. */
export async function handleVideo(lk: LiveKitSettings, action: unknown, who: VideoAccess) {
  if (action === 'join') return { token: await createPass(lk, who) };
  if (action === 'tidy') return { removed: await removeLeavers(lk, who) };
  throw new Error('bad_action');
}
