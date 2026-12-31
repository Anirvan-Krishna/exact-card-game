/** "This is how you'll look": nobody sees or hears anything until Join is pressed. */
import { useEffect, useRef, useState } from 'react';
import { Modal } from '../components/Modal';
import type { Devices } from './call';
import { TrackView } from './SeatVideo';

const stop = (d: Devices | null) => { d?.camera?.stop(); d?.mic?.stop(); };

export function VideoPreview({ onJoin, onClose }: { onJoin: (d: Devices) => void; onClose: () => void }) {
  const [devices, setDevices] = useState<Devices | null>(null);
  const [failed, setFailed] = useState(false);
  const [use, setUse] = useState({ camera: true, mic: true });
  const handedOver = useRef(false);

  useEffect(() => {
    let open = true;
    let mine: Devices | null = null;
    import('./call').then((m) => m.openDevices()).then((d) => {
      mine = d;
      if (open) setDevices(d); else stop(d);
    }).catch(() => { if (open) setFailed(true); });
    return () => { open = false; if (!handedOver.current) stop(mine); };
  }, []);

  const join = () => {
    if (!devices) return;
    handedOver.current = true;
    const camera = use.camera ? devices.camera : null;
    const mic = use.mic ? devices.mic : null;
    if (!camera) devices.camera?.stop();
    if (!mic) devices.mic?.stop();
    onJoin({ camera, mic });
  };
  const missing = devices && [!devices.camera && 'camera', !devices.mic && 'microphone'].filter(Boolean).join(' or ');
  return (
    <Modal title="Join video" onClose={onClose}>
      <div className="preview">
        <span className="cutout" data-mirror>
          {devices?.camera && use.camera ? <TrackView track={devices.camera} /> : <span className="camera-off">Camera off</span>}
        </span>
      </div>
      <p role="status">
        {failed ? 'Video couldn’t load. Check your connection, then close this and try again.'
          : !devices ? 'Your browser may ask to use your camera and microphone.'
          : missing ? `No ${missing} available. Allow it in your browser’s site settings, or join without it.`
          : 'Only the players in this room will see and hear you. Nothing is recorded by the game.'}
      </p>
      <div className="switches">
        <label><input type="checkbox" checked={use.camera && Boolean(devices?.camera)} disabled={!devices?.camera}
          onChange={(e) => setUse({ ...use, camera: e.target.checked })} />Camera on</label>
        <label><input type="checkbox" checked={use.mic && Boolean(devices?.mic)} disabled={!devices?.mic}
          onChange={(e) => setUse({ ...use, mic: e.target.checked })} />Microphone on</label>
      </div>
      <div className="actions">
        <button type="button" onClick={onClose}>Not now</button>
        <button type="button" className="primary" disabled={!devices} onClick={join}>Join</button>
      </div>
    </Modal>
  );
}
