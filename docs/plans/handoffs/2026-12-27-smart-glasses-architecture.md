Architectural Blueprint: Persistent AI Agents & Real-Time Smart Glasses Notification Infrastructure

This blueprint establishes a production-grade architectural framework for integrating lightweight smart glasses head-mounted displays (HMDs), paired smartphone companion gateways, Model Context Protocol (MCP) servers, and persistent cloud-based AI agent runtimes. By combining native hardware abstraction, low-latency inter-process communication (IPC) bridge protocols, knowledge index retrieval, and constrained micro-display visual layout engines, this design enables hands-free, real-time head-up display (HUD) notifications and sub-second context assistance for operational workflows.

1. Hardware Abstraction & Physical Layer Integration

Smart glasses hardware architectures operate under strict physical, optical, and thermal boundaries. Unlike spatial computing HMDs that incorporate high-power onboard system-on-chips (SoCs) and actively cooled sensor arrays, ultra-lightweight  smart glasses must offload heavy computational workloads—such as large language model (LLM) reasoning and deep vector retrieval—to paired mobile devices and edge cloud services. The physical layer design directly dictates visual refresh rates, sensor sampling pipelines, and peripheral input topology.

1.1 Optical Display Engine & Frame Constraints

The visual subsystem is engineered around a dual waveguide optical display engine optimized for micro-display light projection. The display projects a fully private screen visible exclusively to the wearer, eliminating visual eavesdropping in  environments.

* Display Technology & Optical Performance: Dual waveguide optics project a visual field at 640 x 480 resolution with a 28° Field of View (FOV) and a 60Hz refresh rate. The optical engine delivers peak luminance up to 2000 nits (or display units) to maintain visual legibility across bright outdoor conditions while achieving a 98% passthrough transparency rate to preserve unobstructed natural vision. Lens optics incorporate anti-reflective and anti-fingerprint coatings.
* Physical Form Factor & Ergonomics: The chassis features physical dimensions of 145.6mm (5.73 in) frame width (with nominal envelope bounds of 140mm W x 45mm H x 150mm D), a 20mm (0.79 in) bridge width, 50mm (1.97 in) lens width, and a total frame weight of 39g. The enclosure utilizes a matte black finish with a universal bridge fit and includes replaceable nosepads (2 to 3 units included). Optical integration supports clear non-prescription lenses and custom 1.74 high-index prescription lenses (SPH range -12.00 to +12.00 in 0.25 steps, CYL range -4.00 to +4.00 in 0.25 steps, Axis 0 to 180, Pupillary Distance (PD) 54.0 to 72.0mm in 0.5 steps, and ADD reading addition 0.00 to +3.50).
* Power, Thermal & Sensor Enclosure: System power is designed for 15 hours of operational battery life supported by a magnetic charging interface paired with a USB-C charging adapter capable of achieving a 40-minute fast charge time. The hardware chassis operates at an IPX2 water-resistance rating for the frame and integrates automatic wear detection using an onboard 3-axis accelerometer, 3-axis gyroscope, and an environmental light sensor (ALS) to modulate display brightness dynamically.

Specification Parameter	Technical Target / Metric	Operational Boundary
Optical Engine	Dual waveguide display	98% passthrough transparency
Resolution & Refresh	640 x 480 resolution, 60Hz	28° FOV, 2000 nits max brightness
Chassis & Weight	145.6mm width, 39g weight	Matte black, universal bridge fit
Power & Charging	15-hour operational battery life	Magnetic adapter, 40-min fast charge

1.2 Multi-Modal Ingestion & Peripheral Control Topology

The multi-modal input processing framework relies on dual transient audio collection paired with low-energy wireless peripheral controllers to minimize visual and physical distraction.

[ Dual MEMS Mics ] ---> Transient Audio Buffer ---> Stream Speech Engine (500-900ms) ---> Raw Audio Deleted
                                                                                               |
[ MIRA Ring / HOGP ] -> BLE 5.2 GATT Profile -----> HID Gesture Event Router ---------> Transcripts Only


