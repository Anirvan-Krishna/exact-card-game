import { OPPONENT_SCALE, pileSpot, type Table } from '../animations/layout';

/** One small crossed packet per round won. */
export function WonPile({ table, side, count }: { table: Table; side: number; count: number }) {
  const s = pileSpot(table, side);
  return Array.from({ length: count }, (_, i) => (
    <img key={i} src="/cards/back.svg" alt="" className="table-card layer"
      style={{ transform: `translate(${s.x + i * 2}px, ${s.y - i * 3}px) rotate(${s.rotate + (i % 2 ? 78 : 0)}deg) scale(${OPPONENT_SCALE * 0.62})` }} />
  ));
}
