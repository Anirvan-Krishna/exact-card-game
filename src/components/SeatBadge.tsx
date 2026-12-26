import type { Game, Player } from '../game/types';
import { isMissing } from '../game/rules';

export function SeatBadge({ player, side, game, roundsWon, isTurn, showTurn }:
  { player: Player; side: number; game: Game; roundsWon: number; isTurn: boolean; showTurn: boolean }) {
  const bid = game.bids[player.seat];
  return (
    <div className="seat" data-side={side} data-turn={(isTurn && showTurn) || undefined}
      data-missing={isMissing(player) || undefined}>
      <span className="seat-name">{side === 0 ? 'You' : player.nickname}</span>
      <span className="seat-bid">
        {bid === null
          ? (game.firstBidder === player.seat ? 'bids first' : 'no bid yet')
          : game.phase === 'bidding' || game.phase === 'trump'
            ? <>bid <b>{bid}</b></>
            : <><b data-exact={roundsWon === bid || undefined}>{roundsWon}</b> of {bid}</>}
      </span>
    </div>
  );
}
