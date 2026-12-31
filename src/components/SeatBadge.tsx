import type { Game, Player } from '../game/types';
import { isMissing } from '../game/rules';
import { SeatVideo } from '../video/SeatVideo';
import { VideoControls } from '../video/VideoControls';

export function SeatBadge({ player, side, game, roundsWon, isTurn, showTurn }:
  { player: Player; side: number; game: Game; roundsWon: number; isTurn: boolean; showTurn: boolean }) {
  const bid = game.bids[player.seat];
  const badge = (
    <div className="seat" data-side={side} data-turn={(isTurn && showTurn) || undefined}
      data-missing={isMissing(player) || undefined}>
      <SeatVideo player={player} />
      <span className="seat-text">
      <span className="seat-name">{side === 0 ? 'You' : player.nickname}</span>
      <span className="seat-bid">
        {bid === null
          ? (game.firstBidder === player.seat ? 'bids first' : 'no bid yet')
          : game.phase === 'bidding' || game.phase === 'trump'
            ? <>bid <b>{bid}</b></>
            : <><b data-exact={roundsWon === bid || undefined}>{roundsWon}</b> of {bid}</>}
      </span>
      </span>
    </div>
  );
  return side === 0 ? <div className="seat-self">{badge}<VideoControls /></div> : badge;
}
