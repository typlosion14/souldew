// The parts of Boundless Black 2's own randomizer: each one on its own, deterministic, nothing but species changes.
// Runs on the user's ROM only when it's there (the file isn't part of the repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectOwn, randomizeOwn, ownLog } from '../server/lib/ownrando.mjs';
import { cleanParts, rngFor, DEFAULT_PARTS, OWN_PARTS, movesAt, abilitySlot } from '../server/lib/ownparts.mjs';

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

test('a trainer Pokémon of another species knows that species’ moves and has an ability it has', () => {
  // a learnset: Tackle 1, Leer 4, Vine Whip 7, Growth 10, Razor Leaf 13
  const ls = new Uint8Array([33, 0, 1, 0, 43, 0, 4, 0, 22, 0, 7, 0, 74, 0, 10, 0, 75, 0, 13, 0, 0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual(movesAt(ls, 9), [33, 43, 22, 0], 'what it knows at level 9, the rest empty');
  assert.deepEqual(movesAt(ls, 50), [43, 22, 74, 75], 'the last four');
  assert.deepEqual(movesAt(null, 5), [0, 0, 0, 0]);
  const pers = new Uint8Array(76);
  pers[0x18] = 65; pers[0x19] = 65; pers[0x1a] = 126; // one ability twice, and a hidden one
  assert.equal(abilitySlot(pers, 0), 0, 'the game’s pick stays');
  assert.equal(abilitySlot(pers, 1), 1);
  assert.equal(abilitySlot(pers, 2), 1, 'no second ability: the first');
  assert.equal(abilitySlot(pers, 3), 3);
  pers[0x1a] = 0;
  assert.equal(abilitySlot(pers, 3), 1, 'no hidden ability: the first');
});

test('Boundless Black 2: the trainers’ moves and abilities follow the new species', { skip: !fs.existsSync(ROM) }, async () => {
  const { listNdsFiles, parseNarc, ndsFile } = await import('../shared/nds.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ownparts-'));
  try {
    const out = path.join(dir, 't.nds');
    const res = randomizeOwn(ROM, out, '99', { parts: { trainers: true } });
    assert.ok(res.trainerTeams.moves > 100);
    const buf = fs.readFileSync(out);
    const rom = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
    const files = listNdsFiles(rom);
    const g = (p) => parseNarc(ndsFile(rom, p, files));
    const [td, tp, pers, ls] = [g('a/0/9/1'), g('a/0/9/2'), g('a/0/1/6'), g('a/0/1/8')];
    let checked = 0;
    for (let i = 0; i < td.length && checked < 400; i++) {
      const d = td[i];
      const size = 8 + (d[0] & 2 ? 2 : 0) + (d[0] & 1 ? 8 : 0);
      if (d.length !== 20 || !d[3] || tp[i].length !== d[3] * size) continue;
      for (let k = 0; k < d[3]; k++) {
        const o = k * size;
        const p = tp[i];
        const sp = p[o + 4] | (p[o + 5] << 8);
        const slot = p[o + 1] >> 4;
        if (slot) assert.ok(pers[sp][0x17 + slot] > 0, `trainer ${i}: an ability the species has`);
        assert.equal(p[o + 1] & 15, 0, 'gender to the game');
        if (d[0] & 1) {
          const want = movesAt(ls[sp], p[o + 2] | (p[o + 3] << 8));
          assert.deepEqual([0, 1, 2, 3].map((m) => p[o + size - 8 + m * 2] | (p[o + size - 7 + m * 2] << 8)), want, `trainer ${i}: its own moves`);
        }
        checked++;
      }
    }
    assert.ok(checked >= 400);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
