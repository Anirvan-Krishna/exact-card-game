/** One player's round picture. No name on it; screen readers still get one. */
import type { Track } from 'livekit-client';
import { useEffect, useRef } from 'react';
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

/** Shows nothing for players who are not on video. */
export function SeatVideo({ player }: { player: Player }) {
  const video = useVideo();
  const person = video?.people[player.seat];
  if (!video || !person || player.hasLeft) return null;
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
