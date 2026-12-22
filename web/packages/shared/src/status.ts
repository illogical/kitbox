// The Status page's view model. Tier 0 (presence) is always there; richer tiers are optional
// fields that are simply absent until their source exists, never placeholder text. In S1 only the
// simulation server sends the richer fields, as fixtures. Nothing here ever carries conversation
// text, tool arguments, results or identifiers.
import { z } from 'zod';
import { presenceSchema } from './index.js';

const time = z.number().int().nonnegative();
const key = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const label = z.string().min(1).max(60);
const title = z.string().min(1).max(160);

export const statusCategorySchema = z.enum(['file', 'search', 'web', 'run', 'edit', 'generic']);
export type StatusCategory = z.infer<typeof statusCategorySchema>;
export const statusSourceSchema = z.enum(['web', 'discord', 'cron', 'talk', 'desktop']);
export type StatusSource = z.infer<typeof statusSourceSchema>;
export const statusOutcomeSchema = z.enum(['finished', 'failed', 'interrupted']);
export type StatusOutcome = z.infer<typeof statusOutcomeSchema>;
const stepStatus = z.enum(['running', 'done', 'failed']);

export const statusStepSchema = z.object({
  id: key, category: statusCategorySchema,
  // A real label only for Talk's own calls; otherwise the category's caption.
  label, startedAt: time, endedAt: time.optional(), status: stepStatus,
  // A helper agent, not a tool call: shown with its own glyph and counted apart.
  kind: z.enum(['tool', 'agent']).optional(),
}).strict();
export const statusHelperSchema = z.object({
  id: key, goal: title, status: stepStatus, startedAt: time, endedAt: time.optional(),
}).strict();
export const statusRunSchema = z.object({
  id: key,
  title: title.optional(), source: statusSourceSchema.optional(), model: label.optional(), // tier 2
  startedAt: time, endedAt: time.optional(), outcome: statusOutcomeSchema.optional(),
  steps: z.array(statusStepSchema).max(50), // tier 1
  helpers: z.array(statusHelperSchema).max(20).optional(), // tier 2
  attention: z.object({ kind: z.enum(['approval', 'clarify']), since: time }).strict().optional(), // tier 1
  usage: z.object({ contextPct: z.number().int().min(0).max(100) }).strict().optional(), // Talk calls only
}).strict();
export const statusHistoryTurnSchema = z.object({
  startedAt: time, endedAt: time, outcome: statusOutcomeSchema,
  title: title.optional(), source: statusSourceSchema.optional(),
  steps: z.number().int().min(0).max(10_000),
  categories: z.partialRecord(statusCategorySchema, z.number().int().min(0).max(10_000)),
}).strict();
export const statusPlanSchema = z.object({
  name: label,
  windows: z.array(z.object({ label: z.enum(['5-hour', 'Weekly']), usedPct: z.number().int().min(0).max(100), resetsAt: time }).strict()).max(2),
}).strict();

export const statusViewSchema = z.object({
  now: time,
  // Lazy: index.ts re-exports this module before its own schemas exist.
  presence: z.lazy(() => presenceSchema),
  // When the page last received an observed presence snapshot.
  observedAt: time.optional(),
  // Tier 0 can only time from when the page first saw work; tier 1 gives the real turn start.
  workingSince: time.optional(),
  // When the page last saw work start or continue. A finish cue older than this never returns.
  activeSeenAt: time.optional(),
  // Work spans this page observed from presence alone (tier 0), newest last.
  seen: z.array(z.object({ from: time, to: time.optional(), active: z.number().int().min(0).max(4096) }).strict()).max(200).optional(),
  // Tier 0 totals the page keeps itself: when it began watching, how many turn starts it saw, and
  // how the active count moved (a change point each time it changed, newest last).
  watchedSince: time.optional(),
  seenTurns: z.number().int().min(0).max(100_000).optional(),
  samples: z.array(z.object({ at: time, active: z.number().int().min(0).max(4096) }).strict()).max(400).optional(),
  runs: z.array(statusRunSchema).max(20).optional(), // tier 1: active and just-ended turns
  lastRun: statusRunSchema.optional(), // tier 1: the latest ended turn, kept as dim history
  // At most 20 s after the actual completion. tookMs is known from tier 1 only.
  cue: z.object({ endedAt: time, tookMs: z.number().int().nonnegative().optional(), title: title.optional() }).strict().optional(),
  notice: z.object({ outcome: z.enum(['failed', 'interrupted']), at: time, title: title.optional() }).strict().optional(),
  history: z.array(statusHistoryTurnSchema).max(300).optional(), // tier 1: today's turns
  // Tier 2, from the owner-only status channel: running chats and helpers are known, so their modules show.
  owner: z.object({ background: z.number().int().min(0).max(1000), plan: statusPlanSchema.optional() }).strict().optional(),
}).strict();
export type StatusView = z.infer<typeof statusViewSchema>;

