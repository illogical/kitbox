# KitBox

KitBox brings **presence and live voice to Hermes** across phones, tablets, computers and dedicated displays. **Kit** is a Hermes agent; KitBox provides ways to see its activity at a glance and talk with it wherever you work.

The goal is a consistent companion experience across platforms: notice when Kit is working, see when a reply is ready, and start a conversation without losing access to Hermes tools and workflows. A physical display is one surface for that experience; the web app works independently.

## Presence and conversation

**Presence** is a lightweight view of observed Hermes activity. It carries sanitized status rather than conversation content, keeping activity, connection health, tracking coverage and turn outcomes distinct. Missing or stale data means unknown. “No observed activity” does not prove that Hermes is idle.

**Talk**, the KitBox web app, provides live voice through Hermes. Each explicit start creates a fresh conversation, with spoken requests able to reach Hermes tools. Profile presence stays independent of the call: Kit can be working elsewhere, and submitted work can continue after hangup. Approvals and clarification remain in Hermes.

> **Voice context limitation:** When GPT-Live hands a request to Hermes, the latest spoken request travels with at most 6,000 characters of recent conversation context. Earlier ideas and constraints can fall out of that window silently, even during the same call. Keep voice discussions focused, ask Hermes to capture important ideas as you go and verify the saved text. For extended brainstorming or complex planning, use Hermes text chat with dictation if preferred. See the [deferred voice delegation context plan](docs/plans/2026-12-20-voice-delegation-context.md).

Microphone access begins with an explicit user action. Ending a call releases local input and playback. Opening the app or checking presence never starts audio. Conversation content travels through the conversation path, never through the presence feed. Host credentials stay on the host, and live access is private and authenticated.

## Platforms and progress

KitBox is under active development. Implemented features and platform goals have different levels of verification:

| Surface | Purpose | Status |
| --- | --- | --- |
| **Web · Talk** | Presence and live Hermes voice in a responsive interface for phones, tablets and computers. | Live adapter implemented; successful voice conversations and tool use are recorded. Broader browser, mobile and audio-route qualification remains open. Installable PWA support is planned. |
| **Raycast · macOS** | Glanceable presence, a status view and a shortcut to open Talk. Searching chats and opening one in Talk or Hermes Web is planned. | Private extension implemented and fixture-tested; Mac installation and live qualification remain open. Opening Talk does not start a call. |
| **Mac companion** | A local call shortcut, persistent End control and a private conversation window. | Paused (2026-12-21): voice on the Mac goes through Talk for now. A synthetic prototype exists; background calling and media behavior are unqualified. |
| **Dedicated display** | Ambient presence without keeping a conversation window open. | Firmware and host bridge implemented, with USB presence demonstrated. USB is preferred; optional Wi-Fi reliability remains under investigation. |
| **Panel Lab** | Develop and explore the display interface without physical hardware. | Simulator available with live observer and synthetic Replay modes. No browser microphone access. |

See the [current handoff](docs/plans/handoffs/CURRENT.md), [task checklist](docs/TASKS.md) and [deployment evidence](docs/DEPLOYMENT.md) for detailed progress. Automated fixtures, successful builds and real-device checks are recorded separately.

## Try it locally

Development defaults to synthetic fixtures. No physical display or live voice account is needed to explore the web interface.

### Talk

Use Node.js 26 and the pinned pnpm version. From `web/`, with dependencies installed:

```sh
pnpm dev
```

Open `http://127.0.0.1:5173`. This development mode uses fictional conversations and simulated voice events, without microphone access or provider calls. See the [web guide](web/README.md) for dependency setup, checks and explicit live configuration.

### Panel Lab

From the repository root with Node.js 26, no npm install:

```sh
node server.mjs
```

Open `http://127.0.0.1:18404/`. Follow the [Panel Lab setup](docs/PANEL-LAB-0.2.md) to build the shared display simulator. **Replay** explores synthetic activity; **Live** follows a configured Hermes observer. See the [observer setup guide](integrations/hermes/README.md#enable-live-presence-on-another-hermes-agent) to connect a profile.

Keep device addresses, network configuration, credentials and local paths in private configuration outside Git.

## Development and project guides

The web workspace uses strict TypeScript, React/Vite and Fastify. Display firmware and its simulator share the panel implementation. The Hermes observer supplies bounded, sanitized presence through the host bridge.

For documentation changes, run:

```sh
python3 -B scripts/check_docs.py
git diff --check
```

For web changes, run `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e` from `web/`. For host or firmware changes, run `TMPDIR=/tmp make test` from the repository root; shared panel changes also require `make test-lab`.

- [Agent instructions](AGENTS.md) · contribution workflow and boundaries
- [Specification](docs/SPECIFICATION.md) · intended behavior and acceptance criteria
- [Web guide](web/README.md) · simulation, private access and live voice setup
- [Raycast guide](web/apps/raycast/README.md) · local extension setup and qualification
- [Mac companion plan](docs/plans/2026-12-19-raycast-mac-call.md) · paused native call experience
- [Display guide](docs/PANEL.md) · firmware and USB integration
- [Build workflow](docs/BUILD.md) · reproducible builds
- [Recovery review](docs/RECOVERY-REVIEW.md) · physical deployment safeguards
- [Changelog](docs/CHANGELOG.md) · project milestones

Hardware access, speech capture and deployment require separate authorization. A build or simulator run does not authorize changes to a device or running service.
