// A test copy of Boundless Black 2 in which one villager of Aspertia City starts a wild battle instead of talking –
// to see in the real game whether the battle command the randomizer's statics rely on (server/lib/ownparts.mjs
// findStatics: 0x00AB … 0x00AC) does what it is taken for. Never part of a run: it writes a copy, not the library's ROM.
//
//   node scripts/boundless-static-test.mjs <rom.nds> <out.nds> [message=119] [species=643] [level=10]
//
// The villagers' scripts are in a/0/5/6 file 854 (Aspertia City's, with the starters'); each one is
//   2E 00 | A6 00 47 05 | 74 00 3D 00 00 04 <message> 00 00 00 00 | 32 00 3E 00 30 00 2F 00 02 00     (28 bytes)
// – lock, the message, close, unlock, end. The new routine keeps the lock and the unlock around the battle commands of a
// real static (Volcarona's: AB 00 <species> 00 00 <level> 00 00 00 02 | AC 00 | 4B 00 | 39 00) and is 29 bytes: the last
// one (a 0) lands on the first byte of the next villager's routine, a 2E (lock), which then reads 0 – "no command".

import { readFileSync, writeFileSync } from 'node:fs';
import { listNdsFiles, parseNarc, ndsFile } from '../shared/nds.mjs';

const [, , inPath, outPath, msg = '119', species = '643', level = '10'] = process.argv;
if (!inPath || !outPath) throw new Error('usage: boundless-static-test.mjs <rom.nds> <out.nds> [message] [species] [level]');
const buf = readFileSync(inPath);
const rom = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
const file = parseNarc(ndsFile(rom, 'a/0/5/6', listNdsFiles(rom)))[854];

const m = Number(msg);
const old = [0x2e, 0, 0xa6, 0, 0x47, 5, 0x74, 0, 0x3d, 0, 0, 4, m & 0xff, m >> 8, 0, 0, 0, 0, 0x32, 0, 0x3e, 0, 0x30, 0, 0x2f, 0, 2, 0, 0x2e, 0];
const at = [];
for (let o = 0; o + old.length <= file.length; o++) if (old.every((b, i) => file[o + i] === b)) at.push(o);
if (at.length !== 1) throw new Error(`the villager of message ${m}: ${at.length} places`);
const sp = Number(species);
const lv = Number(level);
const code = [0x2e, 0, 0xa6, 0, 0x47, 5, 0xab, 0, sp & 0xff, sp >> 8, 0, 0, lv, 0, 0, 0, 2, 0xac, 0, 0x4b, 0, 0x39, 0, 0x30, 0, 0x2f, 0, 2, 0];
code.forEach((b, i) => { file[at[0] + i] = b; });
file[at[0] + code.length] = file[at[0] + code.length] === 0x2e ? 0 : file[at[0] + code.length];
writeFileSync(outPath, buf);
console.log(`message ${m}: routine at ${at[0]} of file 854 now starts a battle against #${sp} at level ${lv} → ${outPath}`);
