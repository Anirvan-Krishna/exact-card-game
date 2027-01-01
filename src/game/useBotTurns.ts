/** Prompts the server when a bot is due to move, once this screen's animations are done. */
import { useEffect } from 'react';
import { api } from '../api';
import { errorText } from '../api/errors';
import { isMissing } from './rules';
import type { RoomState } from './types';

const THINKING = 900;   // a pause, so each move can be followed
const BACKUP = 5000;    // other players step in if the first one's browser does not
const RETRY = 4000;

export function useBotTurns(state: RoomState, ready: boolean, setNotice: (text: string | null) => void) {
  const { players, mySeat, version } = state;
  const botsTurn = players.some((p) => p.isBot && p.seat === state.game?.turnSeat);
  const first = players.find((p) => !p.isBot && !isMissing(p))?.seat === mySeat;
  const due = ready && botsTurn;
  useEffect(() => {
    if (!due) return;
    let timer = 0, failures = 0, stopped = false;
    const ask = async () => {
      try {
        await api.botTurn();
        if (failures >= 2 && !stopped) setNotice(null);
        failures = 0;
      } catch (e) {
        if (++failures === 2 && !stopped) setNotice(errorText(e));
      }
      if (!stopped) timer = window.setTimeout(ask, RETRY); // normally cancelled by the bot's move
    };
    timer = window.setTimeout(ask, first ? THINKING : BACKUP);
    return () => { stopped = true; clearTimeout(timer); };
  }, [due, first, version, setNotice]);
}
