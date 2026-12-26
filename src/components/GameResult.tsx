import { isMissing } from '../game/rules';
import type { RoomState } from '../game/types';

export function GameResult({ state, busy, onDeal, onStats }:
  { state: RoomState; busy: boolean; onDeal: () => void; onStats: () => void }) {
  const g = state.game!;
  const absent = state.players.filter(isMissing).map((p) => p.nickname);
  const won = g.bids[state.mySeat] === g.roundsWon[state.mySeat];
  return (
    <section className="panel result" aria-label="Game result">
      <h2>{won ? 'You won: exactly your bid' : 'You lost: you missed your bid'}</h2>
      <table>
        <thead><tr><th>Player</th><th>Bid</th><th>Made</th><th>Result</th></tr></thead>
        <tbody>{state.players.map(({ seat, nickname }) => {
          const ok = g.bids[seat] === g.roundsWon[seat];
          return <tr key={seat}><th>{nickname}</th><td>{g.bids[seat]}</td><td>{g.roundsWon[seat]}</td>
            <td className={ok ? 'win' : 'loss'}>{ok ? 'Won' : 'Lost'}</td></tr>;
        })}</tbody>
      </table>
      {absent.length > 0 && <p>Waiting for {new Intl.ListFormat('en').format(absent)} before the next deal.</p>}
      <div className="actions">
        <button type="button" onClick={onStats}>Room stats</button>
        <button type="button" className="primary" disabled={busy || absent.length > 0} onClick={onDeal}>Deal next game</button>
      </div>
    </section>
  );
}