* Transient Audio Ingestion Pipeline: Dual MEMS microphones capture spatial voice input, paired with dual built-in frame speakers providing clear, discreet open-ear acoustic playback. Spoken audio streams undergo transient real-time speech-to-text (STT) and translation processing (responding and translating in 500–900ms across 60+ languages). To comply with strict  data privacy rules, raw audio data is never saved, stored, sold, or shared; only derived text transcripts are retained within the user's isolated account workspace during active user-controlled sessions.
* BLE 5.2 & HOGP Input Peripheral Topology: External peripheral interactions are maintained through Bluetooth Low Energy (BLE 5.2) links. Primary discreet gesture input is facilitated by an external, custom-fitted stainless steel accessory (such as the MIRA Ring, waterproof to 5ATM / 50m depth across US sizes 7–13) operating over the Human Interface Device (HID) over GATT Profile (HOGP). Physical inputs map frame button callbacks to application events: a single-click triggers item selection or increment operations, while a long-press executes explicit application exit and resource teardown routines.

2. Platform SDK Frameworks & Dual-Runtime Execution Architecture

The smart glasses software topology splits execution between a lightweight, compiled C native runtime executing on the glasses display driver hardware (GlassSDK) and a high-level Web application host executing within the companion smartphone operating system (PhoneSDK).

2.1 Native Glasses Engine (GlassSDK C Runtimes)

The native display engine runs compiled C binaries (.gmp) directly within the host function table of the glasses OS. This execution path minimizes frame rendering overhead and guarantees deterministic visual output.

* Header Interfaces & Graphics API: Native C plugins integrate directly against system primitives declared in GlassSDK/include/gm_plugin.h and visual components provided by gm_plugin_lvgl_api.h. The visual rendering subsystem leverages the Light and Versatile Graphics Library (LVGL) to generate 2D GUI elements inside a 640 x 480 frame buffer.
* System Constraints & Lifecycle Execution: Runtimes enforce strict memory allocations, C Application Binary Interface (ABI) compliance rules outlined in GlassSDK/docs/ABI.md, and capability boundaries defined in GlassSDK/docs/CAPABILITY_MATRIX.md and GlassSDK/docs/GRAPHICS.md. C plugins must never execute blocking wait loops inside callback threads. Developers must implement explicit stop, pause, and exit handlers to release heap memory, unbind graphics surfaces, and clear host callbacks upon plugin teardown.
* Compilation & Review Artifact Pipeline: Source compilation is orchestrated via the root build toolchain using ./build.py glass (macOS/Linux) or py build.py glass (Windows). Compilation produces a Native Plugin binary (.gmp) packaged alongside structural verification sidecars (.review.json and .review-source.enc) defined in GlassSDK/docs/REVIEW_PACKAGES.md.

2.2 Mobile Host Gateway (PhoneSDK & Web Runtimes)

The companion smartphone gateway (supporting iOS host environments) runs high-level business logic, network polling, web requests, and background communication services within a sandboxed Web execution context.

* Web SDK Integration Architecture: Companion applications import @memo-mind/web-sdk primitives declared in PhoneSDK/packages/web-sdk/src/index.d.ts. Web runtimes execute business routines, coordinate REST/WebSocket data calls, and relay UI commands to the glasses hardware over the smartphone's Bluetooth stack.
* Permissions & Policy Enforcement: Security and device capabilities are explicitly declared using object-based permission definitions inside manifest.json. The host gateway validates requests against permission policy contracts defined in PhoneSDK/packages/bridge-contract/src/permission-policy.js and runtime policies detailed in PhoneSDK/docs/web-plugin/permission-debug.md and runtime-and-lifecycle.md.
* Packaging & QR Deployment Pipeline: Web assets are aggregated into a compressed mobile package (.mmpkg) via ./build.py web. Packages are loaded into Desktop Studio for local simulation or deployed over local area networks (LAN) to physical devices via QR code scanning navigated through "Settings -> Memo Lab -> Developer Workspace" in the companion app.

Runtime Parameter	GlassSDK (C Native Engine)	PhoneSDK (Mobile Host Gateway)
Target Execution Environment	Micro-display hardware runtime	Smartphone companion host (iOS)
Core Interfaces & Types	gm_plugin.h, gm_plugin_lvgl_api.h	@memo-mind/web-sdk (index.d.ts)
Permission & Manifest Scheme	System ABI declarations (ABI.md)	Object-based mapping (manifest.json)
Build Entry & Output Artifact	./build.py glass -> .gmp	./build.py web -> .mmpkg

