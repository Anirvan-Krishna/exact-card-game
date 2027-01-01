/** The card table. Mounted afresh for each game (see App.tsx). */
import { useLayoutEffect, useRef, useState } from 'react';
import { cardWidth, sideOf, type Table } from '../animations/layout';
import { useDealIntro } from '../animations/useDealIntro';
import { useMiddleCards } from '../animations/useMiddleCards';
import { api } from '../api';
import { BidPanel } from '../components/BidPanel';
import { Deck } from '../components/Deck';
import { GameResult } from '../components/GameResult';
import { Hand } from '../components/Hand';
import { Middle } from '../components/Middle';
import { OpponentHand } from '../components/OpponentHand';
import { PauseNotice } from '../components/PauseNotice';
import { SeatBadge } from '../components/SeatBadge';
import { Stats } from '../components/Stats';
import { TrumpPicker } from '../components/TrumpPicker';
import { WonPile } from '../components/WonPile';
import { SUITS } from '../game/cards';
import { isMissing, legalCards } from '../game/rules';
import { useBotTurns } from '../game/useBotTurns';
import type { RoomState } from '../game/types';
import type { Room } from '../game/useRoom';
import { VideoLayer } from '../video/VideoLayer';

function useTableSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [table, setTable] = useState<Table | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setTable({ w: el.clientWidth, h: el.clientHeight, card: cardWidth(el.clientWidth, el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, table };
}

export function TablePage({ state, room, onLeave }: { state: RoomState; room: Room; onLeave: () => void }) {
  const game = state.game!;
  const { mySeat, players } = state;
  const { ref, table } = useTableSize();
  const [busy, setBusy] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const intro = useDealIntro(game.phase === 'bidding' && game.bids.every((b) => b === null));
  const middle = useMiddleCards(game);

  const act = async (work: () => Promise<unknown>) => { setBusy(true); await room.act(work); setBusy(false); };
  const settled = intro === 'ready' && !middle.holding;
  const paused = players.some(isMissing) && game.phase !== 'finished';
  useBotTurns(state, settled && !paused, room.setNotice);
  const myTurn = settled && !paused && game.turnSeat === mySeat;
  const legal = myTurn && game.phase === 'playing' && !busy ? legalCards(game.hand, middle.cards) : null;
  const nameOf = (seat: number) => (seat === mySeat ? 'You' : players.find((p) => p.seat === seat)!.nickname);
  const dealOffset = (seat: number) => (seat - game.firstBidder + 4) % 4;

  const status = () => {
    if (intro !== 'ready') return intro === 'shuffle' ? 'Shuffling' : 'Dealing';
    if (middle.winner !== null) return `${nameOf(middle.winner)} won the round`;
    if (game.turnSeat === null) return 'Game over';
    const verb = { bidding: 'bid', trump: 'choose trump', playing: 'play a card', finished: '' }[game.phase];
    return game.turnSeat === mySeat ? `Your turn to ${verb}` : `Waiting for ${nameOf(game.turnSeat)} to ${verb}`;
  };

  return (
    <div className="table-page">
      <header>
        <span>Room <b>{state.code}</b></span>
        <span className="game-no">Game <b>{game.number}</b></span>
        {game.trump !== null && <>
          <span>Trump <b className={SUITS[game.trump].red ? 'red-chip' : 'black-chip'}>{SUITS[game.trump].symbol} {SUITS[game.trump].name}</b></span>
          <span className="round-count">Round <b>{game.roundNo}</b> of 13</span>
        </>}
        <span className="spacer" />
        <button type="button" onClick={() => setShowStats(true)}>Stats</button>
        <button type="button" onClick={onLeave}>Leave</button>
      </header>

      <div className="felt" ref={ref} style={table ? { '--card': `${table.card}px` } as React.CSSProperties : undefined}>
        {table && <>
          <div className="stage">
            {(intro === 'shuffle' || intro === 'deal') && <Deck table={table} stage={intro} />}
            {players.filter((p) => p.seat !== mySeat).map((p) => (
              <OpponentHand key={p.seat} table={table} intro={intro} side={sideOf(p.seat, mySeat)}
                count={game.handCounts[p.seat]} dealOffset={dealOffset(p.seat)} />))}
            {players.map((p) => <WonPile key={p.seat} table={table} side={sideOf(p.seat, mySeat)} count={middle.roundsWon[p.seat]} />)}
            <Hand table={table} intro={intro} cards={game.hand} dealOffset={dealOffset(mySeat)}
              legal={legal} onPlay={(c) => act(() => api.playCard(c))} />
            <Middle table={table} cards={middle.cards} mySeat={mySeat} winner={middle.winner} sweeping={middle.sweeping} />
          </div>
          <VideoLayer table={table} players={players} mySeat={mySeat} />
          {players.map((p) => (
            <SeatBadge key={p.seat} player={p} side={sideOf(p.seat, mySeat)} game={game}
              roundsWon={middle.roundsWon[p.seat]} isTurn={game.turnSeat === p.seat} showTurn={settled} />))}
          <p className="status" role="status" data-mine={myTurn || undefined}>{status()}</p>
          {myTurn && game.phase === 'bidding' && <BidPanel game={game} busy={busy} onBid={(n) => act(() => api.placeBid(n))} />}
          {myTurn && game.phase === 'trump' && <TrumpPicker busy={busy} onChoose={(s) => act(() => api.chooseTrump(s))} />}
          {game.phase === 'finished' && settled &&
            <GameResult state={state} busy={busy} onDeal={() => act(api.startGame)} onStats={() => setShowStats(true)} />}
        </>}
      </div>
      {game.phase !== 'finished' && <PauseNotice state={state} onLeave={onLeave} />}
      {showStats && <Stats state={state} onClose={() => setShowStats(false)} />}
    </div>
  );
}
