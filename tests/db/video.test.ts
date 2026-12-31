import { createHmac } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPass, handleVideo } from '../../supabase/functions/_shared/video';
import { createLocalDb, createUser, fullRoom, reset, rpc, silence, state, type Db } from './helpers';

let db: Db; let users: string[];
beforeAll(async () => { db = await createLocalDb(); });
beforeEach(async () => { await reset(db); ({ users } = await fullRoom(db)); });
afterEach(() => vi.unstubAllGlobals());
const lk = { url: 'wss://example.livekit.cloud', key: 'key', secret: 'secret' };

describe('video access', () => {
  it('gives a seated player their own room and seat, and no cards', async () => {
    await rpc(db, users[0], 'start_game');
    const { roomId } = await state(db, users[2]);
    expect(await rpc(db, users[2], 'video_access'))
      .toEqual({ roomId, seat: 2, nickname: 'Chen', seated: [0, 1, 2, 3] });
  });

  it('refuses outsiders, signed-out visitors and players who left', async () => {
    await rpc(db, users[0], 'start_game');
    await expect(rpc(db, await createUser(db), 'video_access')).rejects.toThrow('not_member');
    await expect(rpc(db, null, 'video_access')).rejects.toThrow('permission denied');
    await rpc(db, users[1], 'leave_room');
    await expect(rpc(db, users[1], 'video_access')).rejects.toThrow('not_member');
    expect((await rpc(db, users[0], 'video_access')).seated).toEqual([0, 2, 3]);
    await silence(db, 3, 130);
    await db.query('select private.sweep()');
    await expect(rpc(db, users[3], 'video_access')).rejects.toThrow('not_member');
  });
});

describe('video passes', () => {
  const who = { roomId: 'room-1', seat: 1, nickname: 'Zoë 🎴', seated: [0, 1] };

  it('allow one room, camera and microphone only, for 10 minutes', async () => {
    const [head, body, signature] = (await createPass(lk, who)).split('.');
    expect(createHmac('sha256', 'secret').update(`${head}.${body}`).digest('base64url')).toBe(signature);
    const c = JSON.parse(Buffer.from(body, 'base64url').toString());
    expect(c).toMatchObject({ iss: 'key', sub: 'seat-1', name: 'Zoë 🎴' });
    expect(c.exp - c.nbf).toBe(600);
    expect(c.video).toEqual({ room: 'room-1', roomJoin: true, canSubscribe: true, canPublish: true,
      canPublishSources: ['camera', 'microphone'], canPublishData: false, canUpdateOwnMetadata: false });
  });

  it('tidying removes only people whose seat is empty', async () => {
    const calls: [string, any][] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push([url, JSON.parse(init.body as string)]);
      return Response.json(url.endsWith('ListParticipants')
        ? { participants: [{ identity: 'seat-0' }, { identity: 'seat-1' }, { identity: 'seat-2' }] } : {});
    });
    expect(await handleVideo(lk, 'tidy', who)).toEqual({ removed: ['seat-2'] });
    expect(calls.at(-1)).toEqual(['https://example.livekit.cloud/twirp/livekit.RoomService/RemoveParticipant',
      { room: 'room-1', identity: 'seat-2' }]);
    await expect(handleVideo(lk, 'other', who)).rejects.toThrow('bad_action');
  });
});
