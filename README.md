# Ally — Discharge Catcher

Ally is a voice companion on the patient’s side during the last few minutes of an emergency-room visit. It listens quietly to discharge instructions, notices when the doctor is wrapping up with something missing, and—with the patient’s permission—asks the doctor out loud, in the room, before the patient leaves. Once the gaps are covered, it reads a recap using the captured quotes.

> Other tools tell you what you missed after you’ve left. Ally asks before you leave.

This is a hackathon prototype built with React, a Cloudflare Worker, and OpenAI GPT-Live over WebRTC. It includes a keyless scripted preview and a live voice mode.

## Demo screenshots

Ally listens during discharge and tracks four topics before the patient leaves.

![Ally listening with diagnosis, treatment, follow-up, and return precautions awaiting coverage](docs/images/ally-listening.png)

Once the missing instructions are answered, Ally marks the topics heard and reads back a visit recap.

![Ally showing all four topics heard, captured quotes, and the visit recap](docs/images/ally-recap.png)

The downloadable transcript includes the patient's approval, Ally's question, and the doctor's answer.

![Example transcript showing approval, a question about follow-up and warning signs, and the answer](docs/images/ally-transcript.png)

## Why Ally stands out

Ally’s focus is the moment when a missing instruction can still be clarified by the doctor. A silent screen flag needs someone to notice it and speak up; a summary, recall quiz, or check-in after the visit leaves the patient to seek answers later. Ally turns the missing topic into a spoken question while the doctor is still there to answer.

It works on the patient’s behalf: listens first, detects a closing cue, asks permission, then voices the question. GPT-Live supports that listen-then-speak interaction; the app’s coverage matcher and fixed speech templates decide which gaps to ask about. The recap records what was heard after the question has been answered.

## What it does

| Topic             | Evidence Ally looks for                  |
| ----------------- | ---------------------------------------- |
| What’s wrong      | Diagnosis or findings                    |
| What to do        | Medicine or treatment instructions       |
| Who to see next   | Follow-up action and timing              |
| When to come back | Warning signs and instructions to return |

Ally stays quiet while listening. A closing cue such as “you’re good to go” starts a review of missing topics. The patient can approve a question by saying “Yes, please” or selecting **Ask the doctor**. When the doctor’s answer covers the gaps, Ally reads the quoted recap.

**Download transcript** saves the conversation and Ally’s lines as a plain text file. It remains available after the visit ends; starting a new visit clears the previous transcript. **End session** closes immediately without waiting for a recap.

## Run locally

Use Node 24.15+ and npm. From the project root:

```powershell
npm ci
Copy-Item .env.example .env # First setup only; keep your existing .env on later runs.
npm run dev
```

Open <http://127.0.0.1:3000>. The dev command builds the app and starts a local Wrangler Worker. After source changes, rerun it to rebuild.

For live voice, add your API key to `.env`. The project must have access to the selected GPT-Live model. `npm run doctor` checks model metadata only; it does not start a voice session or prove live transport access. No ElevenLabs API key is required: the orb and waveform use locally included UI components.

### Try the demo

**Preview demo** needs neither a key nor microphone access. It is text-only and uses the same coverage matcher and speech templates as live mode. Advance through five steps:

1. Diagnosis: a sprained ankle; the X-ray shows nothing broken.
2. Treatment: ibuprofen, rest, ice, and elevation.
3. Closing cue: Ally identifies missing follow-up and return precautions.
4. Patient agrees: Ally asks the doctor about those two gaps.
5. Doctor answers: the remaining topics become heard and Ally shows the quoted recap.

For a live rehearsal, use headphones, allow microphone access, and select **Start visit**. Speak the discharge instructions and closing cue, approve the question, then supply the missing instructions. Use fictional patient information.

## Configuration and hosting

All configuration values belong on the server:

| Variable              | Purpose                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| `OPENAI_API_KEY`      | Required for live voice; leave blank for the preview.                  |
| `OPENAI_LIVE_MODEL`   | Model enabled for your project; defaults to `gpt-live-1`.              |
| `MAX_SESSION_SECONDS` | Session duration in seconds; defaults to `600`, constrained to 30–600. |

For local development, Wrangler reads `.env`. For ChatGPT Sites, set the values separately in the server runtime environment, with the API key stored as a secret. Local `.env` values are not uploaded. Never put keys in client code or `VITE_` variables.

`npm run build` bundles the browser assets into `dist/server/index.js` and copies `.openai/hosting.json` to `dist/.openai/hosting.json`. Keep `.openai/hosting.json`: it links deployment to the existing Site. The configured Site is public and live voice requires no visitor sign-in. Open the published HTTPS URL in a full browser tab if an embedded view restricts microphone access.

## How it works

The browser sends live audio directly to OpenAI over WebRTC. A Worker creates the session and attaches a server-side WebSocket to receive transcripts and send fixed speech requests. The browser controls the visit through a same-origin WebSocket; API credentials stay on the server.

Coverage comes from lexical matching against input transcript sentences. Questions, basic negation, duplicate events, and assistant speech are filtered. Recaps preserve complete evidence sentences, including doses and warning conditions; unusually long recaps are rejected rather than cut mid-instruction.

| Location               | Contents                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `client/`              | React interface, browser session, scripted preview, transcript export, and voice visuals |
| `worker/`              | HTTP endpoints, session creation, sideband bridge, and cleanup                           |
| `shared/`              | Coverage matching, closing cues, and speech templates                                    |
| `tests/`               | Matcher, mocked transport, Worker API, and transcript tests                              |
| `scripts/`             | Worker bundling and model-access check                                                   |
| `public/`, `licenses/` | Local assets and third-party notices                                                     |

## Checks and current state

```powershell
npm run check # Formatting, build, TypeScript, and automated tests.
npm audit
```

Individual checks are available through `npm test`, `npm run typecheck`, and `npm run format:check`. Run `npm run format` to apply formatting.

Recorded verification on **28 November 2026**:

- Automated checks, desktop/mobile preview, and transcript download passed.
- Local live testing with synthetic microphone audio completed silent listening, the missing-topic question, patient approval, the doctor’s answer, and the quoted recap. Session closure returned a usage receipt and stopped the microphone track.
- A public hosted test confirmed anonymous access, live connection, silent listening, the missing-topic question, and session closure.

These runs used synthetic audio. Real microphone quality, human listening assessment, venue Wi-Fi, interruption behavior, tab-close/network-loss cleanup, and the ten-minute cap still need testing.

## Limits and privacy

Demo only; not medical advice or a clinically validated discharge tool. A topic marked heard means matching words were captured. It does not prove that the instructions are correct, that the clinician said them, or that the patient understood them. Matching is primarily suited to the English demo vocabulary.

The app has no recording or transcript persistence; visit state is held in memory, and downloads are initiated by the user. OpenAI processes live audio under the API project’s data settings. See [SECURITY.md](SECURITY.md) for implementation safeguards.

Each connection permits one session, with a time limit and heartbeat cleanup. The public Site uses the owner’s API credits and has no distributed account-wide spending or concurrency cap. Keep the audience limited when using a funded key.

Based on the MIT-licensed OpenAI Live Console. Copied ElevenLabs UI notices are in `licenses/elevenlabs-ui.txt`; see `LICENSE` and `THIRD_PARTY_NOTICES.md` for attribution.