3. Bridge Protocols & Cross-Platform IPC Transport

Inter-Process Communication (IPC) across physical hardware layers requires high-speed frame encapsulation, state synchronization, and strict network security policy enforcement across local and cloud boundaries.

+-------------------+       BLE 5.2 / GM Bridge       +-------------------+
| Mobile Web Host   | <=============================> | Glasses Display   |
| (PhoneSDK Runtime)|                                 | (GlassSDK C GMP)  |
+-------------------+                                 +-------------------+
          |
   Secure WebSocket / Secure MCP Tunnel
          |
+-------------------+
| Network Proxy     | ---> Policy Socket / OAuth Vault / Loopback
+-------------------+


3.1 Smartphone-to-Glasses IPC Protocol (GM Web Bridge)

Communication between the mobile Web host context and the native display engine relies on the GM Web Bridge protocol contract.

* Handshake & Protocol Initialization: Upon application launch, the mobile Web runtime instantiates the bridge contract and executes gm.ready(). The host page must invoke gm.ready() prior to dispatching outbound payload frames, registering state handlers to capture readiness, frame loss, or connection failures without blocking UI thread execution.
* Paired Communication Contract: Custom bidirectional data streaming is established following paired communication specifications detailed in GlassSDK/docs/PROTOCOL_COMPATIBILITY.md and implemented in PhoneSDK/examples/display-control-lab. Data frames are serialized, chunked, and transmitted over paired BLE characteristics, ensuring real-time display state updates while guarding against packet corruption.

3.2 Network Proxy & Transport Layer Security

Cloud communications offloaded from the smartphone gateway require -grade encryption, mutual authentication, and proxy inspection protocols.

* WebSocket / WebRTC & Secure MCP Tunnels: Real-time speech transcripts, live context telemetry, and agent notifications are routed through low-latency bi-directional WebSockets, WebRTC channels, and Secure MCP Tunnels. These transport tunnels maintain continuous stateful connections to persistent cloud agent services.
* Proxy & Policy Socket Enforcement: Network traffic dispatched by edge services (such as codex-network-proxy) is validated through dedicated Unix policy sockets. The proxy architecture enforces zero-trust security controls:
  * Per-Request Re-Evaluation: The proxy inspects HTTPS intercepted CONNECT tunnels, evaluating host policies on every individual HTTP request.
  * OAuth Loopback Binding: OAuth authentication callbacks are restricted to local loopback interfaces (127.0.0.1 or [::1]) configured with explicit loopback ports.
  * Credential & Biometric Verification: Native desktop and mobile security hooks verify system credentials and biometrics (e.g., macOS biometric validation) before raising missing-credential faults.
  * Egress Filtering: Traffic is filtered against organization allowlists, combining Mobile Device Management (MDM) policies with server provider allowlists to block unauthorized domain access.

4. Model Context Protocol (MCP) Integration &  Data Orchestration

The Model Context Protocol (MCP) acts as the  middleware layer, decoupling heterogeneous AI reasoning agents from underlying smart glasses hardware runtimes and  document repositories.

+-----------------------+     Dedicated MCP      +--------------------------------+
| Persistent AI Agents  | <===================> |  Knowledge Base      |
| (Claude, ChatGPT, etc)|     Server Bridge      | (5,000-Page Document Vector Index) |
+-----------------------+                        +--------------------------------+
            |                                                    |
            +------------------> HUD Output Frame <--------------+
                                (1-2s Latency Window)


4.1 MCP Server Architecture & Dedicated Connectors

MCP servers establish standardized tool interfaces, resources, and prompt definitions across  platforms.

* Multi-Agent Protocol Binding: Dedicated MCP servers (such as hinty.eu/assistant and OpenAI MCP Connections) connect frontier LLM agent runtimes—including Claude Code, ChatGPT, Hermes, OpenClaw, Muse, Cowork, and Gemini—to smart glasses operational runtimes (MIRA, MemoMind, and Even Realities G2).
* Authentication & Multi-Tenant Data Isolation: MCP connections negotiate credentials via secure OAuth authorization flows. Client tokens and API secrets are stored inside isolated  credential vaults (Vaults). Multi-tenant session routers isolate data context per user account, ensuring that resource reads and tool calls (such as MCP widget resource reads) map strictly to the authenticated account that originated the session.

