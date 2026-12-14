'use client';

import { useEffect, useRef, useState } from 'react';
import { LocalParticipant, Room, RoomEvent, Track } from 'livekit-client';
import type { Participant } from 'livekit-client';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff, X } from 'lucide-react';
import styles from './call-room.module.css';

export type CallSession = {
  serverUrl: string;
  token: string;
  callId: string;
  callerId: string;
  callType: 'audio' | 'video';
};

export type IncomingCall = {
  callId: string;
  callerId: string;
  callType: 'audio' | 'video';
  participantCount: number;
};

type CallProfile = { id: string; name?: string; username?: string | null };
type VideoEntry = { key: string; track: Track; title: string; local: boolean };
type AudioEntry = { key: string; track: Track };

function MediaVideo({ track, muted, title }: { track: Track; muted: boolean; title: string }) {
  const element = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = element.current;
    if (!video) return;
    track.attach(video);
    return () => { track.detach(video); };
  }, [track]);

  return <video ref={element} muted={muted} autoPlay playsInline aria-label={title} />;
}

function MediaAudio({ track }: { track: Track }) {
  const element = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = element.current;
    if (!audio) return;
    track.attach(audio);
    return () => { track.detach(audio); };
  }, [track]);

  return <audio ref={element} autoPlay />;
}

export function IncomingCallPrompt({
  call,
  callerName,
  onAccept,
  onDecline,
  busy,
}: {
  call: IncomingCall;
  callerName: string;
  onAccept: () => void;
  onDecline: () => void;
  busy: boolean;
}) {
  return <div className={styles.overlay}>
    <section className={styles.prompt} role="dialog" aria-modal="true" aria-label="Incoming call">
      <button type="button" className={styles.close} onClick={onDecline} aria-label="Dismiss incoming call"><X size={20}/></button>
      <span className={styles.callIcon}>{call.callType === 'video' ? <Video size={28}/> : <Phone size={28}/>}</span>
      <h2>{callerName}</h2>
      <p>Incoming {call.callType} call{call.participantCount > 1 ? ` · ${call.participantCount} in call` : ''}</p>
      <div className={styles.promptActions}>
        <button type="button" className={styles.decline} onClick={onDecline} disabled={busy} aria-label="Decline call"><PhoneOff size={20}/> Decline</button>
        <button type="button" className={styles.accept} onClick={onAccept} disabled={busy} aria-label="Join call"><Phone size={20}/> {busy ? 'Joining…' : 'Join'}</button>
      </div>
    </section>
  </div>;
}

