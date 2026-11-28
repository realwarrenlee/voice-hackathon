# Security notes

Secrets are server runtime values, never shipped in client assets or committed. `.env` and `.dev.vars` are ignored. The public Site uses server-side credentials without visitor sign-in. Live WebSocket upgrades require a matching Origin.

The browser cannot forward arbitrary model commands. Only start, stop, heartbeat, and the three allowed speech actions are accepted by the bridge. The server computes evidence from input transcripts; output transcripts never mark topics heard. Per-connection time caps and heartbeat cleanup limit unattended sessions. A final session receipt is distinguished from an unconfirmed hangup.

No application telemetry, recordings, or transcript persistence is implemented. Provider-side API data policies still apply. This is a demo, with approximate lexical matching and prompt-based silence. It has no distributed account-wide spending cap or clinical validation.
