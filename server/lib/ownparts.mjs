// The parts of souldew's own randomizer for Boundless Black 2 (server/lib/ownrando.mjs has the starters): the wild
// Pokémon, the trainers' teams, the static encounters (legendaries …), the in-game trades. Every part is switched on or
// off by itself and has a random generator of its own (seed + part), so a part that is switched off never changes
// what another part picks.
//
// All the data is edited IN PLACE (a species number is replaced by another one, nothing grows or moves): the game
// file keeps its size and no address in it can run over. The species are the hack's own numbers (1,085 of them,
// shared/live/romspecies.mjs gen5Species); `choices` is what ownrando's starterChoices() gives: each Pokémon once,
// as { id (the hack's number), dex, name }.
//
// Where the data is (measured in Boundless Black 2 v1.0.8, English and French – the layout of Black 2):
//   wild Pokémon   a/1/2/7: one block of 232 bytes per area (4 of them, one per season, in the 928-byte entries):
//                   7 rates, then 12 grass + 12 double-grass + 12 special-grass + 5 surf + 5 special-surf + 5 fishing +
//                   5 special-fishing slots of { u16 species | form << 11, min level, max level }
//   trainers       a/0/9/1: 20 bytes per trainer (flags at 0, Pokémon count at 3); a/0/9/2: their Pokémon, 8 bytes
//                   each (+2 with an item, +8 with moves): { ai, ability/gender, u16 level, u16 species, u16 form }
//   statics        the scripts (a/0/5/6): command 0x00AB starts a wild battle { u16 species, u16 form, u16 level … },
//                   followed by the command 0x00AC that runs it – the battle of a legendary
//   trades         a/1/3/3: 40 bytes per trade, the Pokémon the player gets in its first 4 bytes

import { createHash } from 'node:crypto';
import { listNdsFiles, parseNarc, ndsFile } from '../../shared/nds.mjs';

export const OWN_PARTS = ['starters', 'wild', 'trainers', 'statics', 'gifts', 'trades'];
/** What the wizard starts with: everything the game has a place for. */
export const DEFAULT_PARTS = { starters: true, wild: true, trainers: true, statics: true, gifts: true, trades: true };

/** The parts a request names, as { part: boolean } – anything not named is off. */
export function cleanParts(parts) {
  const out = {};
  for (const p of OWN_PARTS) out[p] = !!(parts && parts[p]);
  return out;
}

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
const put16 = (d, o, v) => { d[o] = v & 0xff; d[o + 1] = (v >> 8) & 0xff; };
const put32 = (d, o, v) => { put16(d, o, v & 0xffff); put16(d, o + 2, v >>> 16); };

