// The own randomizer for Boundless Black 2's starters (server/lib/ownrando.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ownRandomizerOf, findStarterOffsets, pickStarters, randomizeOwn, inspectOwn, ownLog, starterString } from '../server/lib/ownrando.mjs';
import { decodeMessages, patchMessages, charsOf } from '../server/lib/gen5edit.mjs';
import { listNdsFiles, parseNarc, ndsFile, ndsHeader } from '../shared/nds.mjs';

const ROM_EN = process.env.BOUNDLESS_B2_ROM || 'D:/Dev/souldew/library/boundless-black-2-v1.0.8.nds';
const ROM_FR = process.env.BOUNDLESS_B2_ROM_FR || 'D:/Dev/souldew/library/Pokemon Boundless Black 2 FR.nds';

// a script like the hack's: filler, then each starter's three species with the commands between them
function script(pad = 12) {
  const out = [...new Array(pad).fill(0xaa)];
  for (const sp of [495, 498, 501]) out.push(0x28, 0x00, 0x25, 0x80, sp & 0xff, sp >> 8, 0x57, 0x00, 0x01, sp & 0xff, sp >> 8, 0x57, 0x00, 0x02, sp & 0xff, sp >> 8, 0x1e, 0x00, 0x51, 0x00);
  // (the same species in a battle: one `57 00 02` only – not a starter)
  out.push(0x57, 0x00, 0x02, 495 & 0xff, 495 >> 8, 0x1e, 0x00);
  return Uint8Array.from(out);
}

test('only Boundless Black 2 (English and French header) has an own randomizer', () => {
  assert.equal(ownRandomizerOf({ code: 'IMWE', title: 'POKEMON B2' }), 'starters');
  assert.equal(ownRandomizerOf({ code: 'IMWF', title: 'POKEMON B2' }), 'starters');
  assert.equal(ownRandomizerOf({ code: 'IREO', title: 'POKEMON B2' }), null, 'Black 2 itself is UPR\'s');
  assert.equal(ownRandomizerOf({ code: 'IMWE', title: 'POKEMON W2' }), null);
  assert.equal(ownRandomizerOf(null), null);
});

test('the starters are found by their bytes – wherever the script put them', () => {
  for (const pad of [0, 12, 300]) {
    const at = findStarterOffsets([new Uint8Array(4), script(pad), new Uint8Array(9)]);
    assert.equal(at.file, 1);
    assert.deepEqual(at.offsets.map((o) => o[1] - o[0]), [5, 5, 5]);
    assert.equal(at.offsets[0][0], pad + 4, `pad ${pad}`);
  }
});

test('a script that isn\'t the expected one is refused, not guessed at', () => {
  assert.throws(() => findStarterOffsets([new Uint8Array(100)]));
  const s = script();
  assert.throws(() => findStarterOffsets([s, s]), /places|scripts/, 'the same starters in two scripts');
});

test('three different Pokémon, the same for the same seed', () => {
  const choices = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, dex: i + 1, name: `P${i + 1}` }));
  const a = pickStarters(choices, '12345');
  assert.equal(new Set(a.map((s) => s.id)).size, 3);
  assert.deepEqual(pickStarters(choices, '12345'), a);
  assert.notDeepEqual(pickStarters(choices, '12346'), a);
  assert.throws(() => pickStarters(choices.slice(0, 2), '1'));
  // every Pokémon can come up: over many seeds all 50 are picked at least once
  const seen = new Set();
  for (let s = 0; s < 400; s++) for (const p of pickStarters(choices, String(s))) seen.add(p.id);
  assert.equal(seen.size, 50);
});

test('the spoiler log names the three picks', () => {
  const log = ownLog('Lou', '7', { choices: 1025, starters: [{ name: 'Wugtrio' }, { name: 'Hydrapple' }, { name: 'Muk' }] });
  assert.match(log, /Ball 1 \(was Snivy\): Wugtrio/);
  assert.match(log, /1025 Pokémon/);
});

