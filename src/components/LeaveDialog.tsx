import { useState } from 'react';
import type { RoomState } from '../game/types';
import { Modal } from './Modal';

export function LeaveDialog({ state, onLeave, onClose }:
  { state: RoomState; onLeave: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const last = state.players.every((p) => p.seat === state.mySeat || p.hasLeft);
  return (
    <Modal title="Leave the room?" onClose={onClose}>
      <p>{last
        ? 'You’re the last one here. Leaving permanently deletes this room, its games and its stats.'
        : state.game
          ? `Your seat is kept, and the game waits. To come back, join room ${state.code} with the same nickname and PIN.`
          : 'No game has started, so your seat becomes free for someone else.'}</p>
      <div className="actions">
        <button type="button" onClick={onClose}>Stay</button>
        <button type="button" className="danger" disabled={busy}
          onClick={() => { setBusy(true); void onLeave().finally(() => setBusy(false)); }}>
          {last ? 'Leave and delete room' : 'Leave room'}
        </button>
      </div>
    </Modal>
  );
}
