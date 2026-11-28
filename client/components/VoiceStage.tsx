import { Component, Suspense } from 'react';
import type { ReactNode } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { Orb } from './ui/orb.tsx';
import { LiveWaveform } from './ui/live-waveform.tsx';

class OrbBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="orb-fallback" aria-label="Ally voice visual" />
    ) : (
      this.props.children
    );
  }
}
export function VoiceStage({
  active,
  talking,
  rehearsal,
  muted,
  stream,
  level,
  onMute,
}: {
  active: boolean;
  talking: boolean;
  rehearsal: boolean;
  muted: boolean;
  stream: MediaStream | null;
  level: number;
  onMute(): void;
}) {
  return (
    <section className="voice-stage" aria-label="Ally voice companion">
      <div className="section-heading">
        <h2>Voice</h2>
      </div>
      <div className="orb-wrap">
        <OrbBoundary>
          <Suspense fallback={<div className="orb-fallback" />}>
            <Orb
              className="orb"
              colors={['#c8dae8', '#527e9e']}
              agentState={talking ? 'talking' : active ? 'listening' : null}
              volumeMode="manual"
              manualInput={level}
              manualOutput={talking ? 0.35 : 0}
            />
          </Suspense>
        </OrbBoundary>
      </div>
      <h3 className="voice-status" role="status">
        {talking ? 'Speaking' : active ? 'Listening' : 'Ready to listen'}
      </h3>
      {active && !muted && stream && (
        <div className="waveform-wrap" style={{ visibility: level > 0.01 ? 'visible' : 'hidden' }}>
          <LiveWaveform
            active
            stream={stream}
            barColor="#527e9e"
            height={36}
            barWidth={3}
            barGap={4}
            fadeWidth={30}
          />
        </div>
      )}
      <button
        className={`button secondary mic-control ${muted ? 'muted' : ''}`}
        disabled={!active || rehearsal}
        onClick={onMute}
        aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
        aria-pressed={muted}
      >
        {muted ? <MicOff size={18} /> : <Mic size={18} />}
        <span>
          {rehearsal
            ? 'Microphone off'
            : muted
              ? 'Microphone paused'
              : active
                ? 'Microphone on'
                : 'Microphone off'}
        </span>
      </button>
    </section>
  );
}
