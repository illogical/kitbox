import { describe, expect, it, vi } from 'vitest';
import { CallController } from './call';
import type { SyntheticInput } from './call';
import type { ClientMessage } from '@kitbox/shared';

function setup(permission: () => Promise<SyntheticInput>) {
  const sent: ClientMessage[] = [];
  let sequence = 0;
  const controller = new CallController(message => { sent.push(message); return true; }, permission, () => `${++sequence}`);
  return { controller, sent };
}

describe('simulated call lifecycle', () => {
  it('disposes a late grant after end and does not start a call', async () => {
    let grant!: (input: SyntheticInput) => void;
    const { controller, sent } = setup(() => new Promise(resolve => { grant = resolve; }));
    const dispose = vi.fn();
    const starting = controller.start('fixture-1', 'late');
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
    await Promise.all([controller.start('fixture-1', 'deny'), controller.start('fixture-2', 'deny')]);
    expect(permission).toHaveBeenCalledOnce();
    expect(sent.some(message => message.type === 'start')).toBe(false);
    expect(controller.state.getState().error).toContain('denied');
  });
  it('disposes input on control loss and ignores stale result after restart', async () => {
    const dispose = vi.fn();
    const { controller } = setup(async () => ({ dispose }));
    await controller.start('fixture-1', 'grant');
    controller.receive({ type: 'phase', callId: '1', phase: 'listening' });
    controller.delegate();
    controller.disconnect();
    expect(dispose).toHaveBeenCalledOnce();
    await controller.start('fixture-2', 'grant');
    controller.receive({ type: 'result', callId: '1', requestId: '2', text: 'late' });
    expect(controller.state.getState().result).toBe('');
    controller.end();
  });
  it('releases synthetic input on quota refusal', async () => {
    const dispose = vi.fn();
    const { controller } = setup(async () => ({ dispose }));
    await controller.start('fixture-1', 'grant', true);
    controller.receive({ type: 'error', callId: '1', code: 'quota' });
    expect(dispose).toHaveBeenCalledOnce();
    expect(controller.state.getState()).toMatchObject({ phase: 'idle', input: false, error: expect.stringContaining('quota') });
  });
});
