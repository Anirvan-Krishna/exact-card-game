/**
 * Choosing a move. Every option is tried in the same imagined deals, each game is
 * played out, and the option with the best average score is taken:
 *
 *   Q(a) = p(a) - spite_now * S(a)
 *
 * p(a) = the bot's chance to win, S(a) = the opponents' chances added together.
 * For cards, spite fades as the best chance p* rises: spite_now = spite * (1 - p*).
 */
import { Imagination, type Situation, type World } from './beliefs.ts';
import { Sim, trumpChooser } from './engine.ts';
import { finish, handValue, quickBid, quickTrump } from './quick.ts';

export interface Settings {
  spite: number;        // lambda: what one opponent's loss is worth, against its own win
  fade: boolean;        // does spite fade as its own chances rise?
  alpha: number;        // how fast memory fades; 0 = perfect memory
  sigma: number;        // how loosely bids describe hands
  lean: number;         // habit: added to a bid's score per round above its estimate
  worlds: number;       // imagined deals per move
  searchRounds: number; // the last rounds that are searched completely
  timeLimitMs: number;
}
export const DEFAULTS: Settings = {
  spite: 0.15, fade: true, alpha: 0.2, sigma: 1.3, lean: 0, worlds: 200, searchRounds: 3, timeLimitMs: 200,
};

export interface Option { move: number; win: number; others: number[]; score: number; worlds: number }
export interface Choice { move: number; spite: number; best: number; effective: number; options: Option[] }

const bits = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);

/** Tries all options on shared worlds. `play` returns the winners as bits. */
function compare(
  moves: number[], seat: number, s: Settings, fade: boolean, next: () => World,
  play: (move: number, w: World) => number, habit: (move: number) => number = () => 0,
): Choice {
  const n = moves.length;
  const live = moves.map((_, i) => i);
  const wins = moves.map(() => [0, 0, 0, 0]), total = Array(n).fill(0), tried = Array(n).fill(0);
  const results: Uint8Array[] = moves.map(() => new Uint8Array(s.worlds));
  const weights = new Float64Array(s.worlds);
  let sum = 0, squares = 0;
  const started = performance.now();
  const chance = (i: number, j: number) => (total[i] ? wins[i][j] / total[i] : 0);
  const spiteNow = () => fade ? s.spite * (1 - Math.max(...live.map((i) => chance(i, seat)))) : s.spite;
  const score = (i: number, spite: number) => {
    let q = chance(i, seat) + habit(moves[i]);
    for (let j = 0; j < 4; j++) if (j !== seat) q -= spite * chance(i, j);
    return q;
  };
  const limit = n > 1 ? s.worlds : Math.min(s.worlds, 40); // a forced move only needs its odds
  for (let k = 0; k < limit; k++) {
    const w = next();
    weights[k] = w.weight; sum += w.weight; squares += w.weight ** 2;
    for (const i of live) {
      const r = play(moves[i], w);
      results[i][k] = r;
      for (let j = 0; j < 4; j++) if ((r >> j) & 1) wins[i][j] += w.weight;
      total[i] += w.weight; tried[i]++;
    }
    if (n > 1 && k % 25 === 24 && k >= 49 && live.length > 1) { // drop options that are clearly worse
      const spite = spiteNow();
      const u = (r: number) => ((r >> seat) & 1) - spite * bits(r & ~(1 << seat));
      const best = live.reduce((a, b) => (score(b, spite) > score(a, spite) ? b : a));
      for (const i of [...live]) {
        if (i === best) continue;
        const gap = score(best, spite) - score(i, spite);
        let v = 0;
        for (let m = 0; m <= k; m++) v += (weights[m] * (u(results[best][m]) - u(results[i][m]) - gap)) ** 2;
        if (gap > 3 * Math.sqrt(v) / sum && gap > 0.02) live.splice(live.indexOf(i), 1);
      }
    }
    if (k >= 24 && k % 10 === 9 && performance.now() - started > s.timeLimitMs) break;
  }
  const spite = spiteNow();
  const options = moves.map((move, i): Option => ({
    move, win: chance(i, seat), others: [0, 1, 2, 3].map((j) => chance(i, j)), score: score(i, spite), worlds: tried[i],
  }));
  // At a certain win spite has faded to zero, so equal scores are settled by hurting the
  // others most. (A bot built without any spite does not do this.)
  const hurt = (i: number) => (s.spite > 0 ? score(i, 1) - score(i, 0) : 0);
  const best = live.reduce((a, b) => {
    const d = score(b, spite) - score(a, spite);
    return d > 1e-9 || (d > -1e-9 && hurt(b) > hurt(a) + 1e-9) ? b : a;
  });
  return {
    move: moves[best], spite, best: Math.max(...live.map((i) => chance(i, seat))),
    effective: squares ? sum * sum / squares : 0, options,
  };
}

