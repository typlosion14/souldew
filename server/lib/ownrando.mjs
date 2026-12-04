// A randomizer of our own for the ROM hacks Universal Pokémon Randomizer ZX refuses to load (it names the games it
// knows by their header: Boundless Black 2's game code IMWE is none of them, so nothing can be randomized there).
//
// Boundless Black 2: the starters – three Pokémon picked from all the Pokémon the hack has (Gen 1–9, in the hack's own
// numbering past #649: shared/live/romspecies.mjs gen5Species). Black 2's new game gives them from one script (a/0/5/6,
// file 854 in the retail game): each of the three choices sets the species three times in a row
//   EF 01 | 57 00 01 | EF 01 | 57 00 02 | EF 01      (Snivy 495 = 0x01EF; the bytes between are script commands)
// where UPR writes its starters (StarterOffsets1–3). The hack moved them 12 bytes on, so they're found by that pattern
// and not by UPR's fixed offsets – which is also why UPR itself can't do it.
//
// The text of the choice – "The Grass-type Pokémon" and the name under it (story text a/0/0/3 file 169, entries 37, 36
// and 35 for the first, second and third ball, as UPR has it) – is written new, in the game's language: its type and its
// name. The text is rewritten IN PLACE and never longer than the text it replaces (server/lib/gen5edit.mjs): the game
// file keeps its size and nothing in it moves, so no address in the game can run over. A name that doesn't fit the
// room the old text had is written shorter (the type alone, or the name alone) – the species are what counts.
//
// The three Poké Balls' pictures and the starters' cries (UPR patches those too, from files whose layout the hack
// changed) stay the original ones.

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listNdsFiles, parseNarc, ndsFile } from '../../shared/nds.mjs';
import { gen5Species } from '../../shared/live/romspecies.mjs';
import { decodeMessages, patchMessages } from './gen5edit.mjs';
import { cleanParts, randomizeWild, randomizeTrainers, randomizeStatics, randomizeTrades, findStatics, countWild, countTrainers, countTrades } from './ownparts.mjs';

export const OWN_STARTERS = 'starters';

const SHARED = fileURLToPath(new URL('../../shared/', import.meta.url));
const SCRIPTS = 'a/0/5/6';
const ORIGINAL = [495, 498, 501]; // Snivy, Tepig, Oshawott – what the retail game and the hack give

/** The own randomizer a game's header calls for: 'starters' for Boundless Black 2 (English and French), else null. */
export function ownRandomizerOf(header) {
  const code = String(header?.code || '').toUpperCase();
  const title = String(header?.title || '').trim().toUpperCase();
  return /^IMW[A-Z]$/.test(code) && title === 'POKEMON B2' ? OWN_STARTERS : null;
}

let TABLES = null;
function tables(sharedDir = SHARED) {
  if (!TABLES) {
    const api = JSON.parse(readFileSync(join(sharedDir, 'data', 'pokeapi.json'), 'utf8'));
    TABLES = { dexNames: api.names?.en || [], dexNamesOther: ['de', 'fr', 'es', 'it'].map((l) => api.names?.[l]).filter(Boolean) };
  }
  return TABLES;
}

const u16 = (d, o) => d[o] | (d[o + 1] << 8);

/**
 * Where each of the three starters' species are in the scripts: [file, [offsets × 3]] per starter, all in one script.
 * Throws when the script isn't the one expected (another version of the hack, a ROM already randomized).
 */
export function findStarterOffsets(scripts) {
  const found = [];
  for (const sp of ORIGINAL) {
    const lo = sp & 0xff;
    const hi = sp >> 8;
    const hits = [];
    scripts.forEach((d, file) => {
      for (let o = 0; o + 12 <= d.length; o++) {
        if (d[o] === lo && d[o + 1] === hi && d[o + 2] === 0x57 && d[o + 3] === 0 && d[o + 4] === 1
          && u16(d, o + 5) === sp && d[o + 7] === 0x57 && d[o + 8] === 0 && d[o + 9] === 2 && u16(d, o + 10) === sp) hits.push({ file, o });
      }
    });
    if (hits.length !== 1) throw new Error(`starter ${sp}: ${hits.length} places in the scripts`);
    found.push(hits[0]);
  }
  if (new Set(found.map((h) => h.file)).size !== 1) throw new Error('the starters are in different scripts');
  return { file: found[0].file, offsets: found.map((h) => [h.o, h.o + 5, h.o + 10]) };
}

