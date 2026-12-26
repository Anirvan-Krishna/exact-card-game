/** Keeps this browser's view of the room current, and reports it as present. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api';
import { errorText } from '../api/errors';
import type { RoomState } from './types';

const HEARTBEAT_MS = 6000; // the database allows 20 s of silence

/** Ticks from a worker, because browsers slow down page timers in hidden tabs. */
function startTicker(onTick: () => void): () => void {
  const src = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${HEARTBEAT_MS})`]));
  const worker = new Worker(src);
  worker.onmessage = onTick;
  return () => { worker.terminate(); URL.revokeObjectURL(src); };
}

export function useRoom() {
  const [state, setState] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef<RoomState | null>(null);

  const refresh = useCallback(async () => {
    const next = await api.getState();
    const cur = latest.current;
    // Replies can arrive out of order: never step back to an older version.
    if (next && cur && next.roomId === cur.roomId && next.version < cur.version) return;
    if (!next && cur) setNotice('Your seat is no longer open in this browser. Join again to return to it.');
    latest.current = next;
    setState(next);
  }, []);

  const beat = useCallback(async () => {
    try {
      const version = await api.heartbeat();
      // Also catches any change whose live message was missed.
      if (version !== latest.current?.version) await refresh();
      setOffline(false);
    } catch { setOffline(true); }
  }, [refresh]);

  useEffect(() => {
    refresh().catch((e) => setNotice(errorText(e))).finally(() => setLoading(false));
  }, [refresh]);

  const roomId = state?.roomId;
  useEffect(() => {
    if (!roomId) return;
    void beat();
    const stopTicker = startTicker(() => void beat());
    const unsubscribe = api.subscribe(roomId, () => void refresh().catch(() => setOffline(true)));
    return () => { stopTicker(); unsubscribe(); };
  }, [roomId, beat, refresh]);

  /** Runs a move, then refreshes. Problems become a short notice. */
  const act = useCallback(async (work: () => Promise<unknown>) => {
    try {
      await work();
      setNotice(null);
    } catch (e) {
      setNotice(errorText(e));
      if (!(e instanceof ApiError)) return;
    }
    await refresh().catch(() => setOffline(true));
  }, [refresh]);

  const leave = useCallback(async () => {
    try {
      await api.leaveRoom();
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'not_member')) { setNotice(errorText(e)); return; }
    }
    latest.current = null;
    setState(null);
    setNotice(null);
  }, []);

  return { state, loading, offline, notice, setNotice, act, leave };
}
export type Room = ReturnType<typeof useRoom>;