export function CallRoom({
  call,
  profiles,
  onEnd,
}: {
  call: CallSession;
  profiles: CallProfile[];
  onEnd: () => void;
}) {
  const [roomState, setRoomState] = useState<Room | null>(null);
  const [, setRevision] = useState(0);
  const [connected, setConnected] = useState(false);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(call.callType === 'video');
  const [error, setError] = useState('');
  const profileName = (id: string) => {
    const profile = profiles.find(candidate => candidate.id === id);
    return profile?.username?.trim() || profile?.name?.trim() || 'Student';
  };

  useEffect(() => {
    let disposed = false;
    const room = new Room({ adaptiveStream: true, dynacast: true });
    const update = () => setRevision(previous => previous + 1);
    const handleDisconnect = () => { if (!disposed) onEnd(); };
    room.on(RoomEvent.TrackSubscribed, update);
    room.on(RoomEvent.TrackUnsubscribed, update);
    room.on(RoomEvent.TrackPublished, update);
    room.on(RoomEvent.TrackUnpublished, update);
    room.on(RoomEvent.ParticipantConnected, update);
    room.on(RoomEvent.ParticipantDisconnected, update);
    room.on(RoomEvent.TrackMuted, update);
    room.on(RoomEvent.TrackUnmuted, update);
    room.on(RoomEvent.Disconnected, handleDisconnect);

    void (async () => {
      try {
        await room.connect(call.serverUrl, call.token);
        if (disposed) return;
        await room.localParticipant.setMicrophoneEnabled(true);
        if (call.callType === 'video') {
          try {
            await room.localParticipant.setCameraEnabled(true);
          } catch (cameraError) {
            if (!disposed) setCameraEnabled(false);
            if (!disposed) setError(cameraError instanceof Error ? cameraError.message : 'Camera access is unavailable.');
          }
        }
        if (!disposed) {
          setRoomState(room);
          setConnected(true);
          setRevision(previous => previous + 1);
        }
      } catch (connectionError) {
        if (!disposed) setError(connectionError instanceof Error ? connectionError.message : 'Unable to connect to the call.');
      }
    })();

    return () => {
      disposed = true;
      room.removeAllListeners();
      void room.disconnect();
    };
  }, [call.callId, call.callType, call.serverUrl, call.token, onEnd]);

  const participants: Participant[] = roomState
    ? [roomState.localParticipant, ...roomState.remoteParticipants.values()]
    : [];
  const videoEntries: VideoEntry[] = participants.flatMap(participant => {
    const publication = Array.from(participant.trackPublications.values())
      .find(candidate => candidate.source === Track.Source.Camera && candidate.track);
    if (!publication?.track) return [];
    const local = participant instanceof LocalParticipant;
    return [{
      key: `${participant.identity}:${publication.trackSid}`,
      track: publication.track,
      title: local ? 'You' : profileName(participant.identity),
      local,
    }];
  });
  const audioEntries: AudioEntry[] = roomState
    ? Array.from(roomState.remoteParticipants.values()).flatMap(participant =>
      Array.from(participant.trackPublications.values()).flatMap(publication => {
        if (publication.kind !== Track.Kind.Audio || !publication.track) return [];
        return [{ key: `${participant.identity}:${publication.trackSid}`, track: publication.track }];
      }),
    )
    : [];

  async function toggleMicrophone() {
    const room = roomState;
    if (!room) return;
    try {
      const next = !microphoneEnabled;
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicrophoneEnabled(next);
      setError('');
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'Unable to change microphone settings.');
    }
  }

  async function toggleCamera() {
    const room = roomState;
    if (!room) return;
    try {
      const next = !cameraEnabled;
      await room.localParticipant.setCameraEnabled(next);
      setCameraEnabled(next);
      setError('');
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'Unable to change camera settings.');
    }
  }

  return <div className={styles.overlay}>
    <section className={styles.callWindow} role="dialog" aria-modal="true" aria-label={`${call.callType} call`}>
      <header className={styles.header}>
        <div><strong>{call.callType === 'video' ? 'Video call' : 'Audio call'}</strong><small>{connected ? `${participants.length} participant${participants.length === 1 ? '' : 's'}` : 'Connecting…'}</small></div>
        <button type="button" className={styles.close} onClick={onEnd} aria-label="End call"><X size={20}/></button>
      </header>
      {call.callType === 'video' ? <div className={styles.videoGrid}>
        {videoEntries.length ? videoEntries.map(entry => <div className={styles.videoTile} key={entry.key}><MediaVideo track={entry.track} muted={entry.local} title={entry.title}/><span>{entry.title}</span></div>) : <div className={styles.waiting}>Waiting for video…</div>}
      </div> : <div className={styles.audioStage}><span className={styles.callIcon}><Mic size={34}/></span><strong>{participants.map(participant => participant instanceof LocalParticipant ? 'You' : profileName(participant.identity)).join(', ') || 'Connecting…'}</strong><small>{connected ? 'Call connected' : 'Connecting to call'}</small></div>}
      <div className={styles.remoteAudio} aria-hidden="true">{audioEntries.map(entry => <MediaAudio key={entry.key} track={entry.track}/>)}</div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <footer className={styles.controls}>
        <button type="button" onClick={() => void toggleMicrophone()} aria-label={microphoneEnabled ? 'Mute microphone' : 'Unmute microphone'} disabled={!connected}>{microphoneEnabled ? <Mic size={20}/> : <MicOff size={20}/>}<span>{microphoneEnabled ? 'Mute' : 'Unmute'}</span></button>
        {call.callType === 'video' && <button type="button" onClick={() => void toggleCamera()} aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} disabled={!connected}>{cameraEnabled ? <Video size={20}/> : <VideoOff size={20}/>}<span>{cameraEnabled ? 'Camera off' : 'Camera on'}</span></button>}
        <button type="button" className={styles.hangup} onClick={onEnd} aria-label="Hang up"><PhoneOff size={20}/><span>End</span></button>
      </footer>
    </section>
  </div>;
}