/** Plays out the rest exactly: each seat picks what is best for itself (max^n). */
export function search(g: Sim, spite: number): number {
  if (g.round > 13) return g.winners();
  const s = g.turn, hands = g.hands, base = s * 4;
  const only = g.played > 0 && hands[base + g.led] ? g.led : -1;
  const { turn, round, played, led, bestKey, bestSeat } = g;
  let bestScore = -Infinity, result = 0;
  for (let x = 0; x < 4; x++) {
    if (only >= 0 && x !== only) continue;
    for (let m = hands[base + x]; m; m &= m - 1) {
      const r = 31 - Math.clz32(m & -m);
      g.play(x, r);
      const ended = played === 3 ? g.turn : -1;
      const w = search(g, spite);
      if (ended >= 0) g.won[ended]--;
      hands[base + x] |= 1 << r; g.gone[x] &= ~(1 << r);
      g.turn = turn; g.round = round; g.played = played; g.led = led; g.bestKey = bestKey; g.bestSeat = bestSeat;
      const u = ((w >> s) & 1) - spite * bits(w & ~(1 << s));
      if (u > bestScore) { bestScore = u; result = w; if (u >= 1) return w; }
    }
  }
  return result;
}

export interface Table extends Situation { firstBidder: number; trump: number }

export function chooseBid(t: Table, s: Settings, random: () => number): Choice {
  const mine = new Int32Array(4);
  for (const c of t.hand) mine[(c / 13) | 0] |= 1 << (c % 13);
  const made = t.bids.filter((b) => b !== null), sum = made.reduce((a, b) => a + b, 0);
  const centre = Math.round(Math.max(0, handValue(mine)));
  const moves: number[] = [];
  for (let b = Math.max(0, centre - 2); b <= Math.min(13, centre + 2); b++)
    if (made.length < 3 || sum + b !== 13) moves.push(b);
  const deals = new Imagination(t, random), g = new Sim();
  return compare(moves, t.seat, s, false, () => deals.next(), (bid, w) => {
    setUp(g, w);
    let n = 0, total = 0;
    for (let i = 0; i < 4; i++) {
      const j = (t.firstBidder + i) & 3;
      g.bids[j] = t.bids[j] ?? (j === t.seat ? bid : quickBid(handValue(w.hands, j * 4), n, total));
      n++; total += g.bids[j];
    }
    const chooser = trumpChooser(g.bids, t.firstBidder);
    g.trump = quickTrump(w.hands, chooser * 4);
    g.turn = t.firstBidder;
    return finish(g);
  }, (bid) => s.lean * (bid - centre));
}

export function chooseTrump(t: Table, s: Settings, random: () => number): Choice {
  const deals = new Imagination(t, random), g = new Sim();
  return compare([0, 1, 2, 3], t.seat, s, false, () => deals.next(), (trump, w) => {
    setUp(g, w);
    for (let j = 0; j < 4; j++) g.bids[j] = t.bids[j]!;
    g.trump = trump;
    g.turn = t.firstBidder;
    return finish(g);
  });
}

/** `middle` = the cards on the table now, in order; `legal` = the cards it may play. */
export function chooseCard(
  t: Table, won: number[], round: number, middle: { seat: number; card: number }[], legal: number[],
  s: Settings, random: () => number,
): Choice {
  const deals = new Imagination(t, random), g = new Sim();
  const exact = round > 13 - s.searchRounds;
  return compare(legal, t.seat, s, s.fade, () => deals.next(), (card, w) => {
    setUp(g, w);
    for (let j = 0; j < 4; j++) { g.bids[j] = t.bids[j]!; g.won[j] = won[j]; }
    g.trump = t.trump; g.round = round; g.turn = t.seat; g.played = middle.length;
    if (middle.length) {
      g.led = (middle[0].card / 13) | 0;
      for (const p of middle) {
        const k = g.key((p.card / 13) | 0, p.card % 13);
        if (k > g.bestKey) { g.bestKey = k; g.bestSeat = p.seat; }
      }
    }
    g.play((card / 13) | 0, card % 13);
    return exact ? search(g, s.spite) : finish(g);
  });
}

function setUp(g: Sim, w: World): void {
  g.hands.set(w.hands); g.gone.set(w.gone); g.won.fill(0);
  g.round = 1; g.played = 0; g.led = -1; g.bestKey = -1; g.bestSeat = -1;
}
