/**
 * Dev only: computer players that fill the empty seats of a room on the local
 * dev server, so one person can try the game.
 *
 *   npm run bots -- ROOMCODE [server address]
 *
 *   npm run bots -- --watch [server address]
 *
 * --watch: four bots make their own room, and a browser tab opens showing it from
 * the first bot's chair. Nothing starts until you press "Shuffle and deal" there.
 *
 * BOT_FACES=1 with --watch also puts the other three bots on video, with drawn
 * faces (used by `npm run demo:video`).
 *
 * The bots are the strong ones from bot/ (see "Strong bot" in the README). Add --simple
 * for the easier originals. How each strong bot decided is saved in bot-logs/, which
 * Git ignores; read it with `npm run bot:explain`.
 *
 * They use the same calls as a browser, so they see only their own cards. They
 * pause between moves to let the animations finish (BOT_SPEED=10 is 10x faster).
 * They leave on Ctrl+C, or once every human has left.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { simpleMove } from '../bot/simple.ts';
import { StrongBot } from '../bot/strong.ts';

const simple = process.argv.includes('--simple');
const [target, base = 'http://localhost:5173'] = process.argv.slice(2).filter((a) => a !== '--simple');
const watch = target === '--watch';
let code = watch ? null : target;
if (!watch && !/^[A-Za-z0-9]{6}$/.test(code ?? '')) {
  console.error('Usage: npm run bots -- ROOMCODE   or   npm run bots -- --watch');
  process.exit(1);
}
const NAMES = [...(watch ? ['Asha (bot)'] : []), 'Ben (bot)', 'Chen (bot)', 'Dev (bot)'];
const PIN = '0000';
const speed = Number(process.env.BOT_SPEED ?? 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms / speed));

/** Saves how a bot decided. Games carry on if the file cannot be written. */
let logFile = null;
function save(record) {
  try {
    if (!logFile) {
      const folder = fileURLToPath(new URL('../bot-logs/', import.meta.url));
      mkdirSync(folder, { recursive: true });
      logFile = `${folder}${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}-${code}.jsonl`;
    }
    appendFileSync(logFile, `${JSON.stringify(record)}\n`);
  } catch (e) {
    if (logFile !== false) console.log('Could not save decisions:', e.message);
    logFile = false;
  }
}

class Bot {
  constructor(name) {
    this.name = name;
    this.brain = simple ? null : new StrongBot(Math.floor(Math.random() * 2 ** 31));
  }
  async post(path, body = {}) {
    const res = await fetch(`${base}/__local${path}`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'x-user': this.user ?? '' },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  }
  rpc(fn, args) { return this.post(`/rpc/${fn}`, args); }

  async join() {
    this.user = await this.post('/session');
    if (code === null) {
      ({ code } = await this.rpc('create_room', { p_nickname: this.name, p_pin: PIN }));
    } else {
      const r = await this.rpc('join_room', { p_code: code, p_nickname: this.name, p_pin: PIN });
      if (!r.ok) throw new Error(r.error);
    }
    this.beat = setInterval(() => this.rpc('heartbeat').catch(() => {}), 6000);
  }
  async leave() {
    clearInterval(this.beat);
    await this.rpc('leave_room').catch(() => {});
  }

  async move(state) {
    const g = state.game;
    let move;
    if (simple) move = simpleMove(g, state.mySeat);
    else {
      const decision = this.brain.decide(g, state.mySeat);
      save({ ...decision, names: state.players.map((p) => p.nickname) });
      move = decision.move;
    }
    if (g.phase === 'bidding') return this.rpc('place_bid', { p_bid: move });
    if (g.phase === 'trump') return this.rpc('choose_trump', { p_suit: move });
    return this.rpc('play_card', { p_card: move });
  }
}

const bots = [];
let stopping = false;
let hideFaces = async () => {};
async function stop(why) {
  if (stopping) return;
  stopping = true;
  console.log(why);
  for (const b of bots) await b.leave();
  await hideFaces().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', () => stop('Bots leaving.'));
process.on('SIGTERM', () => stop('Bots leaving.'));

try {
  for (const name of NAMES) {
    const bot = new Bot(name);
    await bot.join();
    bots.push(bot);
    console.log(`${name} joined`);
  }
} catch (e) {
  if (e.message !== 'room_full' || bots.length === 0) await stop(`Could not join: ${e.message}`);
}

if (watch) {
  if (process.env.BOT_FACES) {
    const { showFaces } = await import('./faces.mjs');
    hideFaces = await showFaces(base, bots.slice(1).map((b) => b.user));
    console.log('Ben, Chen and Dev are on video');
  }
  // The tab borrows the first bot's login; see src/api/localTransport.ts.
  const url = `${base}/#watch=${bots[0].user}`;
  console.log(`Room ${code}. Watch at ${url}`);
  if (process.platform === 'win32' && !process.env.NO_OPEN)
    spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore' });
  console.log('Waiting for you to press "Shuffle and deal" in that tab.');
}

let seenGame = 0;
let seenRound = 1;
let announced = 0;
let idleSince = Date.now();
while (!stopping) {
  await sleep(500);
  try {
    const state = await bots[0].rpc('get_state');
    if (!state) await stop('The room is gone.');
    if (!watch && state.players.every((p) => p.hasLeft || NAMES.includes(p.nickname))) await stop('Everyone else left.');
    const g = state.game;
    if (watch && (!g || g.phase === 'finished')) {               // do not hold a forgotten room open
      if (Date.now() - idleSince > 30 * 60_000) await stop('Nothing dealt for 30 minutes.');
    } else idleSince = Date.now();
    if (!g) continue;
    if (g.phase === 'finished') {
      if (announced !== g.number) {
        announced = g.number;
        console.log(`Game ${g.number} over:`, state.players.map((p) =>
          `${p.nickname} bid ${g.bids[p.seat]}, made ${g.roundsWon[p.seat]}`).join('; '));
      }
      continue;
    }
    if (state.players.some((p) => !p.connected || p.hasLeft)) continue; // paused
    if (g.number !== seenGame) { seenGame = g.number; seenRound = 1; await sleep(8000); continue; } // shuffle and deal
    if (g.roundNo !== seenRound) { seenRound = g.roundNo; await sleep(2600); continue; }            // round being swept
    for (const bot of bots) {
      const mine = await bot.rpc('get_state');
      if (mine?.game?.turnSeat !== mine?.mySeat) continue;
      await sleep(1100);
      await bot.move(mine);
      break;
    }
  } catch (e) {
    if (e.message !== 'game_paused') console.log('Retrying:', e.message);
  }
}
