import { MotionConfig } from 'motion/react';
import { useState } from 'react';
import { isConfigured } from './api';
import { LeaveDialog } from './components/LeaveDialog';
import { useRoom } from './game/useRoom';
import { Home } from './pages/Home';
import { Lobby } from './pages/Lobby';
import { TablePage } from './pages/TablePage';
import { VideoProvider } from './video/VideoContext';

export function App() {
  if (!isConfigured)
    return <main className="home"><h1>Almost there</h1><p className="lede">This site was built without its Supabase
      settings. Add VITE_SUPABASE_URL and VITE_SUPABASE_KEY in your hosting settings, then deploy again.</p></main>;
  return <MotionConfig reducedMotion="user"><Main /></MotionConfig>;
}

function Main() {
  const room = useRoom();
  const [leaving, setLeaving] = useState(false);
  const { state } = room;
  const onLeave = () => setLeaving(true);
  return (
    <VideoProvider state={state} setNotice={room.setNotice}>
      {room.loading ? <main className="home"><p className="lede" role="status">Finding your seat…</p></main>
        : !state ? <Home room={room} />
        : !state.game ? <Lobby state={state} room={room} onLeave={onLeave} />
        : <TablePage key={`${state.roomId}-${state.game.number}`} state={state} room={room} onLeave={onLeave} />}
      {leaving && state && <LeaveDialog state={state} onClose={() => setLeaving(false)}
        onLeave={async () => { await room.leave(); setLeaving(false); }} />}
      <div className="toasts" role="alert">
        {state && room.offline && <p>Connection lost. Trying to reconnect…</p>}
        {room.notice && <p>{room.notice}<button type="button" onClick={() => room.setNotice(null)}>Dismiss</button></p>}
      </div>
    </VideoProvider>
  );
}
