import { describe, expect, it } from 'vitest';
import { playGame } from './arena.ts';
import { Imagination, isComplete } from './beliefs.ts';
import { chooseCard, DEFAULTS, search, type Table } from './decide.ts';
import { Sim, count, rng, shuffle } from './engine.ts';
import { Memory, recallChance, type Seen } from './memory.ts';
import { MixedBot, VERSIONS, draw } from './mix.ts';
import { StrongBot, type View } from './strong.ts';

const card = (s: string) => 'SHCD'.indexOf(s.at(-1)!) * 13 + '23456789TJQKA'.indexOf(s[0]);
/** A random legal position, seen from seat 0, after `rounds` full rounds. */
function position(seed: number, rounds: number) {
  const random = rng(seed), g = new Sim(), log: Seen[] = [];
  shuffle([...Array(52).keys()], random).forEach((c, i) => { g.hands[(i & 3) * 4 + ((c / 13) | 0)] |= 1 << (c % 13); });
  g.trump = Math.floor(random() * 4);
  while (g.round <= rounds) {
    const legal = g.legal(), c = legal[Math.floor(random() * legal.length)];
    log.push({ round: g.round, seat: g.turn, card: c });
    g.play((c / 13) | 0, c % 13);
  }
  const hand: number[] = [];
  for (let c = 0; c < 52; c++) if (g.hands[(c / 13) | 0] & (1 << (c % 13))) hand.push(c);
  return { g, log, hand, left: 13 - rounds };
}
function table(p: ReturnType<typeof position>, alpha: number, seed: number, round: number): Table {
  const m = new Memory(0, alpha, seed);
  m.watch(p.log);
  return { seat: 0, hand: p.hand, handCounts: Array(4).fill(p.left), bids: [3, 3, 3, 3], sigma: 1.3, firstBidder: 0, trump: p.g.trump, recall: m.recall(round, p.g.trump) };
}

describe('memory', () => {
  it('forgets at the rate of the formula: 65% left at round 9', () => {
    const log = Array.from({ length: 8 }, (_, i) => ({ round: i + 1, seat: 1, card: i })); // low spades, trump is clubs
    const kept = Array(8).fill(0), N = 20000;
    for (let seed = 0; seed < N; seed++) {
      const m = new Memory(0, 0.2, seed);
      m.watch(log);
      for (const c of m.recall(9, 2).cards) kept[c.card]++;
    }
    kept.forEach((k, i) => expect(k / N).toBeCloseTo(recallChance(0.2, 9, i + 1), 1.7));
    expect(kept.reduce((a, b) => a + b, 0) / N / 8).toBeCloseTo(0.6545, 1.9);
  });
  it('is perfect through round 3, never remembers again, and keeps its own plays', () => {
    for (let seed = 1; seed < 60; seed++) {
      const p = position(seed, 12), m = new Memory(0, 0.2, seed);
      m.watch(p.log);
      let before = new Set<number>(p.log.map((x) => x.card));
      for (let n = 1; n <= 13; n++) {
        const early = new Memory(0, 0.2, seed);
        early.watch(p.log.filter((x) => x.round < n));
        const r = early.recall(n, p.g.trump), now = new Set(r.cards.map((x) => x.card));
        if (n <= 3) expect(r.forgotten).toBe(0);
        expect(r.forgotten + r.cards.length).toBe((n - 1) * 4);
        for (const x of p.log) if (x.round < n - 1 && !before.has(x.card)) expect(now.has(x.card)).toBe(false);
        for (const x of p.log) if (x.round < n && x.seat === 0) expect(now.has(x.card)).toBe(true);
        before = now;
      }
    }
  });
  it('knows a suit is nearly used up even when it forgets which cards went', () => {
    const plays = (n: number) => Array.from({ length: n }, (_, i) => ({ round: i + 1, seat: 1, card: 13 + i }));
    const at = (n: number) => { const m = new Memory(0, 5, 1); m.watch(plays(n)); return m.recall(13, 0).suits[1]; };
    expect([at(6), at(8), at(10), at(12)]).toEqual(
      [{ kind: 'none' }, { kind: 'rough', played: 8 }, { kind: 'exact', played: 10 }, { kind: 'exact', played: 12 }]);
  });
});