4.2 Large-Scale  Knowledge Indexing & Live RAG

To support technical operations, sales calls, and field support, MCP servers integrate high-capacity Retrieval-Augmented Generation (RAG) engines capable of indexing extensive technical documentation.

* High-Scale Document Ingestion: The indexing pipeline continuously ingests, chunks, and vectorizes large-scale  knowledge bases containing up to 5,000 pages of technical documentation, architectural specs, engineering notes, and meeting agendas.
* Pre-Meeting & Real-Time Conversational RAG: Prior to scheduled calendar events, background indexing pipelines pre-fetch context summaries. During live audio sessions, conversational monitoring algorithms detect incoming technical inquiries from discussion partners. The RAG engine executes vector lookups and injects contextual technical hints to the wearer's HUD within a target 1–2 second response window.
* Task-Backed MCP Execution: For extended  operations, MCP tool calls can spawn asynchronous, long-running background tasks. The MCP server streams task event progress updates to client runtimes, allowing TUI and HUD status indicators to render live execution progress bars.

5. Persistent AI Agent Architecture & Multi-Agent Orchestration

Delivering autonomous operational support to smart glasses requires a persistent, stateful agent execution tier capable of running background jobs, executing code tools within sandboxed environments, and coordinating specialized subagents.

[ Incoming User Prompt ] ---> Context Compaction Engine ---> Persistent Reasoning Loop
                                                                      |
    +-----------------------------------------------------------------+
    |
    v
[ Sandboxed Execution ] ---> Daybreak Safety Classifier ---> Auto-Review Governance
    |
    +---> Subagent Delegation:
            ├── Code Review Agent
            ├── Security Review Agent
            └── CI Diagnosis Agent


5.1 Agent Runtime, Sandboxing, & Security Defense

Persistent agents run inside isolated cloud infrastructure, leveraging the OpenAI Agents API and Codex execution architectures to ensure high availability and absolute system isolation.

* Execution Sandboxing & Lifecycle Management: Agents execute within sandboxed environments categorized into OpenAI-hosted sandboxes and self-hosted containerized sandboxes.
  * Linux Sandbox: Enforces process namespace isolation (unshare), bubblewrap sealing, filesystem restriction, and credential file masking across symlinks and bind mounts. Shared mount points are retained across concurrent sandbox runs to minimize initialization overhead.
  * Windows Sandbox: Employs MXC sandboxing (mxc-sdk), Windows Filtering Platform (WFP) rules to enforce offline loopback networking boundaries, and ACL profile access gating (gating profile listing on read access and avoiding sharing violations during ACL updates).
  * Pre-Warmed Pools: Compute clusters maintain pre-warmed sandbox pools to eliminate cold-start delays during instant agent invocation.
* Security & Governance Frameworks: Multi-layered defense systems protect workspace environments:
  * Daybreak Defense Factory: Continuous red-teaming and automated safety classifiers monitor agent action queues for cyber-threat vectors and misalignment risks.
  * Automated Approval Governance: Workspace-write sessions default to automated review evaluation policies while respecting explicit reviewer flags (--approvals-reviewer).
  * RBAC & Managed Policies: Role-Based Access Control (RBAC) maps agent execution permissions strictly to user organizational scopes.

5.2 Session Memory, Steering, & Multi-Agent Delegation

Persistent operational agents require dynamic context management, steering controls, and delegated subagent hierarchies.

* Context Compaction & Session Memory: Before initiating a model generation turn, automatic context compaction algorithms calculate context window allocation, accounting for pending input text to prevent context overflow exceptions. Agent state engines maintain persistent conversation histories across sessions. Spoken audio data is discarded transiently, while structured text summaries and memory notes are stored securely within the user's account workspace.
* Persistent Reasoning & Mid-Turn Steering: System administrators and users can implement configurable reasoning effort via execution flags (such as --effort in codex exec and codex review), allowing systems to modulate reasoning depth per turn. Persistent mode toggles (/persistent) keep agents active across background events. Users can steer or interrupt running turns in real time via API steering directives or keyboard controls (such as Tab steering), guiding the active reasoning loop even while the agent is waiting on asynchronous tool calls.
* Multi-Agent Orchestration & Subagent Delegation: Primary workspace agents (such as Hinty or the Codex root agent) delegate specialized tasks to dedicated subagent runtimes:
  * Code Review Agent: Analyzes pull requests, code patches, and syntax structures.
  * Security Review Agent: Inspects code modifications against static vulnerability databases and security policies.
  * CI Diagnosis Agent: Parses continuous integration build logs to pinpoint build failures. Delegated subagents run within isolated thread boundaries while sharing unified Guardian v3 scoring engines to ensure consistent safety evaluation across all delegated turns.

