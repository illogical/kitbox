# Working on KitBox

Kit is the assistant running in Hermes. KitBox is the project and its Waveshare ESP32-S3-Touch-LCD-4B. Prefer USB for the physical 480 × 480 presence display. The planned KitBox Web app owns live conversations on the user's phone, tablet or computer. Panel Lab remains the firmware simulator.

## Start a session

1. Run `git status -sb`. Inspect both `git diff` and `git diff --cached`, plus relevant untracked plans. Preserve the user's edits and staging choices.
2. Read the [current handoff](docs/plans/handoffs/CURRENT.md), [priorities](docs/TASKS.md) and relevant [acceptance criteria](docs/SPECIFICATION.md). Follow the linked plan for the task. Prefer dated deployment evidence over old plans when they disagree. Verify live state separately.
3. For device, serial, bridge, audio, flash or recovery work, read the [device skill](.github/skills/kitbox-device/SKILL.md) and [deployment checklist](docs/DEPLOYMENT.md). Past approvals, paths and build artifacts may be stale.

## Know the boundaries

- **Presence** flows from the [Hermes observer](integrations/hermes/README.md) through a private socket to the Node bridge and panel. Use sanitized snapshots. Keep profile coverage, link health, turn outcome and call state distinct. Coverage metadata stays internal. Never display “Limited coverage”, substitute coverage warnings, or coverage badges in any interface (including diagnostics). Prioritize activity and observation time; retain genuine connection failures and unknown/stale states. Missing data never proves idle. Seen and Dismiss grant no authority.
- **Completion cues** last at most 20 seconds from the actual successful completion. Fresh observed activity or attention immediately and permanently replaces them. Never queue old success cues behind work, open prompts or retained failure/interruption notices. Keep terminal deduplication and failure and attention handling distinct. Typing is not observable until Hermes reports a new turn.
- **Panel** code lives in `firmware/main`, host adapters and simulator in `firmware/host`. Keep one LVGL owner and bounded queues. Preserve the dotted wave, local spectrum, touch and sound controls. Keep slow networking off the display path.
- **KitBox Web** is planned for the host alongside Hermes and Panel Lab. Start with the [agreed stack and coding handoff](docs/plans/2026-12-18-web-stack.md). Keep the strict TypeScript and pnpm workspace under `web/`. Use React and Vite for the installable client and a separate Fastify service for private access.
- **Talk dev mode**: the owner's Talk origin serves the working tree through Vite hot reload ([dev mode](web/README.md#talk-hot-reload-dev-mode)). Saving web client or server files under `web/` is the deployment; no separate approval or `deploy:talk` step is needed. This applies only to `web/`. Device, bridge, Hermes, firmware and wireless changes keep their approval gates. Restarting the Talk unit, and saving server files (which restarts Fastify), can end an active call.
- **Web layout** must fit the [device matrix and layout budget](docs/plans/2026-12-18-web-interface.md#device-matrix). Keep End reachable and use the shared side-panel slot for secondary features.
- **Web voice** follows the [web voice plan](docs/plans/2026-12-18-web-voice.md). Keep chat access and microphone permission separate from the existing LAN preview in `server.mjs`. Preserve Hermes authentication and approvals: Hermes decides and enforces every approval, and the owner may answer its questions and approvals from KitBox Chat ([plan](docs/plans/2026-12-27-chat-prompts-and-inbox.md)). Voice calls and the panel never approve. Never expose provider credentials or send conversation content through presence. Chat lists, titles, history and work notes travel only on the owner-authenticated Talk path, never through presence or logs. One exception ([panel step tail](docs/plans/2026-12-22-panel-step-tail.md)): shortened step labels and chat titles may go to the physical panel over the panel link only (USB serial or its TLS-PSK Wi-Fi link, as KB5 frames), never into `/presence`, Panel Lab Live, the LAN page or logs.
- **Hardware** is shared. Opening serial can reset the board. Check ownership before use. Obtain applicable authorization before taking over the bridge, accessing serial, resetting, changing wireless settings, installing dependencies or capturing speech. A build request does not authorize deployment.
- **Deployment** Follow the [build](docs/BUILD.md), [recovery](docs/RECOVERY-REVIEW.md) and deployment procedures for repeat builds, fresh private backups, app-only writes and independent readback. Never run generated full-flash commands or assume rollback.
- Keep secrets, backups, recordings, session identifiers and private chat data out of Git and logs. Never enable unattended capture. Physical mic power-down testing is deferred. Preserve existing local stop and fault handling.

## Validate and hand off

- Documentation changes → `python3 -B scripts/check_docs.py` and `git diff --check`. Review new files separately.
- Web changes → once scaffolded, run `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:e2e` from `web/`. Use fixtures for automated tests. Report live verification separately.
- Host, protocol or firmware changes → `TMPDIR=/tmp make test` from the repository root. Use Node.js 26 for the existing host tools.
- Shared panel changes → also follow [Panel Lab setup](docs/PANEL-LAB-0.2.md) and run `make test-lab`. Report missing prerequisites. Use synthetic inputs and private PTYs for offline work.
- Keep [tasks](docs/TASKS.md) and the handoff current after meaningful changes. Record releases in [deployment history](docs/DEPLOYMENT.md). Distinguish simulations, successful builds, readback and user-confirmed behavior. Leave unverified checks open.
