import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Download, Headphones, MessageCircle, Play, RotateCcw, Square, X } from 'lucide-react';
import { addFragment, emptyVisit, missingTopics, speechText, topics } from '../shared/discharge.ts';
import type { Fragment, SpeechKind, Visit } from '../shared/discharge.ts';
import { BrowserSession } from './session.ts';
import type { LiveEvent, Phase } from './session.ts';
import { VoiceStage } from './components/VoiceStage.tsx';
import { CoverageCard } from './components/CoverageCard.tsx';
import { doctorLines } from './rehearsal.ts';
import { transcriptText } from './lib/transcript.ts';

type Config = { configured: boolean; model: string; maxSessionSeconds: number };
type Speech = { kind: SpeechKind; text: string };
const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0')}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, '0')}`;

export function App() {
  const [config, setConfig] = useState<Config>();
  const [phase, setPhase] = useState<Phase>('idle');
  const [visit, setVisit] = useState<Visit>(emptyVisit);
  const [rehearsal, setRehearsal] = useState(false);
  const [scriptStep, setScriptStep] = useState(0);
  const [muted, setMuted] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [speech, setSpeech] = useState<Speech>();
  const [pending, setPending] = useState(false);
  const [talking, setTalking] = useState(false);
  const [receipt, setReceipt] = useState<string>();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [inputDevice, setInputDevice] = useState('');
  const visitRef = useRef(visit);
  const audio = useRef<HTMLAudioElement>(null);
  const controller = useRef<BrowserSession | null>(null);
  const talkTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reviewed = useRef(false);
  const active = phase === 'live';
  const busy = ['connecting', 'live', 'closing'].includes(phase);
  const heard = Object.keys(visit.coverage).length;
  const refreshConfig = async () => {
    try {
      const response = await fetch('/api/config', { cache: 'no-store' });
      if (!response.ok) {
        const value = await response.json();
        throw new Error(value.message || 'Could not read server settings.');
      }
      const value: Config = await response.json();
      setConfig(value);
      return value;
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not read server settings.');
      return undefined;
    }
  };
  const acceptFragment = (fragment: Fragment) => {
    const next = addFragment(visitRef.current, fragment);
    visitRef.current = next;
    setVisit(next);
  };
  const showSpeech = (kind: SpeechKind, text: string) => {
    setPending(false);
    clearTimeout(pendingTimer.current);
    setSpeech({ kind, text });
    if (kind === 'gaps' || kind === 'recap') reviewed.current = true;
  };
  useEffect(() => {
    void refreshConfig();
    const instance = new BrowserSession(audio.current!, {
      phase: (next) => {
        setPhase(next);
        if (next === 'live')
          void navigator.mediaDevices
            ?.enumerateDevices()
            .then(setDevices)
            .catch(() => undefined);
      },
      event: (event: LiveEvent) => {
        if (event.type === 'transcript') {
          acceptFragment(event);
          if (event.role === 'assistant') {
            setTalking(true);
            clearTimeout(talkTimer.current);
            talkTimer.current = setTimeout(() => setTalking(false), 1800);
          }
        }
        if (event.type === 'speech') showSpeech(event.kind, event.text);
        if (event.type === 'closed') {
          setPending(false);
          setTalking(false);
          setReceipt(
            event.finalized
              ? `Session closed · ${formatTime(event.seconds || 0)} final usage`
              : 'Final usage not confirmed. Check API usage before another live visit.',
          );
        }
      },
      error: (message) => {
        setError(message);
        setPending(false);
        clearTimeout(pendingTimer.current);
      },
      level: setLevel,
      playbackBlocked: setBlocked,
      stream: setStream,
    });
    controller.current = instance;
    return () => {
      instance.dispose();
      clearTimeout(talkTimer.current);
      clearTimeout(pendingTimer.current);
    };
  }, []);
  const requestSpeech = (kind: SpeechKind) => {
    if (pending || !active) return;
    if (rehearsal) {
      const text = speechText(kind, visitRef.current.coverage);
      showSpeech(kind, text);
      acceptFragment({
        type: 'transcript',
        id: crypto.randomUUID(),
        role: 'assistant',
        text,
        startMs: Date.now(),
        endMs: Date.now() + 1000,
      });
      return;
    }
    try {
      controller.current?.speak(kind);
      setPending(true);
      pendingTimer.current = setTimeout(() => {
        setPending(false);
        setError('The speech request was not confirmed. You can end the session and try again.');
      }, 8000);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not ask Ally to speak.');
    }
  };
  useEffect(() => {
    if (!active || rehearsal || pending || talking) return;
    if ((!reviewed.current && visit.cue) || (speech?.kind === 'ask' && heard === 4)) {
      // Let the current utterance finish before freezing its evidence for a recap.
      const timer = setTimeout(() => requestSpeech(heard === 4 ? 'recap' : 'gaps'), 1800);
      return () => clearTimeout(timer);
    }
  }, [visit, active, rehearsal, pending, talking, speech, heard]);
  const reset = () => {
    const next = emptyVisit();
    visitRef.current = next;
    setVisit(next);
    setSpeech(undefined);
    setPending(false);
    setTalking(false);
    setError('');
    setReceipt(undefined);
    setMuted(false);
    reviewed.current = false;
    setScriptStep(0);
    clearTimeout(talkTimer.current);
    clearTimeout(pendingTimer.current);
  };
  const start = async () => {
    const fresh = await refreshConfig();
    if (!fresh?.configured) {
      setError(
        'Add OPENAI_API_KEY to the server environment, then refresh settings. Rehearsal works without a key.',
      );
      return;
    }
    reset();
    setRehearsal(false);
    void controller.current?.start(inputDevice);
  };
  const startRehearsal = () => {
    reset();
    setRehearsal(true);
    setPhase('live');
  };
  const nextScript = () => {
    if (scriptStep > 4) return;
    const lines = [doctorLines[0], doctorLines[1], doctorLines[2], 'Yes, please.', doctorLines[3]];
    const text = lines[scriptStep];
    acceptFragment({
      type: 'transcript',
      id: crypto.randomUUID(),
      role: 'user',
      text,
      startMs: Date.now() + scriptStep * 3000,
      endMs: Date.now() + scriptStep * 3000 + 500,
    });
    if (scriptStep === 2) requestSpeech('gaps');
    if (scriptStep === 3) requestSpeech('ask');
    if (scriptStep === 4) requestSpeech('recap');
    setScriptStep((value) => value + 1);
  };
  const end = () => {
    clearTimeout(pendingTimer.current);
    setPending(false);
    if (rehearsal) {
      setPhase('closed');
      setReceipt('');
    } else controller.current?.stop();
  };
  const downloadTranscript = () => {
    if (!visit.transcript.length) return;
    const file = new Blob([transcriptText(visit.transcript, rehearsal)], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ally-transcript.txt';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="app-shell">
      <audio ref={audio} autoPlay />
      <header className="site-header">
        <a href="/" className="brand" aria-label="Ally home">
          <span>ally</span>
        </a>
      </header>
      <main>
        <div className="page-heading">
          <div>
            <h1>Your discharge</h1>
          </div>
        </div>
        {error && (
          <div className="notice error-notice" role="alert">
            <span>{error}</span>
            <button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}>
              <X size={16} />
            </button>
          </div>
        )}
        {blocked && (
          <div className="notice" role="alert">
            Your browser paused voice playback.
            <button className="text-button" onClick={() => void controller.current?.resumePlayback()}>
              Enable audio
            </button>
          </div>
        )}
        {rehearsal && busy && (
          <div className="rehearsal-banner">
            <span>
              <Play size={14} />
              Demo preview
            </span>
            <button className="text-button" onClick={nextScript} disabled={scriptStep > 4}>
              {scriptStep > 4
                ? 'Script complete'
                : `Next: ${['diagnosis', 'treatment', 'closing cue', 'patient agrees', 'doctor answers'][scriptStep]}`}
              <ChevronRight size={15} />
            </button>
          </div>
        )}
        <div className="workspace-grid">
          <div className="left-column">
            <VoiceStage
              active={active}
              talking={talking}
              rehearsal={rehearsal}
              muted={muted}
              stream={stream}
              level={level}
              onMute={() => {
                controller.current?.setMuted(!muted);
                setMuted(!muted);
              }}
            />
          </div>
          <div className="right-column">
            <section className="coverage-section">
              <div className="section-heading">
                <div>
                  <h2>Before you leave</h2>
                </div>
              </div>
              <div className="coverage-grid">
                {topics.map((topic) => (
                  <CoverageCard key={topic.id} topic={topic} evidence={visit.coverage[topic.id]} />
                ))}
              </div>
            </section>
            {speech && (
              <section className="review-panel has-speech">
                <div className="review-content">
                  {speech && (
                    <h2>
                      {speech?.kind === 'recap'
                        ? 'Visit recap'
                        : speech?.kind === 'gaps'
                          ? `${missingTopics(visit.coverage).length} topics still to ask about`
                          : speech?.kind === 'ask'
                            ? 'Ask your doctor'
                            : 'Review before leaving'}
                    </h2>
                  )}
                  <p className="speech-copy">{speech.text}</p>
                </div>
              </section>
            )}
            <div className="visit-actions">
              {busy ? (
                <>
                  <button
                    className="button primary"
                    disabled={!active || pending || talking || speech?.kind === 'recap'}
                    onClick={() =>
                      requestSpeech(
                        speech?.kind === 'gaps'
                          ? 'ask'
                          : speech?.kind === 'ask' || speech?.kind === 'recap'
                            ? 'recap'
                            : heard === 4
                              ? 'recap'
                              : 'gaps',
                      )
                    }
                  >
                    {pending
                      ? 'Asking Ally…'
                      : speech?.kind === 'gaps'
                        ? 'Ask the doctor'
                        : speech?.kind === 'ask'
                          ? 'Read back what was heard'
                          : heard === 4
                            ? 'Read back my visit'
                            : 'Review before leaving'}
                    <MessageCircle size={16} />
                  </button>
                  <button className="button end-button" disabled={phase === 'closing'} onClick={end}>
                    <Square size={13} />
                    {phase === 'closing' ? 'Ending session…' : 'End session'}
                  </button>
                </>
              ) : (
                <>
                  <button className="button primary" onClick={start} disabled={!config || !config.configured}>
                    <Headphones size={17} />
                    {phase === 'closed' || phase === 'error' ? 'Start a new visit' : 'Start visit'}
                  </button>
                  <button className="button secondary" onClick={startRehearsal}>
                    {phase === 'closed' && rehearsal ? <RotateCcw size={16} /> : <Play size={15} />}Preview
                    demo
                  </button>
                </>
              )}
              <button
                className="button secondary"
                disabled={!visit.transcript.length}
                onClick={downloadTranscript}
              >
                <Download size={16} />
                Download transcript
              </button>
            </div>
            {receipt && (
              <p className="receipt" role="status">
                {receipt}
              </p>
            )}
            {!busy && config && !config.configured && (
              <p className="setup-hint">
                Add a server API key to enable live listening.{' '}
                <button className="text-button" onClick={() => void refreshConfig()}>
                  Refresh settings
                </button>
              </p>
            )}
            {!busy && devices.filter((device) => device.kind === 'audioinput').length > 1 && (
              <label className="device-picker">
                Microphone
                <select value={inputDevice} onChange={(event) => setInputDevice(event.target.value)}>
                  <option value="">System default</option>
                  {devices
                    .filter((device) => device.kind === 'audioinput')
                    .map((device) => (
                      <option key={device.deviceId} value={device.deviceId}>
                        {device.label}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
