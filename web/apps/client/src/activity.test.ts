import { afterEach, expect, it, vi } from 'vitest';
import { ActivityLog, activityLimit, addActivity, emptyActivity } from './activity';
import { CallController } from './call';
import { TranscriptLog } from './transcript';

afterEach(() => { vi.useRealTimers(); });

it('keeps lines in order, bounded, and notes when older ones were dropped', () => {
  let state = emptyActivity;
  for (let index = 0; index < activityLimit + 5; index++) state = addActivity(state, 'step', `line ${index}`, index);
  expect(state.lines).toHaveLength(activityLimit);
  expect(state.lines[0]!.text).toBe('line 5');
  expect(state.lines.at(-1)!.text).toBe(`line ${activityLimit + 4}`);
  expect(state.trimmed).toBe(true);
  expect(addActivity(emptyActivity, 'step', 'x'.repeat(1000), 0).lines[0]!.text.length).toBeLessThanOrEqual(140);
  const log = new ActivityLog();
  log.add('call', 'Voice call started');
  log.clear();
  expect(log.store.getState()).toEqual(emptyActivity);
});

it('records a call and its request, survives End and never holds what was said', async () => {
  vi.useFakeTimers();
  const controller = new CallController(() => true, async () => 'chat', async () => ({ dispose() {} }), () => 'id', new TranscriptLog(), false);
  await controller.start('grant');
  controller.receive({ type: 'phase', callId: 'id', phase: 'listening' });
  const text = controller['text']!;
  text.fragment('you', 'SYNTHETIC-SPOKEN-WORDS');
  text.reply('SYNTHETIC-REPLY');
  const sink = controller['workSink'](text, 'id');
  sink.workStart('r');
  sink.workStep('r', 'tool', 'Search notes', 'start');
  sink.workStep('r', 'tool', 'Search notes', 'end');
  sink.workStep('r', 'tool', 'Never opened', 'end');
  sink.workStep('other', 'agent', 'Foreign', 'start');
  vi.advanceTimersByTime(23_000);
  sink.workSettle('r', 'done');
  controller.end();
  const lines = controller.activityLog.store.getState().lines.map(line => [line.kind, line.text]);
  expect(lines).toEqual([
    ['call', 'Voice call started'], ['work', 'Kit started working'], ['step', 'Search notes'],
    ['done', 'Kit finished · took 23 seconds · 1 tool call'], ['call', 'Voice call ended'],
  ]);
  // One line per step, settled in place.
  expect(controller.activityLog.store.getState().lines.find(line => line.kind === 'step')).toMatchObject({ status: 'done', glyph: 'generic', source: 'talk' });
  expect(JSON.stringify(controller.activityLog.store.getState())).not.toMatch(/SYNTHETIC|Foreign|Never opened/);
  // The next call adds to the same log.
  await controller.start('grant');
  controller.end('Microphone disconnected. Start again.');
  expect(controller.activityLog.store.getState().lines.slice(-2).map(line => [line.kind, line.text]))
    .toEqual([['call', 'Voice call started'], ['problem', 'Voice call ended · Microphone disconnected. Start again.']]);
});

it('notes the step cap once instead of listing steps it does not keep', async () => {
  const controller = new CallController(() => true, async () => 'chat', async () => ({ dispose() {} }), () => 'id', new TranscriptLog(false), false);
  await controller.start('grant');
  const sink = controller['workSink'](controller['text']!, 'id');
  sink.workStart('r');
  for (let index = 0; index < 55; index++) sink.workStep('r', 'tool', `s${index}`, 'start');
  const lines = controller.activityLog.store.getState().lines;
  expect(lines.filter(line => line.kind === 'step')).toHaveLength(50);
  expect(lines.filter(line => line.text.startsWith('More than 50 steps'))).toHaveLength(1);
  controller.end();
});
