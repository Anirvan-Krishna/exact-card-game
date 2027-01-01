/** One player's round picture: their video, or a robot head for a bot. No name on it;
 * screen readers still get one. */
import type { Track } from 'livekit-client';
import { useEffect, useRef } from 'react';
import { isBot } from '../game/rules';
import type { Player } from '../game/types';
import { useVideo } from './VideoContext';

export function TrackView({ track }: { track: Track }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current!;
    track.attach(el);
    return () => { track.detach(el); };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted />; // sound plays separately
}

function RobotHead() {
  return (
    <svg className="robot" viewBox="0 0 100 100" aria-hidden="true">
      <path className="metal" d="M47 20h6v12h-6zM10 48h10v20H10zM80 48h10v20H80z" />
      <circle className="light" cx="50" cy="16" r="6" />
      <rect className="metal" x="18" y="30" width="64" height="52" rx="13" />
      <rect className="screen" x="26" y="39" width="48" height="23" rx="10" />
      <circle className="light" cx="39" cy="50.5" r="5.5" />
      <circle className="light" cx="61" cy="50.5" r="5.5" />
      <path className="mouth" d="M36 72h28M43 69v6M50 69v6M57 69v6" />
    </svg>
  );
}

/** Shows nothing for people who are not on video. Bots always get the robot head. */
export function SeatVideo({ player }: { player: Player }) {
  const video = useVideo();
  const person = video?.people[player.seat];
  if (!video || player.hasLeft) return null;
  if (!person) return isBot(player)
    ? <span className="cutout" role="img" aria-label={`${player.nickname}, computer player`}><RobotHead /></span> : null;
  const mine = player.seat === video.mySeat;
  const label = `${mine ? 'You' : player.nickname}, ${person.camera ? 'camera on' : 'camera off'}${person.muted ? ', muted' : ''}`;
  return (
    <span className="cutout" role="img" aria-label={label} data-mirror={mine || undefined}
      data-speaking={(person.speaking && !person.muted) || undefined}>
      {person.camera ? <TrackView track={person.camera} /> : <span className="initial">{[...player.nickname][0].toUpperCase()}</span>}
      {person.muted && <svg className="muted" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM6 11a6 6 0 0 0 12 0M12 17v3M4 3l16 18" /></svg>}
    </span>
  );
}