// ─── Talk's own calls ────────────────────────────────────────────────────────────────────────────
// The Talk server watches the request it submitted for a call and relays the label-only shape of it,
// over the owner-authenticated /events socket, so a Status page on any device shows its steps. Only
// labels, categories, counts, times and the outcome: never arguments, results, summaries or text.
// `now` is the server's clock at sending, so a client with a skewed clock can align the times.
export const talkStatusMessageSchema = z.object({
  type: z.literal('talk-status'), now: time,
  // The latest request of the current or last call, active or ended. Absent while no call has run.
  run: statusRunSchema.optional(),
}).strict();
export type TalkStatusMessage = z.infer<typeof talkStatusMessageSchema>;

// ─── S2 · what the bridge's /presence will add (Tier 1) ──────────────────────────────────────────
// Allowlisted, relative-age fields from the profile observer. A lane is an opaque per-boot key the
// bridge makes up for a turn, never the observer's HMAC. Ages are whole seconds, so no clock needs
// to agree. Nothing here names a chat, a tool's arguments or any text.
const seconds = z.number().int().min(0).max(86_400);
const count = z.number().int().min(0).max(10_000);
export const bridgeToolSchema = z.object({
  n: z.number().int().min(0).max(100_000), // sequence within the turn, to tell one tool from the next
  category: statusCategorySchema,
  age: seconds, // since the tool started
  took: seconds.optional(), // present once the tool ended
}).strict();
export const bridgeTurnSchema = z.object({
  lane: z.string().regex(/^[0-9a-f]{8,16}$/),
  age: seconds, // the turn's age
  tools: z.array(bridgeToolSchema).max(12), // the newest, oldest first
  counts: z.partialRecord(statusCategorySchema, count), // tools started this turn, by category
  prompt: z.object({ kind: z.enum(['approval', 'clarify']), age: seconds }).strict().optional(),
}).strict();
export const bridgeOutcomeSchema = z.object({
  lane: z.string().regex(/^[0-9a-f]{8,16}$/),
  outcome: statusOutcomeSchema,
  ended: seconds, // seconds ago
  took: seconds.optional(),
  counts: z.partialRecord(statusCategorySchema, count),
}).strict();
export const bridgeDetailSchema = z.object({
  turns: z.array(bridgeTurnSchema).max(32),
  outcomes: z.array(bridgeOutcomeSchema).max(16),
}).strict();
export type BridgeDetail = z.infer<typeof bridgeDetailSchema>;

// What the Talk server derives from the bridge's detail and relays to the owner: runs with absolute
// times (the server's clock, in `now`), and today's day log of ended turns.
export const observedStatusMessageSchema = z.object({
  type: z.literal('observed-status'), now: time,
  runs: z.array(statusRunSchema).max(32),
  lastRun: statusRunSchema.optional(),
  history: z.array(statusHistoryTurnSchema).max(300),
}).strict();
export type ObservedStatusMessage = z.infer<typeof observedStatusMessageSchema>;
export type StatusRun = z.infer<typeof statusRunSchema>;
export type StatusStep = z.infer<typeof statusStepSchema>;
export type StatusHelper = z.infer<typeof statusHelperSchema>;
export type StatusHistoryTurn = z.infer<typeof statusHistoryTurnSchema>;
export type StatusPlan = z.infer<typeof statusPlanSchema>;

// Simulation fixtures: the lab's scenarios, served by the simulation server only.
export const statusScenarioIds = ['tour', 'parallel', 'attention', 'failure', 'interrupt', 'stale', 'quiet'] as const;
export const statusScenarioSchema = z.enum(statusScenarioIds);
export type StatusScenario = z.infer<typeof statusScenarioSchema>;
export const statusFixtureTierSchema = z.coerce.number().int().min(0).max(2);

// Per-device client settings, kept in localStorage. Each field falls back on its own, so one
// corrupt or unknown value never resets the others.
export const statusThemeIds = ['bento', 'observatory', 'flight-log', 'swimlanes', 'workbench'] as const;
export const statusThemeSchema = z.enum(statusThemeIds);
export type StatusTheme = z.infer<typeof statusThemeSchema>;
export const defaultClientSettings = { statusTheme: 'bento', keepAwake: true } as const satisfies { statusTheme: StatusTheme; keepAwake: boolean };
export const clientSettingsSchema = z.object({
  statusTheme: statusThemeSchema.catch(defaultClientSettings.statusTheme),
  keepAwake: z.boolean().catch(defaultClientSettings.keepAwake),
}).catch({ ...defaultClientSettings });
export type ClientSettings = z.infer<typeof clientSettingsSchema>;
