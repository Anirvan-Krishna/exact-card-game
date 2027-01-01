/** Turns a saved decision into words and numbers a person can follow. */
import type { Decision } from './strong.ts';

const SUIT = '♠♥♣♦';
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const cardText = (c: number) => RANKS[c % 13] + SUIT[Math.floor(c / 13)];
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function moveText(d: Decision, move: number): string {
  return d.phase === 'bid' ? `bid ${move}` : d.phase === 'trump' ? `trump ${SUIT[move]}` : cardText(move);
}

/** One sentence, built only from the numbers in the record. */
export function reason(d: Decision): string {
  const others = (o: { others: number[] }) => o.others.reduce((a, x, j) => a + (j === d.seat ? 0 : x), 0);
  const mine = d.options.find((o) => o.move === d.move)!;
  const name = moveText(d, d.move);
  if (d.options.length === 1) return `${name} is the only card it may play.`;
  if (d.phase !== 'card') return `${name} gives the best average score, with a ${pct(mine.win)} chance to win.`;
  if (d.need < 0) return `It has already won too many rounds, so it cannot win. ${name} hurts the others most.`;
  if (d.need > d.left) return `It needs ${d.need} rounds and only ${d.left} are left, so it cannot win. ${name} hurts the others most.`;
  const safest = d.options.reduce((a, o) => (o.win > a.win ? o : a));
  if (mine.win >= d.best - 1e-9) {
    return d.turned ? `The game has turned: its best chance is now ${pct(d.best)}. ${name} goes for the win.`
      : `${name} gives the best chance to win, ${pct(mine.win)}.`;
  }
  if (safest.win - mine.win < 0.005) return `${name} is as good as any for its own chance, ${pct(mine.win)}, and hurts the others more.`;
  return `${name} gives up ${pct(safest.win - mine.win)} of its own chance compared with ${moveText(d, safest.move)}, `
    + `to lower the others' combined chances by ${pct(others(safest) - others(mine))}.`;
}

export function explain(d: Decision, names: string[] = ['Seat 0', 'Seat 1', 'Seat 2', 'Seat 3']): string {
  const rivals = [1, 2, 3].map((i) => (d.seat + i) % 4);
  const head = d.phase === 'bid' ? 'Bidding' : d.phase === 'trump' ? 'Choosing trump'
    : `Round ${d.round}. Needs ${d.need} of the ${d.left} rounds left. Has forgotten ${d.forgotten} of ${d.seen} played cards.`;
  const lines = [...d.options].sort((a, b) => b.score - a.score).map((o) =>
    `  ${moveText(d, o.move).padEnd(8)} bot ${pct(o.win).padStart(4)}   ${rivals.map((j) => `${names[j]} ${pct(o.others[j]).padStart(4)}`).join('   ')}`
    + `   Q = ${o.score.toFixed(2).padStart(5)}${o.move === d.move ? '   <- chosen' : o.worlds < d.options.find((x) => x.move === d.move)!.worlds ? '   (dropped early)' : ''}`);
  return [`${names[d.seat]}: ${head}${d.turned ? ' TURN' : ''}`, ...lines, `  Spite ${d.spite.toFixed(3)}. ${reason(d)}`].join('\n');
}