describe('imagined deals', () => {
  it('are complete and keep to everything the bot knows', () => {
    let exact = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const rounds = 1 + (seed % 12), p = position(seed, rounds), t = table(p, 0.2, seed, rounds + 1);
      const deals = new Imagination(t, rng(seed));
      for (let k = 0; k < 20; k++) {
        const w = deals.next();
        expect(isComplete(w)).toBe(true);
        for (let j = 0; j < 4; j++) expect([0, 1, 2, 3].reduce((n, x) => n + count(w.hands[j * 4 + x]), 0)).toBe(p.left);
        for (let x = 0; x < 4; x++) {
          expect(w.hands[x]).toBe(p.g.hands[x]);
          expect(w.gone[x] & t.recall.gone[x]).toBe(t.recall.gone[x]);
          const k2 = t.recall.suits[x];
          if (k2.kind === 'exact') { exact++; expect(count(w.gone[x])).toBe(k2.played); }
          for (let j = 1; j < 4; j++) if (t.recall.empty[j * 4 + x]) expect(w.hands[j * 4 + x]).toBe(0);
        }
      }
    }
    expect(exact).toBeGreaterThan(500);
  });
  it('always exist, even late in the game with a poor memory', () => {
    for (let seed = 1; seed <= 6000; seed++) {
      const rounds = 5 + (seed % 8), p = position(seed, rounds), t = table(p, [0.2, 0.6, 2][seed % 3], seed, rounds + 1);
      const deals = new Imagination(t, rng(seed));
      for (let k = 0; k < 3; k++) expect(isComplete(deals.next())).toBe(true);
    }
  });
  it('are found even when random filling would almost never fit', () => {
    // Seat 2 can hold only clubs and seat 3 only diamonds. Each needs 4, and just 4 of each are
    // left, so all 8 forgotten cards must be spades or hearts: a 0.4% chance at random.
    const gone = new Int32Array(4), cards = (s: string) => s.split(' ').map(card);
    const unplaced = cards('2S 3S 4S 5S 6S 7S 2H 3H 4H 5H 6H 7H 2C 3C 4C 5C 2D 3D 4D 5D'), hand = cards('AS KS QS JS');
    for (let c = 0; c < 52; c++) if (!unplaced.includes(c) && !hand.includes(c)) gone[(c / 13) | 0] |= 1 << (c % 13);
    const may = [[], [0, 1, 2, 3], [2], [3]] as number[][];
    const empty = Array.from({ length: 16 }, (_, i) => i >= 4 && !may[i >> 2].includes(i % 4));
    const t: Table = { seat: 0, hand, handCounts: [4, 4, 4, 4], bids: [1, 1, 1, 1], sigma: 1.3, firstBidder: 0, trump: 0,
      recall: { cards: [], gone, forgotten: 8, empty, suits: Array(4).fill({ kind: 'none' }) } };
    for (let seed = 1; seed <= 100; seed++) {
      const w = new Imagination(t, rng(seed)).next();
      expect(isComplete(w)).toBe(true);
      expect([count(w.hands[2 * 4 + 2]), count(w.hands[3 * 4 + 3])]).toEqual([4, 4]);
      expect(count(w.hands[4]) + count(w.hands[5])).toBe(4);
    }
  });
  it('match the odds in the design: 0.67 with the suit count', () => {
    // 11 hearts played, 6 remembered; the bot holds the queen and cannot place king or ace.
    const hearts = '23456789T'.split('').map((r) => card(`${r}H`)), jack = card('JH');
    const others = [...Array(52).keys()].filter((c) => Math.floor(c / 13) !== 1);
    const gone = new Int32Array(4);
    const remembered = [...hearts.slice(0, 6), ...others.slice(0, 29)];
    for (const c of remembered) gone[(c / 13) | 0] |= 1 << (c % 13);
    // Rounds left: 2. Opponents hold 6, the bot 2, so 44 are played and 9 are forgotten.
    const t: Table = {
      seat: 0, hand: [card('QH'), others[38]], handCounts: [2, 2, 2, 2], bids: [1, null, null, null], sigma: 1.3, firstBidder: 0, trump: 0,
      recall: { cards: [], gone, forgotten: 9, empty: Array(16).fill(false), suits: [{ kind: 'none' }, { kind: 'exact', played: 11 }, { kind: 'none' }, { kind: 'none' }] },
    };
    expect([card('KH'), card('AH'), jack].every((c) => !remembered.includes(c))).toBe(true);
    const deals = new Imagination(t, rng(5)), N = 20000;
    let safe = 0;
    for (let k = 0; k < N; k++) {
      const w = deals.next();
      if (!((w.hands[5] | w.hands[9] | w.hands[13]) & (3 << 11))) safe++;
    }
    expect(safe / N).toBeCloseTo(4 / 6, 1.7);
  });
});

describe('the mix of versions', () => {
  it('draws versions by weight', () => {
    const v = [0.5, 0, 0.5].map((weight, i) => ({ name: String(i), settings: {}, weight }));
    expect([0, 0.49, 0.51, 0.999].map((u) => draw(u, v).name)).toEqual(['0', '0', '2', '2']);
    expect(VERSIONS.reduce((a, x) => a + x.weight, 0)).toBeCloseTo(1, 6);
  });
  it('plays complete legal games and keeps one version for a whole game', () => {
    const bots = [1, 2, 3, 4].map((seed) => new MixedBot(seed)), used = [0, 1, 2, 3].map(() => new Set<string>());
    playGame(5, bots.map((b) => (v: View, s: number) => { const d = b.decide(v, s); used[s].add(d.version); return d.move; }));
    expect(used.map((u) => u.size)).toEqual([1, 1, 1, 1]);
  });
});

