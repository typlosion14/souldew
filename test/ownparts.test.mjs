// The parts of Boundless Black 2's own randomizer: each one on its own, deterministic, nothing but species changes.
// Runs on the user's ROM only when it's there (the file isn't part of the repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectOwn, randomizeOwn, ownLog } from '../server/lib/ownrando.mjs';
import { cleanParts, rngFor, DEFAULT_PARTS, OWN_PARTS } from '../server/lib/ownparts.mjs';

const ROM = process.env.BOUNDLESS_B2_ROM || 'D:/Dev/souldew/library/boundless-black-2-v1.0.8.nds';
const HEADER = { code: 'IMWE', title: 'POKEMON B2' };

test('the parts: unnamed ones are off, the default has them all', () => {
  assert.deepEqual(cleanParts({ wild: true, nope: true }), { starters: false, wild: true, trainers: false, statics: false, gifts: false, trades: false });
  assert.deepEqual(cleanParts(null), Object.fromEntries(OWN_PARTS.map((p) => [p, false])));
  assert.deepEqual(Object.keys(DEFAULT_PARTS), OWN_PARTS);
});

test('every part has a random generator of its own, the same for the same seed', () => {
  const a = rngFor('wild', '7');
  const b = rngFor('wild', '7');
  assert.equal(a(), b());
  assert.notEqual(rngFor('wild', '7')(), rngFor('trainers', '7')());
});

const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };

test('Boundless Black 2: each part changes the game on its own, deterministic, never its size', { skip: !fs.existsSync(ROM) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ownparts-'));
  try {
    const info = inspectOwn(ROM, HEADER);
    assert.ok(info.parts.wild > 1000 && info.parts.trainers > 1000 && info.parts.statics > 20 && info.parts.trades === 4);
    const orig = fs.readFileSync(ROM);
    const runs = {};
    for (const part of ['starters', 'wild', 'trainers', 'statics', 'trades']) {
      const out = path.join(dir, `${part}.nds`);
      randomizeOwn(ROM, out, '42', { parts: { [part]: true } });
      const got = fs.readFileSync(out);
      assert.equal(got.length, orig.length, part);
      runs[part] = diff(orig, got);
      assert.ok(runs[part] > 0, `${part} changes something`);
    }
    // nothing ticked: the game is the same
    const none = path.join(dir, 'none.nds');
    randomizeOwn(ROM, none, '42', { parts: {} });
    assert.equal(diff(orig, fs.readFileSync(none)), 0);
    // the same seed twice: the same game; another seed: another one
    const a = path.join(dir, 'a.nds');
    const b = path.join(dir, 'b.nds');
    const c = path.join(dir, 'c.nds');
    const parts = { wild: true, trainers: true, statics: true, trades: true };
    const res = randomizeOwn(ROM, a, '42', { parts });
    randomizeOwn(ROM, b, '42', { parts });
    randomizeOwn(ROM, c, '43', { parts });
    assert.equal(diff(fs.readFileSync(a), fs.readFileSync(b)), 0);
    assert.ok(diff(fs.readFileSync(a), fs.readFileSync(c)) > 0);
    assert.match(ownLog('Lou', '42', res), /Wild Pokémon: \d+ encounter slots/);
    assert.match(ownLog('Lou', '42', res), /Starters: as in the game/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