/** The Pokémon the starters are picked from: each one once, as the hack's own species number → its National Dex number. */
export function starterChoices(rom, t = tables()) {
  const sp = gen5Species(rom, t);
  if (!sp?.map) throw new Error('the hack’s species table couldn’t be read');
  const seen = new Set();
  const out = [];
  for (let i = 1; i < sp.map.length; i++) {
    const dex = sp.map[i];
    if (dex > 0 && !seen.has(dex)) {
      seen.add(dex);
      out.push({ id: i, dex, name: t.dexNames[dex] || `#${dex}` });
    }
  }
  return out;
}

/** The highest species number of the hack's own table (the Pokémon the data can hold). */
function speciesMax(rom, t = tables()) {
  const sp = gen5Species(rom, t);
  if (!sp?.map) throw new Error('the hack’s species table couldn’t be read');
  return sp.map.length - 1;
}

/** mulberry32 over a hash of the seed – the same seed always picks the same Pokémon. */
function rng(seed) {
  let a = createHash('sha256').update(`starters:${seed}`).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Three different Pokémon of `choices` for this seed. */
export function pickStarters(choices, seed) {
  if (choices.length < 3) throw new Error('fewer than three Pokémon to pick from');
  const next = rng(seed);
  const pool = choices.slice();
  const out = [];
  for (let k = 0; k < 3; k++) out.push(pool.splice(Math.floor(next() * pool.length), 1)[0]);
  return out;
}

const TEXT_FILE = 169; // story text (a/0/0/3): the starters' choice
const TYPE_NAMES = 398; // a/0/0/2: "Normal", "Fighting" … by type number
const SPECIES_NAMES = 90; // a/0/0/2
const ORIGINAL_TYPES = [11, 9, 10]; // Grass, Fire, Water – the types the three texts name now
const plain = (cs) => cs.slice(0, cs.indexOf(0xffff) < 0 ? cs.length : cs.indexOf(0xffff));
const find = (hay, needle) => {
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((c, k) => hay[i + k] === c)) return i;
  return -1;
};

/**
 * The text of one ball: the old string with its type replaced, or – when that is longer than the old string – the
 * type alone, or the name alone. null when nothing fits (the string is then left as it is).
 */
export function starterString(old, oldType, newType, name) {
  const TAG = [0xf000, 0xbd02, 0x0000];
  const NAME = [0xf000, 0x0101, 1, 1];
  const nameAt = find(old, NAME);
  const typeAt = oldType ? find(old, oldType) : -1;
  if (old.slice(0, 3).join() !== TAG.join() || nameAt < 0 || typeAt < 0 || !newType?.length || !name?.length) return null;
  const lineEnd = old.lastIndexOf(0xfffe, nameAt); // the line break before the name's line
  if (lineEnd < 0) return null;
  const candidates = [
    [...old.slice(0, typeAt), ...newType, ...old.slice(typeAt + oldType.length, nameAt), ...name, ...old.slice(nameAt + NAME.length)], // "The Water-type Pokémon" / name
    [...TAG, ...newType, ...old.slice(lineEnd, nameAt), ...name, ...old.slice(nameAt + NAME.length)], // "Water" / name
    [...TAG, ...name, ...old.slice(nameAt + NAME.length)], // name only
  ];
  return candidates.find((c) => c.length <= old.length) || null;
}

/**
 * Writes the three starters' type and name into the choice's text, in place. `starters`: [{ id }] by ball. → how many
 * balls got the new text (0–3); a text that isn't built as expected is left alone (the species are what counts).
 */
function writeStarterText(rom, starters) {
  const files = listNdsFiles(rom);
  const text = parseNarc(ndsFile(rom, 'a/0/0/3', files));
  const sys = parseNarc(ndsFile(rom, 'a/0/0/2', files));
  const personal = parseNarc(ndsFile(rom, 'a/0/1/6', files));
  const msgs = decodeMessages(text[TEXT_FILE]);
  const typeNames = decodeMessages(sys[TYPE_NAMES]).map(plain);
  const speciesNames = decodeMessages(sys[SPECIES_NAMES]).map(plain);
  const edits = new Map();
  for (let k = 0; k < 3; k++) {
    const at = 37 - k;
    const next = starterString(msgs[at], typeNames[ORIGINAL_TYPES[k]], typeNames[personal[starters[k].id]?.[6]], speciesNames[starters[k].id]);
    if (next) edits.set(at, next);
  }
  // (the file keeps its size: a text that would grow is refused – patchMessages throws before touching anything)
  patchMessages(text[TEXT_FILE], edits);
  return edits.size;
}