describe('decisions', () => {
  it('searches the ending exactly', () => {
    /** Slow, separate version to compare with. */
    const slow = (g: Sim, spite: number): number[] => {
      if (g.round > 13) return [0, 1, 2, 3].map((s) => +(g.won[s] === g.bids[s]));
      let best: number[] = [], top = -Infinity;
      for (const c of g.legal()) {
        const n = new Sim().copy(g);
        n.play((c / 13) | 0, c % 13);
        const w = slow(n, spite);
        const u = w[g.turn] - spite * (w.reduce((a, b) => a + b, 0) - w[g.turn]);
        if (u > top) { top = u; best = w; }
      }
      return best;
    };
    for (let seed = 1; seed <= 25; seed++) {
      const { g } = position(seed, 11);
      for (let s = 0; s < 4; s++) g.bids[s] = g.won[s] + (seed + s) % 3;
      const before = JSON.stringify(g), w = search(g, 0.25);
      expect(JSON.stringify(g)).toBe(before); // leaves the position as it was
      expect([0, 1, 2, 3].map((s) => (w >> s) & 1)).toEqual(slow(g, 0.25));
    }
  });
  it('fades spite by exactly 1 - p*, scores with it, and spoils fully when locked out', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const p = position(seed, 6), t = table(p, 0.2, seed, 7), won = [...p.g.won];
      const choose = (need: number) => {
        const bids = [won[0] + need, 2, 2, 3];
        return chooseCard({ ...t, bids }, won, 7, [], p.hand, { ...DEFAULTS, timeLimitMs: Infinity, worlds: 60 }, rng(seed));
      };
      const d = choose(2);
      expect(d.spite).toBeCloseTo(DEFAULTS.spite * (1 - d.best), 10);
      for (const o of d.options) expect(o.score).toBeCloseTo(o.win - d.spite * (o.others[1] + o.others[2] + o.others[3]), 10);
      for (const need of [-1, 8]) {
        const l = choose(need); // 7 rounds left: both impossible
        expect([l.best, l.spite]).toEqual([0, DEFAULTS.spite]);
      }
    }
  });
  it('cashes in: takes a sure win even if spoiling is possible', () => {
    // Last round. The bot leads, needs one, and holds the only trump still out.
    const gone = new Int32Array(4), all = [...Array(52).keys()];
    const out = [card('2S'), card('3H'), card('4H'), card('5H')];
    for (const c of all) if (!out.includes(c)) gone[(c / 13) | 0] |= 1 << (c % 13);
    const v: Table = { seat: 0, hand: [card('2S')], handCounts: [1, 1, 1, 1], bids: [1, 1, 1, 1], sigma: 1.3, firstBidder: 0, trump: 0,
      recall: { cards: [], gone, forgotten: 0, empty: Array(16).fill(false), suits: Array(4).fill({ kind: 'none' }) } };
    const d = chooseCard(v, [0, 4, 4, 4], 13, [], [card('2S')], DEFAULTS, rng(1));
    expect([d.best, d.spite]).toEqual([1, 0]);
  });
  it('depends only on what its seat can see, and repeats exactly', () => {
    const settings = { timeLimitMs: Infinity, worlds: 40 };
    const run = () => {
      const moves: number[] = [], views: string[] = [];
      const bots = [0, 1, 2, 3].map(() => new StrongBot(7, settings));
      playGame(11, bots.map((b) => (v: View, s: number) => {
        views.push(JSON.stringify(v));
        // Every field a seat receives is public or its own.
        expect(Object.keys(v).sort()).toEqual(['bids', 'firstBidder', 'hand', 'handCounts', 'number', 'phase', 'plays', 'roundNo', 'roundsWon', 'trump']);
        const m = b.decide(v, s).move;
        moves.push(m);
        return m;
      }));
      return moves;
    };
    expect(run()).toEqual(run());
  });
  it('cannot use the name of a card it has forgotten', () => {
    // Two histories that differ only in which low spade was thrown away in round 1.
    const view = (lost: number): View => ({
      number: 1, phase: 'playing', firstBidder: 0, trump: 1, roundNo: 1, hand: [], handCounts: [], bids: [], roundsWon: [],
      plays: [{ round: 1, seat: 1, card: lost }],
    });
    let tested = 0;
    for (let seed = 0; seed < 400; seed++) {
      const [a, b] = [0, 1].map((lost) => { const m = new Memory(0, 0.2, seed); m.watch(view(lost).plays); return m.recall(12, 1); });
      if (a.forgotten && b.forgotten) { tested++; expect(a).toEqual(b); }
    }
    expect(tested).toBeGreaterThan(50);
  });
});