/** mulberry32 over a hash of the part and the seed. */
export function rngFor(part, seed) {
  let a = createHash('sha256').update(`${part}:${seed}`).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const narcOf = (rom, path, files) => {
  const n = ndsFile(rom, path, files);
  return n ? parseNarc(n) : null;
};

// ---------------------------------------------------------------- wild Pokémon

const WILD_BLOCK = 232;
// [offset, slots] of the seven kinds of encounter in a block
const WILD_GROUPS = [[8, 12], [56, 12], [104, 12], [152, 5], [172, 5], [192, 5], [212, 5]];

/** Every slot of the wild data: [file bytes, offset, the area it belongs to]. */
function* wildSlots(narc) {
  for (let i = 0; i < narc.length; i++) {
    const e = narc[i];
    if (e.length % WILD_BLOCK) continue;
    for (let base = 0; base < e.length; base += WILD_BLOCK) {
      for (const [off, n] of WILD_GROUPS) for (let k = 0; k < n; k++) yield [e, base + off + k * 4, `${i}:${base}`];
    }
  }
}

/**
 * The wild Pokémon: every species of an area is replaced by another one, the same one for all of its slots there (so
 * an area keeps the number of different Pokémon it had); levels, rates and the places stay. → the number of slots.
 */
export function randomizeWild(rom, choices, seed, max) {
  const files = listNdsFiles(rom);
  const narc = narcOf(rom, 'a/1/2/7', files);
  if (!narc) return { slots: 0 };
  const next = rngFor('wild', seed);
  let slots = 0;
  let area = null;
  let map = null;
  for (const [e, o, key] of wildSlots(narc)) {
    if (key !== area) { area = key; map = new Map(); }
    const sp = u16(e, o) & 0x7ff;
    if (!sp || sp > max) continue;
    if (!map.has(sp)) map.set(sp, choices[Math.floor(next() * choices.length)].id);
    put16(e, o, map.get(sp)); // (form 0)
    slots++;
  }
  return { slots };
}

/** How many wild slots the game has (what the wizard says). */
export function countWild(rom, max) {
  const narc = narcOf(rom, 'a/1/2/7', listNdsFiles(rom));
  let n = 0;
  if (narc) for (const [e, o] of wildSlots(narc)) { const sp = u16(e, o) & 0x7ff; if (sp && sp <= max) n++; }
  return n;
}

// ---------------------------------------------------------------- trainers

/** Each trainer's Pokémon: [bytes, offset]. A trainer whose data isn't built as expected is left out. */
function* trainerMons(rom, files) {
  const data = narcOf(rom, 'a/0/9/1', files);
  const mons = narcOf(rom, 'a/0/9/2', files);
  if (!data || !mons) return;
  for (let i = 0; i < data.length; i++) {
    const d = data[i];
    const p = mons[i];
    if (d.length !== 20 || !p) continue;
    const n = d[3];
    const size = 8 + (d[0] & 2 ? 2 : 0) + (d[0] & 1 ? 8 : 0);
    if (!n || n > 6 || p.length !== n * size) continue;
    for (let k = 0; k < n; k++) yield [p, k * size, i, d[0], size];
  }
}

/**
 * What a species of the hack knows at a level, as the game itself picks it for a trainer's Pokémon: the last four moves
 * of its level-up list up to that level (a/0/1/8, one list per species: { u16 move, u16 level } until 0xFFFF).
 */
export function movesAt(learnset, level) {
  const known = [];
  if (learnset) {
    for (let o = 0; o + 4 <= learnset.length; o += 4) {
      const mv = u16(learnset, o);
      const lv = u16(learnset, o + 2);
      if (mv === 0xffff || lv === 0xffff) break;
      if (lv <= level && mv && !known.includes(mv)) known.push(mv);
    }
  }
  const four = known.slice(-4);
  while (four.length < 4) four.push(0);
  return four;
}

/**
 * The ability slot of a trainer's Pokémon (the high nibble of its second byte: 0 = the game's pick, 1 / 2 = the
 * species' first / second ability, 3 = its hidden one) for another species: the slot stays when the new species has an
 * ability there, else the nearest it has. `personal`: the species' data (a/0/1/6: abilities at 0x18, 0x19, 0x1A).
 */
export function abilitySlot(personal, slot) {
  if (!slot || !personal) return 0;
  const [a1, a2, hidden] = [personal[0x18], personal[0x19], personal[0x1a]];
  if (slot === 3 && hidden) return 3;
  if (slot === 2 && a2 && a2 !== a1) return 2;
  return a1 ? 1 : 0;
}

/**
 * The trainers' teams: every Pokémon of every trainer is another one. Its level and held item stay; what depends
 * on the species is written new: the moves a trainer sets by hand are the new species' own (what the game would give it
 * at that level), the ability slot is one the new species has, and the gender is left to the game (a species may have
 * only one).
 */
export function randomizeTrainers(rom, choices, seed, max) {
  const next = rngFor('trainers', seed);
  const files = listNdsFiles(rom);
  const personal = narcOf(rom, 'a/0/1/6', files);
  const learnsets = narcOf(rom, 'a/0/1/8', files);
  const seen = new Set();
  let mons = 0;
  let moves = 0;
  for (const [p, o, i, flags, size] of trainerMons(rom, files)) {
    const sp = u16(p, o + 4) & 0x7ff;
    if (!sp || sp > max) continue;
    const id = choices[Math.floor(next() * choices.length)].id;
    put16(p, o + 4, id);
    put16(p, o + 6, 0); // (form 0)
    p[o + 1] = abilitySlot(personal?.[id], p[o + 1] >> 4) << 4; // (the low nibble – gender – to the game)
    if (flags & 1) {
      const mv = movesAt(learnsets?.[id], u16(p, o + 2));
      const at = o + size - 8; // (the moves close the Pokémon's data)
      mv.forEach((m, k) => put16(p, at + k * 2, m));
      moves++;
    }
    mons++;
    seen.add(i);
  }
  return { trainers: seen.size, mons, moves };
}

export function countTrainers(rom, max) {
  let mons = 0;
  for (const [p, o] of trainerMons(rom, listNdsFiles(rom))) { const sp = u16(p, o + 4) & 0x7ff; if (sp && sp <= max) mons++; }
  return mons;
}

// ---------------------------------------------------------------- static encounters

/** The offsets of the wild battles of the scripts: { file, o } – command 0xAB with a species, a form of 0 and a level, the battle itself (0xAC) right behind. */
export function findStatics(scripts, max) {
  const out = [];
  scripts.forEach((d, file) => {
    for (let o = 0; o + 14 <= d.length; o++) {
      if (d[o] !== 0xab || d[o + 1] !== 0) continue;
      const sp = u16(d, o + 2);
      const lv = u16(d, o + 6);
      if (sp < 1 || sp > max || u16(d, o + 4) !== 0 || lv < 1 || lv > 100) continue;
      if (d[o + 11] === 0xac && d[o + 12] === 0) out.push({ file, o, sp });
    }
  });
  return out;
}

/**
 * The static encounters (legendaries, the Pokémon of the story's battles): each Pokémon is replaced by another one – the
 * same one wherever the game has it, so a legendary the story meets twice is still the same Pokémon. → how many battles.
 */
export function randomizeStatics(scripts, choices, seed, max) {
  const hits = findStatics(scripts, max);
  const next = rngFor('statics', seed);
  const map = new Map();
  for (const h of hits) {
    if (!map.has(h.sp)) map.set(h.sp, choices[Math.floor(next() * choices.length)].id);
    put16(scripts[h.file], h.o + 2, map.get(h.sp));
  }
  return { battles: hits.length, pokemon: map.size, changes: [...map].map(([from, to]) => ({ from, to })) };
}

// ---------------------------------------------------------------- in-game trades

const TRADE_SIZE = 40;

function tradesOf(rom, files) {
  const narc = narcOf(rom, 'a/1/3/3', files);
  if (!narc || narc.length < 1 || narc.length > 16 || !narc.every((e) => e.length === TRADE_SIZE)) return [];
  return narc.filter((e) => { const sp = u32(e, 0); return sp > 0 && sp < 1100; });
}

/** The Pokémon the player gets from the game's NPC trades. */
export function randomizeTrades(rom, choices, seed, max) {
  const next = rngFor('trades', seed);
  const t = tradesOf(rom, listNdsFiles(rom));
  for (const e of t) if (u32(e, 0) <= max) put32(e, 0, choices[Math.floor(next() * choices.length)].id);
  return { trades: t.length };
}

export const countTrades = (rom) => tradesOf(rom, listNdsFiles(rom)).length;
