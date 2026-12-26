import { useEffect, useState } from 'react';
import { isMissing } from '../game/rules';
import type { RoomState } from '../game/types';
import { Modal } from './Modal';

/** Shown to everyone still here when somebody goes: wait for them, or leave too. */
export function PauseNotice({ state, onLeave }: { state: RoomState; onLeave: () => void }) {
  const missing = state.players.filter((p) => p.seat !== state.mySeat && isMissing(p));
  const who = missing.map((p) => p.seat).join();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => setWaiting(false), [who]); // ask again if someone else goes
  if (missing.length === 0) return null;

  const names = new Intl.ListFormat('en').format(missing.map((p) => p.nickname));
  if (waiting)
    return (
      <div className="pause-bar" role="status">
        <span>Paused, waiting for {names}. Room code <b>{state.code}</b></span>
        <button type="button" onClick={onLeave}>Leave room</button>
      </div>
    );
  return (
    <Modal title="Game paused">
      <ul className="missing">{missing.map((p) => (
        <li key={p.seat}><b>{p.nickname}</b> {p.hasLeft ? 'left the room' : 'lost connection'}</li>))}</ul>
      <p>You can wait here. Play carries on from the same point once {names} {missing.length > 1 ? 'are' : 'is'} back,
        using room code <b>{state.code}</b> with the same nickname and PIN.</p>
      <p>If everybody leaves instead, the room and its stats are permanently deleted.</p>
      <div className="actions">
        <button type="button" onClick={onLeave}>Leave room</button>
        <button type="button" className="primary" onClick={() => setWaiting(true)}>Wait in the room</button>
      </div>
    </Modal>
  );
}
