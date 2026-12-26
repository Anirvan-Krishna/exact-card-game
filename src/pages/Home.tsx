import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Room } from '../game/useRoom';

export function Home({ room }: { room: Room }) {
  const invited = decodeURIComponent(location.hash.slice(1)).toUpperCase().slice(0, 6);
  const [mode, setMode] = useState<'join' | 'create'>(invited ? 'join' : 'create');
  const [code, setCode] = useState(invited);
  const [nickname, setNickname] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await room.act(() => (mode === 'join' ? api.joinRoom(code, nickname, pin) : api.createRoom(nickname, pin)));
    setBusy(false);
  };

  return (
    <main className="home">
      <div className="fan" aria-hidden="true">
        {['AS', 'KH', 'QC', 'JD'].map((c) => <img key={c} src={`/cards/${c}.webp`} alt="" />)}
      </div>
      <h1>Exact</h1>
      <p className="tagline">A four player, 13 cards game</p>
      <p className="lede">Say how many rounds you’ll win, then win exactly that many.</p>
      <form className="panel" onSubmit={submit}>
        <div className="tabs" role="group" aria-label="Create or join">
          <button type="button" aria-pressed={mode === 'create'} onClick={() => setMode('create')}>New room</button>
          <button type="button" aria-pressed={mode === 'join'} onClick={() => setMode('join')}>Join a room</button>
        </div>
        {mode === 'join' && (
          <label>Room code
            <input className="code" name="code" value={code} maxLength={6} required autoComplete="off" autoCapitalize="characters"
              onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </label>)}
        <label>Nickname
          <input name="nickname" value={nickname} maxLength={16} required autoComplete="off"
            onChange={(e) => setNickname(e.target.value)} />
        </label>
        <label>PIN
          <input name="pin" type="password" value={pin} inputMode="numeric" pattern="[0-9]{4,8}" title="4 to 8 digits" maxLength={8}
            required autoComplete="off" onChange={(e) => setPin(e.target.value)} />
          <small>4 to 8 digits. You need it to get your seat back if you leave or switch device.</small>
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'One moment…' : mode === 'join' ? 'Take a seat' : 'Create room'}
        </button>
      </form>
    </main>
  );
}
