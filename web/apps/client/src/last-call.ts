// The latest call only, kept in this browser's IndexedDB so its text and work steps survive End and a
// reload. The owner decided this (2026-12-21): one call, browser-only, replaced by the next call,
// cleared by the owner or after 30 days. It holds only what the live view already showed: bounded
// rows and capped step labels, never tool arguments, results, credentials or session identifiers.
// Nothing here is sent to the server, logged, cached by a service worker or put in presence.
import { activityLabelMax, activityStepLimit } from '@kitbox/shared';
import { limits } from './transcript';
import type { Row, Transcript } from './transcript';

export const lastCallExpiryMs = 30 * 24 * 60 * 60 * 1000;
const database = 'kitbox-last-call';
const store = 'call';
const key = 'latest';
const version = 1;

interface LastCallRecord { version: 1; savedAt: number; transcript: Transcript }

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const optional = (value: unknown, check: (value: unknown) => boolean) => value === undefined || check(value);

function isWork(value: unknown) {
  if (!isObject(value) || !isText(value.requestId, 80) || !isTime(value.startedAt) || !optional(value.endedAt, isTime) ||
      !optional(value.outcome, outcome => outcome === 'done' || outcome === 'failed' || outcome === 'cancelled')) return false;
  return Array.isArray(value.steps) && value.steps.length <= activityStepLimit && value.steps.every(step => isObject(step) &&
    (step.kind === 'tool' || step.kind === 'agent') && isText(step.label, activityLabelMax) && typeof step.done === 'boolean');
}

function isRow(value: unknown): value is Row {
  return isObject(value) && Number.isSafeInteger(value.key) &&
    ['you', 'voice', 'kit', 'notice', 'work'].includes(value.source as string) && isText(value.text, limits.rowUnits) &&
    ['growing', 'settled', 'interrupted', 'unavailable'].includes(value.state as string) && isTime(value.at) &&
    optional(value.clipped, clipped => typeof clipped === 'boolean') &&
    optional(value.attention, attention => attention === 'pending' || attention === 'resolved') && optional(value.work, isWork);
}

// Anything stale, oversized or malformed is discarded, never repaired.
export function parseRecord(value: unknown, now = Date.now()): Transcript | undefined {
  if (!isObject(value) || value.version !== version || !isTime(value.savedAt) || now - value.savedAt > lastCallExpiryMs) return;
  const t = value.transcript;
  if (!isObject(t) || !Array.isArray(t.rows) || !t.rows.length || t.rows.length > limits.rows || !t.rows.every(isRow)) return;
  if (t.rows.reduce((sum, row) => sum + row.text.length, 0) > limits.totalUnits) return;
  if (typeof t.trimmed !== 'boolean' || !Number.isSafeInteger(t.nextKey) || !optional(t.window, w => isTime(w) && (w as number) <= 1)) return;
  if (!isObject(t.ended) || !isTime(t.ended.at) || typeof t.ended.complete !== 'boolean') return;
  if (!Array.isArray(t.earlier) || t.earlier.length > 20 || !t.earlier.every(message => isObject(message) &&
      (message.role === 'you' || message.role === 'kit') && isText(message.text, 4000))) return;
  return {
    rows: t.rows, trimmed: t.trimmed, nextKey: t.nextKey as number, window: t.window as number | undefined,
    earlier: t.earlier as Transcript['earlier'], ended: { at: t.ended.at, complete: t.ended.complete },
  };
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('unavailable'));
    const request = indexedDB.open(database, version);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('blocked'));
  });
}

async function run<T>(mode: IDBTransactionMode, action: (objects: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = action(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

// Storage is best effort: private browsing, a full quota or a blocked database leave the app
// working with the in-memory view only.
export async function loadLastCall(now = Date.now()) {
  try {
    const raw = await run('readonly', objects => objects.get(key));
    if (raw === undefined) return;
    const transcript = parseRecord(raw, now);
    if (!transcript) await clearLastCall();
    return transcript;
  } catch { return undefined; }
}

// Writes are chained so a checkpoint can never land after the End save that follows it.
let queue: Promise<unknown> = Promise.resolve();

// The provider's delegation ids are replaced by local placeholders: the record keeps no identifier.
export const storable = (transcript: Transcript): Transcript => ({ ...transcript,
  rows: transcript.rows.map(row => row.work ? { ...row, work: { ...row.work, requestId: `request-${row.key}` } } : row) });

export function saveLastCall(transcript: Transcript, now = Date.now()) {
  const record: LastCallRecord = { version, savedAt: now, transcript: storable(transcript) };
  return queue = queue.then(() => run('readwrite', objects => objects.put(record, key))).catch(() => undefined);
}

export function clearLastCall() {
  return queue = queue.then(() => run('readwrite', objects => objects.delete(key))).catch(() => undefined);
}