6. Real-Time HUD Notification & Low-Latency Visual Delivery Pipeline

The terminal delivery layer translates persistent agent output into ergonomically rendered, low-latency micro-display visual components formatted specifically for high-contrast optical waveguides.

6.1 End-to-End Latency Budget & Audio-to-Visual Workflow

To prevent cognitive clutter and deliver actionable intelligence during live conversations, the system operates against a strict 4-stage end-to-end latency budget.

[ Stage 1: Audio Ingestion ] ---> [ Stage 2: Intent Routing ] ---> [ Stage 3: MCP Agent RAG ] ---> [ Stage 4: HUD Rendering ]
    500ms - 900ms Latency              < 50ms Latency                   1000ms - 2000ms Latency               < 50ms Latency


1. Transient Speech Ingestion: The wearer or conversational partner speaks. Frame-mounted dual MEMS microphones capture audio, streaming data to the cloud transcription engine. Speech-to-text conversion and multi-language translation execute in 500–900ms. Raw audio is purged instantly.
2. Query Detection & Intent Routing: Real-time stream analyzers detect implicit technical questions or explicit intent triggers in under 50ms, routing the request context to the active agent session.
3. MCP Context Retrieval & Agent Inference: The persistent AI agent queries the dedicated MCP server, searching the 5,000-page  document index. The agent generates a concise 1–2 sentence technical hint within a 1000–2000ms processing window.
4. Display Payload Formatting & Transmission: The companion host packages the text hint into a lightweight payload frame, transmitting it over BLE 5.2 to the glasses within 50ms for instant LVGL rendering.

Pipeline Phase	Latency Target	Subsystem Owner	Data Artifact Produced
1. Speech Ingestion & STT	500-900ms	Dual MEMS / Audio Engine	Streamed Text Transcript (Audio Deleted)
2. Query Intent Routing	< 50ms	Companion Mobile Gateway	Intent Event & Context Token
3. MCP Retrieval & Inference	1000-2000ms	Persistent Agent / MCP Server	Summarized Technical Hint Text
4. Display Payload & Render	< 50ms	GlassSDK / LVGL Engine	Rendered HUD Frame Buffer

6.2 Visual Rendering & Ergonomic UI Layout

Visual presentation on smart glasses micro-displays requires specialized typography, spatial layout design, and hands-free input handling to ensure readability and user safety.

* LVGL Rendering Engine Integration: Layout elements are compiled using LVGL graphics primitives exposed through gm_plugin_lvgl_api.h. Visual elements are constrained within the 640 x 480 screen boundary, utilizing lightweight container views, text labels, and dynamic visual progress components.
* Typography & Structural Layout Rules:
  * High-Contrast Formatting: Interfaces utilize high-contrast monochromatic themes customized for 2000-nit dual waveguide displays to maximize contrast against high ambient background light.
  * Bidirectional Text & Tables: Visual engines incorporate right-to-left (RTL) rendering support for prose and compact Markdown tables containing inline hex color codes.
  * Micro-Display Ergonomics: Information is presented in short, multi-column cards optimized for the 28° FOV, avoiding peripheral visual crowding.
* User Interaction & Dismissal Controls: Display notifications support multiple dismissal pathways to avoid persistent visual obstruction:
  * Discreet Gesture Control: Wearers can dismiss active HUD cards or cycle hints using swipe/tap gestures on the stainless steel MIRA Ring (transmitted via HOGP over BLE 5.2).
  * Physical Button Controls: Single-click inputs validate or select active options; long-press inputs dismiss active cards or shut down the display runtime.
  * Automated Timeout: Cards automatically decay and clear after a configurable 5–10 second display window, returning the display engine to a fully transparent, distraction-free baseline state.
