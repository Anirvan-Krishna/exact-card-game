import { forbiddenBid } from '../game/rules';
import type { Game } from '../game/types';

export function BidPanel({ game, busy, onBid }: { game: Game; busy: boolean; onBid: (n: number) => void }) {
  const total = game.bids.reduce<number>((a, b) => a + (b ?? 0), 0);
  const blocked = forbiddenBid(game.bids);
  return (
    <section className="panel" aria-label="Your bid">
      <h2>How many rounds will you win?</h2>
      <div className="bids">
        {Array.from({ length: 14 }, (_, n) => (
          <button key={n} type="button" disabled={busy || n === blocked} onClick={() => onBid(n)}>{n}</button>
        ))}
      </div>
      <p>
        Bids so far add up to {total}.
        {blocked !== null && ` You bid last, so you can’t bid ${blocked}: the total may not be 13.`}
      </p>
    </section>
  );
}
