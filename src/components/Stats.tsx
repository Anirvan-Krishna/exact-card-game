import { SUITS } from '../game/cards';
import { seatStats } from '../game/rules';
import type { RoomState } from '../game/types';
import { Modal } from './Modal';

export function Stats({ state, onClose }: { state: RoomState; onClose: () => void }) {
  return (
    <Modal title="Room stats" onClose={onClose}>
      {state.history.length === 0 ? <p>Nothing yet. Stats appear after the first game ends.</p> : <>
        <div className="scroll"><table>
          <thead><tr><th>Player</th><th>Won</th><th>Lost</th><th>Rounds bid</th><th>Rounds made</th></tr></thead>
          <tbody>{state.players.map((p) => {
            const s = seatStats(state.history, p.seat);
            return <tr key={p.seat}><th>{p.nickname}</th><td>{s.won}</td><td>{s.lost}</td><td>{s.bid}</td><td>{s.made}</td></tr>;
          })}</tbody>
        </table></div>
        <h3>Each game, as rounds made / bid</h3>
        <div className="scroll"><table>
          <thead><tr><th>Game</th><th>Trump</th>{state.players.map((p) => <th key={p.seat}>{p.nickname}</th>)}</tr></thead>
          <tbody>{state.history.map((g) => (
            <tr key={g.number}><th>{g.number}</th><td>{SUITS[g.trump].name}</td>
              {state.players.map(({ seat }) => (
                <td key={seat} className={g.bids[seat] === g.roundsWon[seat] ? 'win' : 'loss'}>
                  {g.roundsWon[seat]} / {g.bids[seat]} {g.bids[seat] === g.roundsWon[seat] ? 'won' : 'lost'}
                </td>))}
            </tr>))}</tbody>
        </table></div>
      </>}
      <p className="hint">These are deleted for good when the last player leaves the room.</p>
      <div className="actions"><button type="button" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