function open(path) {
  const buf = readFileSync(path);
  const rom = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const files = listNdsFiles(rom);
  const narc = ndsFile(rom, SCRIPTS, files);
  if (!narc) throw new Error('no script archive');
  return { buf, rom, scripts: parseNarc(narc) };
}

/**
 * What the new-run wizard shows for a game with an own randomizer: { own, generation, pokemonCount } – or null when the
 * game's data isn't what the randomizer needs (it then says "can't be randomized" as for any other game). Never throws.
 */
export function inspectOwn(path, header) {
  try {
    const kind = ownRandomizerOf(header);
    if (!kind) return null;
    const { rom, scripts } = open(path);
    findStarterOffsets(scripts);
    const max = speciesMax(rom);
    // (what each part of the randomizer finds in this game – a part that finds nothing is greyed out in the wizard)
    const found = { starters: 3, wild: countWild(rom, max), trainers: countTrainers(rom, max), statics: findStatics(scripts, max).length, gifts: 0, trades: countTrades(rom) };
    return { own: kind, generation: 5, pokemonCount: starterChoices(rom).length, parts: found };
  } catch {
    return null;
  }
}

/**
 * Writes `outPath`: the game at `inPath` with the three starters picked from `seed`. → { starters: [{ id, dex, name }],
 * choices } – the picks and how many Pokémon they were picked from. Throws when the script isn't the expected one.
 */
export function randomizeOwn(inPath, outPath, seed, { kind = OWN_STARTERS, parts = { starters: true } } = {}) {
  if (kind !== OWN_STARTERS) throw new Error(`unknown randomizer ${kind}`);
  const on = cleanParts(parts);
  const { buf, rom, scripts } = open(inPath);
  const choices = starterChoices(rom);
  const max = speciesMax(rom);
  const res = { choices: choices.length, parts: on, starters: [], text: 0 };
  if (on.starters) {
    const at = findStarterOffsets(scripts);
    const starters = pickStarters(choices, seed);
    const file = scripts[at.file];
    starters.forEach((s, k) => {
      for (const o of at.offsets[k]) {
        file[o] = s.id & 0xff;
        file[o + 1] = s.id >> 8;
      }
    });
    res.starters = starters;
    try {
      res.text = writeStarterText(rom, starters);
    } catch {
      res.text = 0;
    }
  }
  if (on.wild) res.wild = randomizeWild(rom, choices, seed, max);
  if (on.trainers) res.trainerTeams = randomizeTrainers(rom, choices, seed, max);
  if (on.statics) res.statics = randomizeStatics(scripts, choices, seed, max);
  if (on.trades) res.trades = randomizeTrades(rom, choices, seed, max);
  // (gifts: the scripts of this game don't give their gifts through a command that can be told from the others yet)
  writeFileSync(outPath, buf);
  return res;
}

/** The spoiler log of a run's game (written next to it like UPR's). */
export function ownLog(name, seed, res) {
  const on = res.parts || { starters: true };
  const lines = [`souldew randomizer – ${name} (seed ${seed})`, ''];
  const yes = (p) => (on[p] ? 'randomized' : 'as in the game');
  lines.push(`Starters: ${yes('starters')}`, `Wild Pokémon: ${yes('wild')}`, `Trainers: ${yes('trainers')}`, `Static encounters: ${yes('statics')}`,
    `Gifts: ${on.gifts ? 'not found in this game – as in the game' : yes('gifts')}`, `In-game trades: ${yes('trades')}`, '');
  if (res.starters?.length) {
    lines.push(`Starters (picked from ${res.choices} Pokémon):`);
    res.starters.forEach((s, k) => lines.push(`  Ball ${k + 1} (was ${['Snivy', 'Tepig', 'Oshawott'][k]}): ${s.name}`));
    lines.push(res.text
      ? 'The choice’s text names the new Pokémon; the Poké Balls’ pictures and the cries stay the original ones.'
      : 'The choice’s text, the Poké Balls’ pictures and the cries stay the original ones.', '');
  }
  if (res.wild) lines.push(`Wild Pokémon: ${res.wild.slots} encounter slots (levels, rates and places stay).`);
  if (res.trainerTeams) lines.push(`Trainers: ${res.trainerTeams.mons} Pokémon of ${res.trainerTeams.trainers} trainers (levels stay; ${res.trainerTeams.moves} with the new species’ own moves, abilities by species).`);
  if (res.statics) lines.push(`Static encounters: ${res.statics.battles} battles, ${res.statics.pokemon} different Pokémon.`);
  if (res.trades) lines.push(`In-game trades: ${res.trades.trades}.`);
  lines.push('');
  return lines.join('\n');
}
