/**
 * The LiveKit side of a video call. Loaded only after "Join video" is pressed,
 * so players who never use video never download it.
 */
import {
  AudioPresets, DefaultReconnectPolicy, DisconnectReason, Room, RoomEvent, Track, createLocalAudioTrack, createLocalTracks,
  createLocalVideoTrack, type LocalTrack, type Participant,
} from 'livekit-client';

/**
 * Sharp enough for an enlarged picture, yet within LiveKit's free 50 GB: at most about
 * 0.9 Mbps arrives per player, or 34 GB if all 5,000 free minutes are used.
 */
const CAMERA = { resolution: { width: 480, height: 360, frameRate: 20 }, facingMode: 'user' as const };

export interface Person { camera: Track | null; muted: boolean; speaking: boolean }
export interface CallView { people: Record<number, Person>; soundBlocked: boolean }
export interface Devices { camera: LocalTrack | null; mic: LocalTrack | null }
const CONNECT_MS = 20_000;
export type CallEnd = 'moved' | 'removed' | 'lost';

/** Asks for camera and microphone together, or for each alone if that fails. */
export async function openDevices(): Promise<Devices> {
  const both = await createLocalTracks({ audio: true, video: CAMERA }).catch(() => null);
  const pick = (kind: Track.Kind) => both?.find((t) => t.kind === kind) ?? null;
  return {
    camera: pick(Track.Kind.Video) ?? await createLocalVideoTrack(CAMERA).catch(() => null),
    mic: pick(Track.Kind.Audio) ?? await createLocalAudioTrack().catch(() => null),
  };
}

const seatOf = (p: Participant) => Number(/^seat-([0-3])$/.exec(p.identity)?.[1] ?? NaN);

export async function startCall(url: string, pass: string, devices: Devices,
  onChange: (view: CallView) => void, onEnd: (why: CallEnd) => void) {
  const room = new Room({
    adaptiveStream: true, dynacast: true, videoCaptureDefaults: CAMERA,
    reconnectPolicy: new DefaultReconnectPolicy([0, 500, 1500, 3000, 5000, 7000]), // then tell the player
    publishDefaults: {
      simulcast: false, videoEncoding: { maxBitrate: 250_000, maxFramerate: 20 },
      audioPreset: AudioPresets.speech, dtx: true, red: false,
    },
  });
  const speakers = new Set<HTMLMediaElement>();
  let hungUp = false;
  let joined = false; // a failed first connection is reported by the caller instead

  const report = () => {
    if (hungUp) return;
    const people: CallView['people'] = {};
    for (const p of [room.localParticipant, ...room.remoteParticipants.values()]) {
      const camera = p.getTrackPublication(Track.Source.Camera);
      if (!Number.isNaN(seatOf(p))) people[seatOf(p)] = {
        camera: camera && !camera.isMuted ? camera.track ?? null : null,
        muted: !p.isMicrophoneEnabled, speaking: p.isSpeaking,
      };
    }
    onChange({ people, soundBlocked: !room.canPlaybackAudio });
  };
  const silence = () => { for (const el of speakers) el.remove(); speakers.clear(); };

  room.on(RoomEvent.TrackSubscribed, (track) => {
    if (track.kind === Track.Kind.Audio) {
      const el = track.attach();
      speakers.add(el);
      document.body.append(el);
    }
  }).on(RoomEvent.TrackUnsubscribed, (track) => {
    if (track.kind === Track.Kind.Audio) for (const el of track.detach()) { el.remove(); speakers.delete(el); }
  }).on(RoomEvent.Disconnected, (reason) => {
    silence();
    if (hungUp || !joined) return;
    hungUp = true;
    onEnd(reason === DisconnectReason.DUPLICATE_IDENTITY ? 'moved'
      : reason === DisconnectReason.PARTICIPANT_REMOVED ? 'removed' : 'lost');
  });
  for (const e of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed,
    RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished,
    RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged, RoomEvent.AudioPlaybackStatusChanged] as const)
    room.on(e, report);

  const hangUp = async () => { hungUp = true; silence(); await room.disconnect(); };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error('timeout')), CONNECT_MS); });
  try {
    await Promise.race([room.connect(url, pass, { maxRetries: 0, websocketTimeout: 10_000 }), tooSlow]);
    if (devices.camera) await room.localParticipant.publishTrack(devices.camera, { source: Track.Source.Camera });
    if (devices.mic) await room.localParticipant.publishTrack(devices.mic, { source: Track.Source.Microphone });
  } catch (e) {
    void hangUp().catch(() => {}); // may itself be slow when the connection is bad
    throw e;
  } finally { clearTimeout(timer); }
  joined = true;
  report();
  return {
    hangUp,
    setCamera: async (on: boolean) => { await room.localParticipant.setCameraEnabled(on); report(); },
    setMic: async (on: boolean) => { await room.localParticipant.setMicrophoneEnabled(on); report(); },
    allowSound: () => room.startAudio(),
  };
}
export type Call = Awaited<ReturnType<typeof startCall>>;
