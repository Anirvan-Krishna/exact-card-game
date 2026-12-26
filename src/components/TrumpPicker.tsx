import { SUITS } from '../game/cards';
import type { Suit } from '../game/types';

export function TrumpPicker({ busy, onChoose }: { busy: boolean; onChoose: (s: Suit) => void }) {
  return (
    <section className="panel" aria-label="Choose trump">
      <h2>You bid highest. Choose trump</h2>
      <div className="trumps">
        {SUITS.map((s, i) => (
          <button key={s.name} type="button" disabled={busy} onClick={() => onChoose(i as Suit)}>
            <span className={s.red ? 'pip red' : 'pip'}>{s.symbol}</span>{s.name}
          </button>
        ))}
      </div>
    </section>
  );
}
