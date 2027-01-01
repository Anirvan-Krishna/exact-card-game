import { useState } from 'react';
import { api } from '../api';
import { isMissing } from '../game/rules';
import type { RoomState } from '../game/types';
import type { Room } from '../game/useRoom';
import { SeatVideo } from '../video/SeatVideo';
import { VideoControls } from '../video/VideoControls';

export function Lobby({ state, room, onLeave }: { state: RoomState; room: Room; onLeave: () => void }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = state.players.length === 4 && !state.players.some(isMissing);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/#${state.code}`);
      setCopied(true);
    } catch { room.setNotice(`Couldn’t copy. Share this code instead: ${state.code}`); }
  };
  const act = async (work: () => Promise<unknown>) => { setBusy(true); await room.act(work); setBusy(false); };
  return (
    <main className="lobby">
      <p className="lede">Invite friends with this room code, or add bots</p>
      <div className="big-code">{state.code}</div>
      <button type="button" onClick={copy}>{copied ? 'Invite link copied' : 'Copy invite link'}</button>
      <ol className="seats">
        {[0, 1, 2, 3].map((seat) => {
          const p = state.players.find((x) => x.seat === seat);
          return (
            <li key={seat} data-empty={!p || undefined}>
              {p ? <><SeatVideo player={p} /><span><b>{p.nickname}</b>{seat === state.mySeat && ' (you)'}{isMissing(p) && ', reconnecting'}</span>
                {p.isBot && <button type="button" disabled={busy} aria-label={`Remove ${p.nickname}`}
                  onClick={() => act(() => api.removeBot(seat))}>Remove</button>}</>
                : <><span>Empty seat</span>
                  <button type="button" disabled={busy} aria-label={`Add bot to seat ${seat + 1}`}
                    onClick={() => act(() => api.addBot(seat))}>Add bot</button></>}
            </li>);
        })}
      </ol>
      <VideoControls />
      <div className="actions">
        <button type="button" onClick={onLeave}>Leave room</button>
        <button type="button" className="primary" disabled={!ready || busy}
          onClick={() => act(api.startGame)}>
          {ready ? 'Shuffle and deal' : `Waiting for ${4 - state.players.filter((p) => !isMissing(p)).length} more`}
        </button>
      </div>
    </main>
  );
}
