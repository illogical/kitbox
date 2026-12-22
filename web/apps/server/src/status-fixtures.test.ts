import { describe, expect, it } from 'vitest';
import { statusScenarioIds, statusViewSchema } from '@kitbox/shared';
import { easternMidnight, fixtureEpoch, scripts, statusFixture } from './status-fixtures.js';
import { createSimulation } from './simulation.js';

const epoch = Date.UTC(2026, 11, 21, 21, 12); // 4:12 PM Eastern

describe('status fixtures', () => {
  it('cover every scenario, parse at every half second and tier, and carry no coverage wording', () => {
    expect(scripts.map(script => script.id).sort()).toEqual([...statusScenarioIds].sort());
    for (const script of scripts) for (const tier of [0, 1, 2] as const) for (let t = 0; t < script.length; t += .5) {
      const view = statusFixture(script.id, t, tier, epoch);
      expect(statusViewSchema.safeParse(view).success).toBe(true);
      expect(JSON.stringify(view)).not.toMatch(/coverage|limited coverage/i);
    }
  });

  it('withholds what each tier cannot supply', () => {
    const zero = statusFixture('tour', 30, 0, epoch);
    expect(zero.runs).toBeUndefined();
    expect(zero.history).toBeUndefined();
    expect(zero.owner).toBeUndefined();
    expect(zero.seen?.length).toBeGreaterThan(0);
    const one = statusFixture('tour', 30, 1, epoch);
    expect(one.runs?.length).toBeGreaterThan(0);
    expect(one.owner).toBeUndefined();
    expect(one.runs!.every(run => run.title === undefined && run.helpers === undefined)).toBe(true);
    expect(one.history!.every(turn => turn.title === undefined && turn.source === undefined)).toBe(true);
    const two = statusFixture('tour', 30, 2, epoch);
    expect(two.runs!.some(run => run.title && run.helpers)).toBe(true);
    expect(two.owner?.plan?.windows).toHaveLength(2);
  });

  it('uses real step labels with the session feed (tier 2) and category captions below it', () => {
    const view = statusFixture('parallel', 40, 2, epoch);
    expect(view.runs!.find(run => run.source === 'talk')!.steps[0]!.label).toBe('Read calendar');
    expect(view.runs!.some(run => run.source !== 'talk' && run.steps.some(step => !/^(Reading a file|Searching files|Using the web|Running a tool|Editing a file|Using a tool)$/.test(step.label)))).toBe(true);
    for (const run of statusFixture('parallel', 40, 1, epoch).runs!) {
      for (const step of run.steps) expect(step.label).toMatch(/^(Reading a file|Searching files|Using the web|Running a tool|Editing a file|Using a tool)$/);
    }
  });

  it('plays the live feed’s shape with `live`: titles and helpers, no owner channel or context %', () => {
    const view = statusFixture('parallel', 40, 2, epoch, { live: true });
    expect(view.owner).toBeUndefined();
    expect(view.runs!.every(run => run.usage === undefined)).toBe(true);
    expect(view.runs!.some(run => run.title)).toBe(true);
  });

  it('shows the finish cue for under 20 s after the actual completion, then stands by', () => {
    const end = 6 + 1 + 3 + 4 + 3 + 6 + 11 + 5 + 6; // tour run a
    const cue = statusFixture('tour', end + 1, 1, epoch);
    expect(cue.presence.state).toBe('finished');
    expect(cue.cue?.endedAt).toBe(epoch + end * 1000);
    expect(statusFixture('tour', end + 19.5, 1, epoch).presence.state).toBe('finished');
    const after = statusFixture('tour', end + 20, 1, epoch);
    expect(after.presence.state).toBe('quiet');
    expect(after.cue).toBeUndefined();
  });

  it('marks the lost feed unknown and keeps the failure notice', () => {
    const lost = statusFixture('stale', 20, 2, epoch);
    expect(lost.presence).toMatchObject({ state: 'unknown', feed: 'unavailable' });
    expect(lost.runs).toEqual([]);
    expect(statusFixture('failure', 40, 1, epoch).notice?.outcome).toBe('failed');
  });

  it('starts the fixture day at 4:12 PM Eastern', () => {
    expect(fixtureEpoch(epoch + 3_600_000)).toBe(epoch);
    expect(easternMidnight(epoch)).toBe(Date.UTC(2026, 11, 21, 5));
  });
});

describe('status fixture route', () => {
  it('serves fixtures in simulation only, with strict query validation', async () => {
    const app = await createSimulation({ origin: 'http://127.0.0.1:15999' });
    const get = (url: string) => app.inject({ method: 'GET', url, headers: { host: '127.0.0.1:15999' } });
    const ok = await get('/api/status/fixture?scenario=tour&tier=1&at=30');
    expect(ok.statusCode).toBe(200);
    expect(statusViewSchema.parse(ok.json()).runs).toBeDefined();
    expect((await get('/api/status/fixture?scenario=nope')).statusCode).toBe(400);
    expect((await get('/api/status/fixture?scenario=tour&tier=3')).statusCode).toBe(400);
    await app.close();
    const live = await createSimulation({ origin: 'https://kit.example.ts.net', backendHost: '127.0.0.1:15998',
      livePresence: { owner: 'owner@example.com', read: async () => { throw new Error('offline'); } } });
    const refused = await live.inject({ method: 'GET', url: '/api/status/fixture?scenario=tour',
      headers: { host: '127.0.0.1:15998', 'tailscale-user-login': 'owner@example.com' }, remoteAddress: '127.0.0.1' });
    expect(refused.statusCode).toBe(404);
    await live.close();
  });
});
