import { describe, expect, it, vi } from 'vitest';
import { CallController } from './call';
import type { CallInput } from './call';
import type { ClientMessage } from '@kitbox/shared';

function setup(permission: () => Promise<CallInput>) {
  const sent: ClientMessage[] = [];
  let sequence = 0;
  const controller = new CallController(message => { sent.push(message); return true; }, async () => 'fixture-new', permission, () => `${++sequence}`);
  return { controller, sent };
}

describe('simulated call lifecycle', () => {
  it('disposes a late grant after end and does not start a call', async () => {
    let grant!: (input: CallInput) => void;
    const { controller, sent } = setup(() => new Promise(resolve => { grant = resolve; }));
    const dispose = vi.fn();
    const starting = controller.start('late');
    controller.end();
    grant({ dispose });
    await starting;
    expect(dispose).toHaveBeenCalledOnce();
    expect(sent.map(message => message.type)).toEqual(['end']);
    expect(controller.state.getState().phase).toBe('idle');
  });
  it('denies permission without starting and suppresses duplicate start', async () => {
    const permission = vi.fn(async () => { throw Error('denied'); });
    const { controller, sent } = setup(permission);
    await Promise.all([controller.start('deny'), controller.start('deny')]);
    expect(permission).toHaveBeenCalledOnce();
    expect(sent.some(message => message.type === 'start')).toBe(false);
    expect(controller.state.getState().error).toContain('denied');
  });
  it('disposes input on control loss and ignores stale result after restart', async () => {
    const dispose = vi.fn();
    const { controller } = setup(async () => ({ dispose }));
    await controller.start('grant');
    controller.receive({ type: 'phase', callId: '1', phase: 'listening' });
    controller.delegate();
    controller.disconnect();
    expect(dispose).toHaveBeenCalledOnce();
    await controller.start('grant');
    controller.receive({ type: 'result', callId: '1', requestId: '2', text: 'late' });
    expect(controller.state.getState().result).toBe('');
    controller.end();
  });
  it('cancels chat creation and ignores a late response', async () => {
    const pending = Promise.withResolvers<string>();
    const create = vi.fn((_signal: AbortSignal) => pending.promise);
    const send = vi.fn(() => true);
    const controller = new CallController(send, create, async () => ({ dispose() {} }), () => 'call');
    const starting = controller.start('grant');
    await Promise.resolve();
    controller.end();
    expect(create.mock.calls[0]?.[0].aborted).toBe(true);
    pending.resolve('late');
    await starting;
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'end', callId: 'call' });
    expect(controller.state.getState().phase).toBe('idle');
  });
  it('releases synthetic input on quota refusal', async () => {
    const dispose = vi.fn();
    const { controller } = setup(async () => ({ dispose }));
    await controller.start('grant', true);
    controller.receive({ type: 'error', callId: '1', code: 'quota' });
    expect(dispose).toHaveBeenCalledOnce();
    expect(controller.state.getState()).toMatchObject({ phase: 'idle', input: false, error: expect.stringContaining('quota') });
  });
  it('retains the last call milestones on failure and ignores progress from another call', async () => {
    const { controller } = setup(async () => ({ dispose() {} }));
    await controller.start('grant');
    controller.receive({ type: 'live-progress', callId: 'other', stage: 'negotiating' });
    expect(controller.state.getState().diagnostics.connection).toBe('Preparing microphone.');
    controller.receive({ type: 'live-progress', callId: '1', stage: 'creating_chat' });
    controller.receive({ type: 'live-progress', callId: '1', stage: 'request_accepted' });
    controller.receive({ type: 'error', callId: '1', code: 'hermes_unavailable' });
    expect(controller.state.getState()).toMatchObject({
      phase: 'idle',
      error: expect.stringContaining('Hermes'),
      diagnostics: { connection: 'Creating a new Hermes chat.', request: 'Hermes accepted the request.' },
    });
  });
});