for (const [tag, rom] of [['English', ROM_EN], ['French', ROM_FR]]) {
  test(`Boundless Black 2 (${tag}): the starters and their text are replaced, from all 1,025 Pokémon, deterministic`, { skip: !fs.existsSync(rom) }, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ownrando-'));
    try {
      assert.equal(inspectOwn(rom, { code: 'IMWE', title: 'POKEMON B2' })?.pokemonCount, 1025);
      const out = path.join(dir, 'out.nds');
      const res = randomizeOwn(rom, out, '123456789');
      assert.equal(res.starters.length, 3);
      assert.equal(res.choices, 1025);
      const a = fs.readFileSync(rom);
      const b = fs.readFileSync(out);
      assert.equal(a.length, b.length);
      // nothing moves: same size, same file table, same archive layout; only the scripts' 18 bytes and the text file's bytes differ
      const ra = new Uint8Array(a.buffer, a.byteOffset, a.length);
      const rb = new Uint8Array(b.buffer, b.byteOffset, b.length);
      const fa = ndsHeader(ra).fat; const fb = ndsHeader(rb).fat;
      assert.deepEqual(fb, fa);
      assert.deepEqual(listNdsFiles(rb), listNdsFiles(ra), 'every file is where it was');
      const textFile = listNdsFiles(ra).find((f) => f.path === 'a/0/0/3');
      const scriptFile = listNdsFiles(ra).find((f) => f.path === 'a/0/5/6');
      let outside = 0;
      for (let i = 0; i < a.length; i++) {
        if (a[i] === b[i]) continue;
        const inText = i >= textFile.start && i < textFile.end;
        const inScript = i >= scriptFile.start && i < scriptFile.end;
        if (!inText && !inScript) outside++;
      }
      assert.equal(outside, 0, 'no byte changed outside the scripts and the text archive');
      // the text names the Pokémon the starters are, in the game's language
      const files = listNdsFiles(new Uint8Array(b.buffer, b.byteOffset, b.length));
      const msgs = decodeMessages(parseNarc(ndsFile(new Uint8Array(b.buffer, b.byteOffset, b.length), 'a/0/0/3', files))[169]);
      assert.equal(res.text, 3);
      const plain = (cs) => String.fromCharCode(...cs.filter((c) => c >= 0x20 && c < 0xd800 && c !== 0xf000));
      for (let k = 0; k < 3; k++) assert.ok(plain(msgs[37 - k]).includes(plain(decodeMessages(parseNarc(ndsFile(new Uint8Array(b.buffer, b.byteOffset, b.length), 'a/0/0/2', files))[90])[res.starters[k].id])), `ball ${k + 1}`);
      assert.equal(msgs.length, 135);
      const again = randomizeOwn(rom, path.join(dir, 'again.nds'), '123456789');
      assert.deepEqual(again.starters, res.starters);
      assert.equal(fs.readFileSync(path.join(dir, 'again.nds')).equals(b), true, 'the same file for the same seed');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('a game that isn\'t the hack is no business of the own randomizer', () => {
  assert.equal(inspectOwn(ROM_EN, { code: 'IREO', title: 'POKEMON B2' }), null);
});

const file = (strings) => {
  // a message file as the game has it (one section), built here so the test doesn't depend on the library
  const n = strings.length;
  const sec = 0x10;
  let size = 4 + n * 8 + strings.reduce((t, x) => t + x.length * 2, 0);
  size = (size + 3) & ~3;
  const out = new Uint8Array(sec + size);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 1, true); dv.setUint16(2, n, true); dv.setUint32(4, size, true); dv.setUint32(12, sec, true); dv.setUint32(sec, size, true);
  let pos = 4 + n * 8;
  strings.forEach((str, i) => {
    dv.setUint32(sec + 4 + i * 8, pos, true); dv.setUint16(sec + 8 + i * 8, str.length, true);
    let key = (0x7c89 + 0x2983 * i) & 0xffff;
    str.forEach((c, j) => { dv.setUint16(sec + pos + j * 2, (c ^ key) & 0xffff, true); key = ((key << 3) | (key >> 13)) & 0xffff; });
    pos += str.length * 2;
  });
  return out;
};

test('patchMessages rewrites strings in place: same size, the others untouched, never longer', () => {
  const strings = [charsOf('Hello'), charsOf('Wörld, a longer one'), [0xf000, 0x0101, 1, 1], charsOf('end')].map((x) => [...x, 0xffff]);
  const buf = file(strings);
  assert.deepEqual(decodeMessages(buf), strings);
  const before = buf.length;
  patchMessages(buf, new Map([[1, [...charsOf('Short'), 0xffff]]]));
  assert.equal(buf.length, before);
  const after = decodeMessages(buf);
  assert.deepEqual(after[1], [...charsOf('Short'), 0xffff]);
  for (const i of [0, 2, 3]) assert.deepEqual(after[i], strings[i]);
  // a string that would grow is refused and nothing is written
  const copy = Uint8Array.from(buf);
  assert.throws(() => patchMessages(buf, new Map([[0, [...charsOf('Hello!!'), 0xffff]], [3, [...charsOf('e'), 0xffff]]])), /grow/);
  assert.deepEqual(buf, copy);
  assert.throws(() => patchMessages(buf, new Map([[9, [0xffff]]])), /no string/);
  assert.throws(() => patchMessages(buf, new Map([[3, charsOf('en')]])), /end mark/);
});

test('a ball text never grows: full text, then the type alone, then the name alone', () => {
  const TAG = [0xf000, 0xbd02, 0x0000];
  const old = [...TAG, ...charsOf('The Grass-type Pokémon'), 0xfffe, ...TAG, 0xf000, 0x0101, 1, 1, 0xffff];
  const grass = charsOf('Grass');
  const text = (cs) => String.fromCharCode(...cs.filter((c) => c >= 0x20 && c < 0xd800 && c !== 0xf000)).replace(/ /g, '');
  // fits: the type word is swapped (Water is one letter shorter than Grass), the name is written out
  const fits = starterString(old, grass, charsOf('Fire'), charsOf('Ho-Oh'));
  assert.ok(fits.length <= old.length);
  assert.match(text(fits), /The Fire-type Pokémon/);
  assert.match(text(fits), /Ho-Oh/);
  // a long name: the type alone is what fits
  const longName = starterString(old, grass, charsOf('Fire'), charsOf('Walking Wake'));
  assert.ok(longName.length <= old.length);
  assert.doesNotMatch(text(longName), /Pokémon/);
  assert.match(text(longName), /Walking Wake/);
  // an enormous name: the name alone, or nothing – never longer
  const huge = starterString(old, grass, charsOf('Fire'), charsOf('A'.repeat(40)));
  assert.equal(huge, null);
  const tight = starterString(old, grass, charsOf('Fire'), charsOf('B'.repeat(24)));
  assert.ok(tight === null || tight.length <= old.length);
  // not the text it expects: left alone
  assert.equal(starterString([...charsOf('Nothing'), 0xffff], grass, charsOf('Fire'), charsOf('X')), null);
});
