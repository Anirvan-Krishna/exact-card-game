/** Keeps one video call alive across the waiting room and every game in a room. */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api } from '../api';
import { errorText } from '../api/errors';
import type { RoomState } from '../game/types';
import type { Call, CallEnd, CallView, Devices } from './call';
import { loadTiles, saveTiles, type Tile, type Tiles } from './tiles';
import { VideoPreview } from './VideoPreview';

const url = import.meta.env.VITE_LIVEKIT_URL as string | undefined;
const EMPTY: CallView = { people: {}, soundBlocked: false };
const ENDED: Record<CallEnd, string | null> = {
  moved: 'Your video is now on in another window or device.',
  removed: null,
  lost: 'Video disconnected. The game isn’t affected. Select Join video to reconnect.',
};

interface Video extends CallView {
  /** False when the site was built without video (no VITE_LIVEKIT_URL). */
  available: boolean;
  status: 'off' | 'preview' | 'joining' | 'on';
  mySeat: number;
  openPreview(): void;
  hangUp(): void;
  setCamera(on: boolean): Promise<void>;
  setMic(on: boolean): Promise<void>;
  allowSound(): void;
  /** Places and sizes this player has chosen, by side; the rest use the defaults. */
  tiles: Tiles;
  moveTile(side: number, tile: Tile): void;
  resetTiles(): void;
}
const Context = createContext<Video | null>(null);
export const useVideo = () => useContext(Context);

export function VideoProvider({ state, setNotice, children }:
  { state: RoomState | null; setNotice: (text: string | null) => void; children: ReactNode }) {
  const [status, setStatus] = useState<Video['status']>('off');
  const [view, setView] = useState(EMPTY);
  const [tiles, setTiles] = useState(loadTiles);
  const arrange = (next: Tiles) => { setTiles(next); saveTiles(next); };
  const call = useRef<Call | null>(null);
  const attempt = useRef(0); // a newer attempt, or hanging up, cancels an older one

  const hangUp = useCallback(() => {
    attempt.current++;
    void call.current?.hangUp();
    call.current = null;
    setStatus('off');
    setView(EMPTY);
  }, []);

  const join = async (devices: Devices) => {
    const mine = ++attempt.current;
    const current = () => attempt.current === mine;
    setStatus('joining');
    try {
      const [{ startCall }, pass] = await Promise.all([import('./call'), api.videoPass()]);
      if (!current()) throw new Error('cancelled');
      const next = await startCall(url!, pass, devices, (v) => { if (current()) setView(v); },
        (why) => { if (current()) { hangUp(); setNotice(ENDED[why]); } });
      if (!current()) { await next.hangUp(); return; }
      call.current = next;
      setStatus('on');
    } catch {
      devices.camera?.stop();
      devices.mic?.stop();
      if (current()) { hangUp(); setNotice(errorText(new ApiError('video_unavailable'))); }
    }
  };
  const change = async (work: (c: Call) => Promise<void>) => {
    try { if (call.current) await work(call.current); }
    catch { setNotice('Your browser didn’t allow that. Check its camera and microphone permissions.'); }
  };

  // Leaving the room, or being moved out of it, ends the call.
  const roomId = state?.roomId;
  useEffect(() => hangUp, [roomId, hangUp]);

  // Someone who left the game but is still in the call gets removed by the server.
  const leaver = status === 'on' && Object.keys(view.people).some((seat) =>
    state?.players.find((p) => p.seat === Number(seat))?.hasLeft !== false);
  useEffect(() => {
    if (!leaver) return;
    const timer = setInterval(() => void api.tidyVideo().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [leaver]);

  return (
    <Context value={{
      ...view, available: Boolean(url), status, mySeat: state?.mySeat ?? -1, hangUp,
      openPreview: () => setStatus('preview'),
      setCamera: (on) => change((c) => c.setCamera(on)),
      setMic: (on) => change((c) => c.setMic(on)),
      allowSound: () => void call.current?.allowSound(),
      tiles, moveTile: (side, tile) => arrange({ ...tiles, [side]: tile }), resetTiles: () => arrange({}),
    }}>
      {children}
      {state && status === 'preview' && <VideoPreview onJoin={join} onClose={() => setStatus('off')} />}
    </Context>
  );
}
