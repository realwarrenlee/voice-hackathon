import type { Fragment, SpeechKind } from '../shared/discharge.ts';
export type Phase = 'idle' | 'connecting' | 'live' | 'closing' | 'closed' | 'incomplete' | 'error';
export type LiveEvent =
  | Fragment
  | { type: 'speech'; kind: SpeechKind; text: string }
  | { type: 'usage'; seconds: number }
  | { type: 'closed'; finalized: boolean; seconds: number | null; reason: string };
interface Callbacks {
  phase(value: Phase): void;
  event(value: LiveEvent): void;
  error(value: string): void;
  stream(value: MediaStream | null): void;
  level(value: number): void;
  playbackBlocked(value: boolean): void;
}
export class BrowserSession {
  private peer?: RTCPeerConnection;
  private socket?: WebSocket;
  private channel?: RTCDataChannel;
  private stream?: MediaStream;
  private context?: AudioContext;
  private frame = 0;
  private heartbeat?: ReturnType<typeof setInterval>;
  private startupTimer?: ReturnType<typeof setTimeout>;
  private closeTimer?: ReturnType<typeof setTimeout>;
  private phase: Phase = 'idle';
  private generation = 0;
  private bridgeReady = false;
  private liveReady = false;
  private muted = false;
  private onUnload = () => this.dispose();
  constructor(
    private audio: HTMLAudioElement,
    private callbacks: Callbacks,
  ) {
    window.addEventListener('pagehide', this.onUnload);
  }
  private setPhase(value: Phase) {
    this.phase = value;
    this.callbacks.phase(value);
  }
  private activate() {
    if (this.phase === 'connecting' && this.bridgeReady && this.liveReady) {
      clearTimeout(this.startupTimer);
      this.stream?.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });
      this.setPhase('live');
    }
  }
  async start(inputDevice = '') {
    if (['connecting', 'live', 'closing'].includes(this.phase)) return;
    const generation = ++this.generation;
    const current = () => generation === this.generation;
    this.bridgeReady = false;
    this.liveReady = false;
    this.muted = false;
    this.setPhase('connecting');
    this.callbacks.playbackBlocked(false);
    this.startupTimer = setTimeout(() => {
      this.callbacks.error('Connection timed out. Check model access and your network.');
      this.stop();
    }, 45000);
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error('Microphone access needs HTTPS or a local browser.');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(inputDevice ? { deviceId: { exact: inputDevice } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!current() || this.phase !== 'connecting') {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      this.callbacks.stream(stream);
      try {
        this.monitor(stream);
      } catch {
        /* The meter is optional. */
      }
      const peer = new RTCPeerConnection();
      this.peer = peer;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = false;
        peer.addTrack(track, stream);
      });
      peer.ontrack = (event) => {
        if (!current()) return;
        this.audio.srcObject = event.streams[0] || new MediaStream([event.track]);
        void this.resumePlayback();
      };
      peer.onconnectionstatechange = () => {
        if (current() && peer.connectionState === 'failed') {
          this.callbacks.error('Voice connection lost. The session is ending.');
          this.stop();
        }
      };
      const channel = peer.createDataChannel('oai-events');
      this.channel = channel;
      channel.onmessage = (event) => {
        if (!current()) return;
        try {
          const value = JSON.parse(event.data);
          if (value.type === 'session.started') {
            this.liveReady = true;
            this.activate();
          }
          if (value.type === 'session.closed') {
            const seconds = value.usage?.seconds;
            this.callbacks.event({
              type: 'closed',
              finalized: typeof seconds === 'number',
              seconds: typeof seconds === 'number' ? seconds : null,
              reason: 'Visit ended',
            });
            this.setPhase(typeof seconds === 'number' ? 'closed' : 'incomplete');
            this.cleanup();
          }
          if (value.type === 'error') {
            this.callbacks.error('The live voice connection reported an error.');
            this.stop();
          }
        } catch {
          this.callbacks.error('Invalid voice control event.');
          this.stop();
        }
      };
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIce(peer);
      if (!current() || this.phase !== 'connecting') return;
      const url = new URL('/api/live', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(url);
      this.socket = socket;
      socket.onopen = () => {
        if (!current()) {
          socket.close();
          return;
        }
        socket.send(JSON.stringify({ type: 'start', sdp: peer.localDescription!.sdp }));
        this.heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'heartbeat' }));
        }, 5000);
      };
      socket.onmessage = (event) => {
        if (!current()) return;
        try {
          const value = JSON.parse(event.data);
          if (value.type === 'created')
            void peer.setRemoteDescription({ type: 'answer', sdp: value.sdp }).catch(() => {
              this.callbacks.error('Could not establish voice audio.');
              this.stop();
            });
          else if (value.type === 'ready') {
            this.bridgeReady = true;
            this.activate();
          } else if (value.type === 'closing') this.stop();
          else if (value.type === 'closed') {
            this.callbacks.event(value);
            this.setPhase(value.finalized ? 'closed' : 'incomplete');
            this.cleanup();
          } else if (value.type === 'error') {
            this.callbacks.error(value.message);
            if (this.phase === 'connecting') this.stop();
          } else this.callbacks.event(value as LiveEvent);
        } catch {
          this.callbacks.error('Invalid server response.');
          this.stop();
        }
      };
      socket.onerror = () => {
        if (current()) {
          this.callbacks.error('Could not connect to live voice. Check the server key and sign-in.');
          this.stop();
        }
      };
      socket.onclose = () => {
        if (current() && !['closed', 'incomplete'].includes(this.phase)) {
          this.callbacks.error('Connection ended before final usage was confirmed.');
          this.setPhase('incomplete');
          this.cleanup();
        }
      };
    } catch (error) {
      if (!current()) return;
      this.callbacks.error(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow it in your browser, then try again.'
          : error instanceof Error
            ? error.message
            : 'Could not start voice.',
      );
      this.setPhase('error');
      this.cleanup();
    }
  }
  speak(kind: SpeechKind) {
    if (this.phase !== 'live' || this.socket?.readyState !== WebSocket.OPEN)
      throw new Error('Start a live visit first.');
    this.socket.send(JSON.stringify({ type: 'speak', kind }));
  }
  setMuted(value: boolean) {
    this.muted = value;
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = this.phase === 'live' && !value;
    });
  }
  async resumePlayback() {
    try {
      await this.audio.play();
      this.callbacks.playbackBlocked(false);
    } catch {
      this.callbacks.playbackBlocked(true);
    }
  }
  stop() {
    if (!['live', 'connecting'].includes(this.phase)) return;
    this.setPhase('closing');
    this.setMuted(true);
    clearTimeout(this.startupTimer);
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'stop' }));
      try {
        if (this.channel?.readyState === 'open') this.channel.send(JSON.stringify({ type: 'session.close' }));
      } catch {
        /* Server owns hangup. */
      }
      this.closeTimer = setTimeout(() => {
        this.callbacks.error('Final usage was not confirmed. Check API usage before restarting.');
        this.setPhase('incomplete');
        this.cleanup();
      }, 22000);
    } else {
      this.setPhase('closed');
      this.cleanup();
    }
  }
  private monitor(stream: MediaStream) {
    this.context = new AudioContext();
    const analyser = this.context.createAnalyser();
    analyser.fftSize = 256;
    this.context.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let last = 0;
    const tick = (time: number) => {
      if (time - last > 70) {
        analyser.getByteTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((sum, n) => sum + ((n - 128) / 128) ** 2, 0) / data.length);
        this.callbacks.level(this.muted ? 0 : Math.min(1, rms * 7));
        last = time;
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }
  private cleanup() {
    this.generation++;
    clearInterval(this.heartbeat);
    clearTimeout(this.startupTimer);
    clearTimeout(this.closeTimer);
    cancelAnimationFrame(this.frame);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
    this.callbacks.stream(null);
    this.channel?.close();
    this.channel = undefined;
    this.peer?.close();
    this.peer = undefined;
    this.socket?.close();
    this.socket = undefined;
    this.audio.pause();
    this.audio.srcObject = null;
    void this.context?.close().catch(() => undefined);
    this.context = undefined;
    this.callbacks.level(0);
  }
  dispose() {
    this.stop();
    this.cleanup();
    window.removeEventListener('pagehide', this.onUnload);
  }
}
export function waitForIce(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', changed);
      error ? reject(error) : resolve();
    };
    const changed = () => {
      if (peer.iceGatheringState === 'complete') finish();
    };
    const timer = setTimeout(
      () => finish(new Error('Your network did not establish a voice connection. Try a hotspot.')),
      10000,
    );
    peer.addEventListener('icegatheringstatechange', changed);
  });
}
