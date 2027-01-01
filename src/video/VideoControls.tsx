import { useState } from 'react';
import { useVideo } from './VideoContext';

/** Join, or mute / camera / end. On phones the three fold behind one button. */
export function VideoControls({ movable = false }: { movable?: boolean }) {
  const video = useVideo();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!video) return null;
  const reset = movable && Object.keys(video.tiles).length > 0;
  if (video.status !== 'on') return video.available || reset ? (
    <div className="video-controls">
      {video.available && <button type="button" disabled={video.status !== 'off'} onClick={video.openPreview}>
        {video.status === 'joining' ? 'Joining video…' : 'Join video'}</button>}
      {reset && <button type="button" onClick={video.resetTiles}>Reset layout</button>}
    </div>) : null;
  const me = video.people[video.mySeat];
  const run = async (work: Promise<void>) => { setBusy(true); await work; setBusy(false); };
  return (
    <div className="video-controls" data-open={open || undefined}>
      {video.soundBlocked && <button type="button" className="primary" onClick={video.allowSound}>Turn on sound</button>}
      <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Video'}</button>
      <button type="button" className="item" disabled={busy} onClick={() => run(video.setMic(Boolean(me?.muted)))}>{me?.muted ? 'Unmute' : 'Mute'}</button>
      <button type="button" className="item" disabled={busy} onClick={() => run(video.setCamera(!me?.camera))}>{me?.camera ? 'Camera off' : 'Camera on'}</button>
      <button type="button" className="item" onClick={video.hangUp}>End video</button>
      {reset &&
        <button type="button" className="item" onClick={video.resetTiles}>Reset layout</button>}
    </div>
  );
}
