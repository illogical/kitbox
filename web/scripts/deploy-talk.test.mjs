import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { activateRelease, stageSnapshot } from './deploy-talk.mjs';

test('stages a fresh client into an existing private release directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitbox-talk-stage-'));
  const dist = join(root, 'dist');
  const release = join(root, 'release');
  const candidate = join(release, 'client');
  const bytes = 'test index';
  const digest = createHash('sha256').update(JSON.stringify(['index.html', bytes.length])).update(bytes).digest('hex');
  await mkdir(dist);
  await mkdir(release, { mode: 0o700 });
  await writeFile(join(dist, 'index.html'), bytes);
  try {
    assert.equal(await stageSnapshot(dist, release, digest), candidate);
    assert.equal(await readFile(join(candidate, 'index.html'), 'utf8'), bytes);
    assert.equal(await stageSnapshot(dist, release, digest), candidate);
    await writeFile(join(candidate, 'index.html'), 'unexpected');
    await assert.rejects(stageSnapshot(dist, release, digest), /do not match/);
    assert.equal(await readFile(join(candidate, 'index.html'), 'utf8'), 'unexpected');
  } finally {
    await unlink(join(dist, 'index.html'));
    await unlink(join(candidate, 'index.html')).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(candidate).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(release);
    await rmdir(dist);
    await rmdir(root);
  }
});

function fixture(...failures) {
  const steps = [];
  let assets = 'previous';
  let served = 'previous';
  return {
    steps,
    select: async () => { steps.push('select'); assets = 'candidate'; },
    restart: async () => {
      steps.push(`restart:${assets}`);
      if (failures.includes(`restart:${assets}`)) throw new Error('restart failed');
      served = assets;
    },
    verify: async selected => {
      steps.push(`verify:${selected}`);
      assert.equal(served, selected);
      if (failures.includes(`verify:${selected}`)) throw new Error(`bad ${selected} readback`);
    },
    restore: async () => { steps.push('restore'); assets = 'previous'; },
  };
}

test('only selects, restarts and verifies the new release on success', async () => {
  const release = fixture();
  await activateRelease(release);
  assert.deepEqual(release.steps, ['select', 'restart:candidate', 'verify:candidate']);
});

test('restores and verifies the previous release when candidate readback fails', async () => {
  const release = fixture('verify:candidate');
  await assert.rejects(activateRelease(release), /bad candidate readback.*Previous release restored and verified/);
  assert.deepEqual(release.steps, ['select', 'restart:candidate', 'verify:candidate', 'restore', 'restart:previous', 'verify:previous']);
});

test('reports both a failed restart and an unverified rollback', async () => {
  const release = fixture('restart:candidate', 'verify:previous');
  await assert.rejects(activateRelease(release), /restart failed.*Rollback could not be verified: bad previous readback/);
  assert.deepEqual(release.steps, ['select', 'restart:candidate', 'restore', 'restart:previous', 'verify:previous']);
});
