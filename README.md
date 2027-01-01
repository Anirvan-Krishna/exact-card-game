# Exact: A four player, 13 cards game

Four people in different places share a table. Each says how many of the 13 rounds
they will win, then tries to win **exactly** that many. Everyone sees their own
cards and the middle of the table, and nothing else.

- **Frontend:** React, TypeScript and Vite: a static site, free on Cloudflare Pages
- **Backend:** Supabase free plan: Postgres, anonymous logins and live messages
- **No game server:** the rules run inside the database

Contents: [Rules](#rules) · [Try it offline](#try-it-offline) · [Put it online](#put-it-online) ·
[Design](#design) · [Database](#database) · [Security](#security) · [Code map](#code-map) ·
[Tests](#tests) · [Limits](#free-plan-limits) · [Troubleshooting](#troubleshooting)

## Rules

1. The deck is shuffled and dealt, 13 cards each. Your hand is sorted spades, hearts,
   clubs, diamonds, with the ace high.
2. Going clockwise, each player bids 0 to 13. The last bidder may not make the total 13.
3. The highest bidder chooses trump. If bids tie, the one who bid it first chooses.
4. The first **bidder** leads round 1, whoever chose trump.
5. Follow the suit that was led if you can. Otherwise play anything.
6. The highest trump wins the round. With no trump played, the highest card of the suit
   led wins. The winner leads the next round.
7. After 13 rounds, everyone who made exactly their bid wins. Everyone else loses.
8. Play as many games as you like. The first bidder moves one seat clockwise each game.

### When someone leaves

The game pauses and everyone still there chooses:

- **Wait in the room.** The seat is held. When the player rejoins with the same room code,
  nickname and PIN, they get the same hand, bid and turn, and play resumes. If several
  people left, it resumes once all four are back.
- **Leave the room.** When the last player leaves, the room is permanently deleted.

A closed tab or lost connection pauses the game after about 20 seconds and counts as
leaving after 2 minutes. Reopening the page returns you to your seat.
Before the first deal there is nothing to hold, so leaving simply frees the seat.

## Try it offline

You need [Node.js](https://nodejs.org) 26. (A portable copy may already be in `.tools/node`.
To use it in PowerShell: `$env:Path = "$PWD\.tools\node;$env:Path"`.)

```
npm install
npm run dev
```

Open the address shown in **four browser tabs**; each tab is a separate player. With no
Supabase settings, the dev server runs the real database code in memory. Data vanishes
when you stop it.

## Put it online

### 1. Create the Supabase project

Sign up at [supabase.com](https://supabase.com) and create a project **used only for this
game**: the clean-up job deletes unused anonymous logins in the whole project.

### 2. Allow anonymous sign-ins

In the dashboard, open **Authentication > Sign In / Providers** and turn on
**Anonymous sign-ins**. Players never need an email address.

### 3. Create the database

Either open the **SQL Editor** and run each file in `supabase/migrations`, in name order,
or use the command line:

```
npx supabase login
npx supabase db push --remote=YOUR-PROJECT-REF
```

If the last file reports that `pg_cron` is unavailable, enable it under
**Database > Extensions** and run that file again.

### 4. Connect the app

Copy `.env.example` to `.env.local`. Fill in the project URL and the **publishable** key from
the project's API settings. Run `npm run dev` and play a game in four different browsers or
private windows. (With Supabase, tabs in one browser share a login.)

Never use the *secret* or *service_role* key here.

### 5. Deploy to Cloudflare Pages

1. Push this folder to a GitHub repository.
2. In the Cloudflare dashboard, create a **Pages** project from that repository.
3. Build command: `npm run build`. Output directory: `dist`.
4. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`.
5. Deploy. These values are baked in at build time, so redeploy if you change them.

**On Vercel instead:** import the repository and add the same two variables. `vercel.json` sets the
build command, output directory and headers. The project name becomes your free `.vercel.app` address.

## Design

```
 Browser (one per player)                 Supabase
 ┌──────────────────────┐   1 play_card   ┌───────────────────────────────┐
 │ pages, components    │ ──────────────> │ database functions            │
 │ animations           │                 │   check rules, change tables  │
 │ useRoom ── api ──────│ <────────────── │ 2 "version 42" (no card data) │
 │                      │ ──────────────> │ 3 get_state                   │
 │                      │ <────────────── │   your hand + the middle only │
 └──────────────────────┘                 └───────────────────────────────┘
```

**Rules live in the database.** A browser can be tampered with, so it only *asks* to bid or
play. The functions in `*_gameplay.sql` check whose turn it is, card ownership, following suit
and the total-13 rule. Each move locks the room's row first, so moves happen one at a time and a
double click cannot play twice.

**Signals carry no secrets.** After every change the database broadcasts a version number. Each
browser then calls `get_state`, which builds a view for that player alone.

**Missed signals repair themselves.** Each browser sends a heartbeat every 6 seconds, and the
reply includes the version. If it differs, the browser refreshes. The timer runs in a web worker,
because browsers slow down timers in hidden tabs.

**Fair shuffle.** Fisher-Yates in the database, using cryptographic random bytes and rejecting
values that would introduce bias.

**Animation is separate from game state.** The server moves on as soon as the fourth card lands.
`useMiddleCards` holds the finished round on screen, sweeps it to the winner, then shows the next.
`useDealIntro` runs shuffle, deal, reveal and sort. All durations are in `animations/timing.ts`
and all positions in `animations/layout.ts`. The browser's reduced-motion setting is respected.

### Login

1. The app silently gets an anonymous Supabase login, kept in that browser.
2. Creating or joining a room ties the login to a seat, under a nickname and PIN.
3. The same nickname and PIN move the seat to a new login, for a new device or after leaving.
   The old login is deleted.

### Life of a room

```
create ─> lobby ─(4 players, Deal)─> bidding ─> trump ─> playing ─> finished
                                        ^                               │
                                        └───────── Deal next game ──────┘
        any time: everybody gone ─> room, games, stats and logins deleted
```

The last player pressing **Leave** deletes the room at once. If everyone just closes their tab,
a job that runs every minute deletes the room after 2 minutes of silence.

## Live video (optional)

Players can press **Join video** to appear in a floating circle at the table. Drag a circle to move it
and drag its corner handle to resize it (keyboard: arrows, `+` and `-`). Each player arranges their own
screen; the arrangement is remembered in that browser, and **Reset layout** undoes it. It uses
[LiveKit](https://livekit.com). Without `VITE_LIVEKIT_URL` the button does not exist and the game is
unchanged; if LiveKit fails, the card game carries on.

1. The browser asks the Supabase function `video-token` for a pass.
2. The function asks the database (`video_access`) which room and seat the caller holds, then signs a
   pass for that room and seat: camera and microphone only, valid 10 minutes. It is checked only when
   connecting, so it never ends a call.
3. The browser joins the LiveKit call named after the room. Video never passes through Supabase.

Bots never join the call. They appear as a robot head in the same kind of circle, whether or not video
is set up. A bot is any player whose name ends in `(bot)`.

If someone leaves the game but their browser stays in the call, the other browsers ask the function to
compare the call with the seats, and it removes them. The game stores no video or sound. LiveKit relays
the streams; end-to-end encryption is not turned on.

**Try it on this computer:** `npm run demo:video` starts LiveKit's own server, the offline backend and
four bots. It needs
[`livekit-server`](https://github.com/livekit/livekit/releases), either on your PATH or at
`.tools/livekit/livekit-server.exe`.

**Turn it on for the live site:**

1. Create a LiveKit Cloud project. Copy its URL (`wss://...`), API key and API secret.
2. In Supabase, open **Edge Functions > Secrets** and add `LIVEKIT_URL`, `LIVEKIT_API_KEY` and
   `LIVEKIT_API_SECRET`. Never put the secret in the repository or in a `VITE_` variable.
3. Apply the new migration (setup step 3), then run
   `npx supabase functions deploy video-token --no-verify-jwt`. The function checks the login itself.
4. Add `VITE_LIVEKIT_URL` to the hosting settings and redeploy. Remove it to turn video off.

## Strong bot

`bot/` holds a computer player that tries to make its exact bid and, when it cannot, to make the
others miss theirs. It needs no training data. Every move comes with the numbers behind it.

### Play against it

With the local server running (`npm run dev`, no Supabase settings), in a second window:

```
npm run bots -- --watch       # four strong bots; you watch and press "Shuffle and deal"
npm run bots -- ROOMCODE      # three strong bots join your room
npm run bots -- --simple ROOMCODE     # the easier, original bots
npm run bot:explain           # how the strong bots decided in the last game
```

Decisions are saved in `bot-logs/`, which Git ignores. The bots do not run on the live site.

**On the website:** in the waiting room, press **Add bot** on any empty seat. Bots can be added or removed
only before the first game. A room with only bots left counts as empty and is deleted.

The website's bot runs in the `bot-turn` Supabase function. When a bot is due to move, a player's browser
asks the function to play. The function reads that bot's own cards with the service key, decides, and sends
the move through the same database rules as everyone else's. No reply ever contains the bot's cards, and if
several browsers ask at once only the first counts. Decisions are saved only by `npm run bots`, not online.

Deploy it with `npx supabase db push`, then `npx supabase functions deploy bot-turn --no-verify-jwt`. It
needs no secrets of its own.

### How it decides

1. **See:** its own hand, the bids, trump, rounds won and the cards in the middle. It is given only
   what `get_state` returns to its seat.
2. **Remember:** a card from round r is still remembered at round n with probability
   `ρ = exp(−α · max(0, n − 3) · (n − r) / 12)`, with α = 0.2, halved for queens, kings, aces and
   trumps. Memory is perfect through round 3. A forgotten card stays forgotten.
3. **Count suits:** once 10 cards of a suit have gone it knows exactly how many are left,
   `13 − own − played`, even if it forgot which ones went. From 7 to 9 it knows to within 1.
4. **Imagine:** up to 200 deals that fit all of this. A deal where hands do not match the bids counts
   less, by `exp(−(bid − hand value)² / (2σ²))` per opponent, with σ = 1.3.
5. **Play out:** it tries every legal card in every deal and finishes the game with a fast rule-based
   player. The last three rounds are searched completely instead.
6. **Choose:** the card with the highest `Q = p − λ_now · S`, where p is its own chance to win and S
   is the opponents' chances added together.

**Spite and comebacks.** `λ_now = λ · (1 − p*)`, where p* is its best chance over all legal cards. With
no chance it purely spoils; at a certain win it only plays to win. It recalculates before every card, so
if the game turns while it is spoiling, it goes for the win on that same move. λ must stay below 1/3, so
that a win always scores more than spoiling everyone.

"Nash optimal" is a direction, not a claim: there are about 5.4 × 10²⁸ deals, so an exact equilibrium
cannot be computed. Nor does equilibrium mean that all four lose. At least one always does, because the
bids never total 13.

### Measured results

2,000 games per line-up, on the same deals, at 80 imagined deals per move (200 in real play).
Repeat them with `npm run bot:verify`, `bot:spite` (about 12 minutes).

| Question | Result |
|---|---|
| Strength | wins 79% against three simple bots; a simple bot in the same seat wins 39% |
| Spoiling | once it cannot win, each strong opponent wins 7.8 points less often than with no spite |
| Best spite λ | 0.15: the lowest opponent win rate without measurably fewer own wins. Values from 0.05 to 0.25 are close |
| Four strong bots | all four lose in 14.9% of games |
| Fading or fixed spite | no measurable difference in wins. Both recalculate before every card, so both take comebacks |
| Forgetting | no measurable cost compared with perfect memory |
| Speed | 95% of moves under 8 ms on a laptop |

The strength, spoiling, fading and forgetting rows were measured at λ = 0.25, before λ was tuned.

![Win rates at seven spite values](docs/bot/spite.png)

**Not tuned yet:** `bot/mix.ts` lists eight versions of the bot, from which one can be drawn for each
game to move closer to equilibrium. The full `npm run bot:mix` measurement has not been completed, so
the bot always plays its standard version and no equilibrium gap has been measured.

## Database

| Table | Holds |
|---|---|
| `rooms` | Room code, and the version number that rises with every change |
| `players` | Seat, nickname, hashed PIN, current login, when last seen |
| `games` | Phase, first bidder, whose turn, trump, round number |
| `hands` | Cards still held; a row disappears when its card is played |
| `bids` | Each player's bid and rounds won. Room stats come from here |
| `plays` | Every card played, in order, and which one won the round |

Deleting a room deletes all its rows in the other tables. Seats are 0 to 3, clockwise. Cards are
0 to 51: `card / 13` is the suit (spades, hearts, clubs, diamonds), `card % 13` the rank (two to ace).

Functions a browser can call: `create_room`, `join_room`, `heartbeat`, `leave_room`, `start_game`,
`place_bid`, `choose_trump`, `play_card`, `get_state`. (`can_listen` supports the channel rule.)

## Security

- Browsers have no access to any table, only to the functions above.
- Other players' cards are never sent, only how many they hold. Developer tools show nothing extra.
- Only members can listen to a room's channel, and browsers cannot send on it.
- PINs are stored as bcrypt hashes. Five wrong PINs lock that seat for 5 minutes.
- The project owner can read the tables in the Supabase dashboard. If the owner also plays, the
  others are trusting them not to look.
- "Permanently deleted" means deleted from the live database. Any backups or logs Supabase keeps
  follow Supabase's own retention.

## Code map

```
supabase/migrations/   the backend, in the order it is applied
  ..100_tables.sql            tables, and locking them down
  ..200_helpers.sql           shuffle, room lock, presence, deletion
  ..300_rooms.sql             create, join, heartbeat, leave, clean-up
  ..400_gameplay.sql          deal, bid, trump, play
  ..500_state_and_access.sql  each player's view, and permissions
  ..600_schedule.sql          the every-minute clean-up job
src/
  api/          calls to the backend, and error messages in plain language
  game/         types, card names, display rules, and useRoom (live state)
  animations/   positions, durations and animation stages
  components/   cards, hands, deck, panels and dialogs
  pages/        Home, Lobby, TablePage
dev/            the offline backend and local bots (never deployed)
bot/            the strong bot (runs in the bot-turn function, never in the browser)
  engine, memory, beliefs     fast rules, fading memory, imagined deals
  quick, decide, strong, mix  fast player, choices, the bot, its versions
  explain, arena, tools/      decision records, test games, measurements
docs/bot/       measurements and plots
tests/db/       rule tests against a real Postgres engine
tests/e2e/      a complete game in real browsers
src/video/      live video: the call, preview, cut-outs and controls
supabase/functions/  video-token: issues video passes
public/cards/   card images
```

## Tests

```
npm test            # rules, secrecy, login, leaving, deletion, simulated games
npm run typecheck
npm run test:e2e    # about a minute; needs Microsoft Edge, or BROWSER_CHANNEL=chrome
npm run test:e2e:video   # live video; also needs livekit-server (see Live video)
npm run test:e2e:robots  # bots show as robot heads; also needs livekit-server
npm run test:e2e:bots    # fills seats with Add bot and plays a full game (PEOPLE=2 for two people)
```

`npm test` also checks the bot: its formulas, its memory, that it uses only what its seat can see, and that
its fast simulator agrees with the database over 2,080 random moves. It runs the real migrations in PGlite, an embedded Postgres. The simulation plays 5
random games and compares every round's winner with a separate implementation of the rule.
`test:e2e` plays a full game with four browsers (one a touch-screen phone) while a second room
goes through leaving, waiting, returning and deletion.

These tests replace Supabase's login, live messages and scheduler with small stand-ins. To run the
browser test against a real project, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` first; the
abandoned test room is deleted by the clean-up job about 3 minutes later. Each run uses about 10 of
the 30 anonymous sign-ins allowed per hour.

`OFFLINE=1` makes `test:e2e` ignore `.env.local`. `VIDEO=1` plays the full game with all four on video.

## Free plan limits

- LiveKit: [5,000 participant-minutes and 50 GB a month](https://docs.livekit.io/deploy/admin/quotas-and-limits/),
  about 20 hours with four on video. It is a hard cap: new requests fail, with no extra charges.
- [200 live connections](https://supabase.com/docs/guides/realtime/rate-limits), so at most 50 full tables at once.
- [30 anonymous sign-ins per hour](https://supabase.com/docs/guides/auth/auth-anonymous) from one internet address.
- Projects [pause after a week of inactivity](https://supabase.com/pricing). Resume from the dashboard.

## Troubleshooting

- **"Video is unavailable right now"**: check the three LiveKit secrets, that `video-token` is deployed, and
  this month's LiveKit allowance.
- **No camera or microphone**: allow them in the browser's site settings. Browsers only offer them on https or localhost.
- **"Anonymous sign-ins are turned off"**: do setup step 2.
- **`npm run bots` cannot connect**: the bots need the offline backend. Rename `.env.local` while using them.
- **"Almost there" page after deploying**: the two environment variables were missing at build time.
- **Moves take several seconds to reach others**: live messages aren't arriving, and only the
  heartbeat is. Check that `..500_state_and_access.sql` ran without errors.
- **`ENOENT` or "could not be created" errors on Windows**: if the project is under Documents,
  Windows' *Controlled folder access* may be blocking Node. Check **Windows Security > Virus &
  threat protection > Ransomware protection > Block history**. Allow `node.exe` there or
  move the project elsewhere. Building on Cloudflare is not affected.

## Credits

Card faces: [Vector Playing Cards](https://github.com/notpeter/Vector-Playing-Cards) by Byron Knoll
and contributors, public domain. The card back is original. The code is under the [MIT licence](LICENSE).
