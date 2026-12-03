// Editing a Gen 5 DS game's message files – what a randomizer needs to change a text. Only IN PLACE: the file never
// changes size and nothing is moved, so no address in the game (file table, archive offsets) can run over.

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const rotl3 = (k) => ((k << 3) | (k >> 13)) & 0xffff;
const rotr3 = (k) => ((k >> 3) | (k << 13)) & 0xffff;

/** The key of string `i`'s first character (the game's own: 0x7C89, then 0x2983 more for every string). */
const keyOf = (i) => (0x7c89 + 0x2983 * i) & 0xffff;

/** A message file → its strings as arrays of 16-bit characters (control codes included: 0xF000 tags, 0xFFFE line break, 0xFFFF end). */
export function decodeMessages(buf) {
  if (u16(buf, 0) !== 1) throw new Error('not a one-section message file');
  const n = u16(buf, 2);
  const sec = u32(buf, 12);
  const out = [];
  for (let i = 0; i < n; i++) {
    const e = sec + 4 + i * 8;
    const off = sec + u32(buf, e);
    const len = u16(buf, e + 4);
    if (off + len * 2 > buf.length) throw new Error('a string outside the file');
    const cs = new Array(len);
    let key = u16(buf, off + (len - 1) * 2) ^ 0xffff;
    for (let j = len - 1; j >= 0; j--) {
      cs[j] = u16(buf, off + j * 2) ^ key;
      key = rotr3(key);
    }
    out.push(cs);
  }
  return out;
}

/**
 * Rewrites some strings of a message file IN PLACE – the file keeps its exact size and every other string stays where it
 * is, so nothing around it (the archive it lives in, the game's file table) has to move. `edits`: Map of string number
 * → its new characters (ending in 0xFFFF). A new string longer than the old one is refused (it would run into the next
 * string, and a game whose data runs over may not start). Works on `buf` itself; throws before touching anything.
 */
export function patchMessages(buf, edits) {
  if (u16(buf, 0) !== 1) throw new Error('not a one-section message file');
  const n = u16(buf, 2);
  const sec = u32(buf, 12);
  const todo = [];
  for (const [i, cs] of edits) {
    if (!(i >= 0 && i < n)) throw new Error(`no string ${i}`);
    const e = sec + 4 + i * 8;
    const off = sec + u32(buf, e);
    const len = u16(buf, e + 4);
    if (cs.length > len) throw new Error(`string ${i} would grow from ${len} to ${cs.length} characters`);
    if (cs[cs.length - 1] !== 0xffff) throw new Error(`string ${i} has no end mark`);
    if (off + len * 2 > buf.length) throw new Error('a string outside the file');
    todo.push({ i, e, off, len, cs });
  }
  for (const { i, e, off, len, cs } of todo) {
    buf.fill(0, off, off + len * 2);
    let key = keyOf(i);
    for (let j = 0; j < cs.length; j++) {
      buf[off + j * 2] = (cs[j] ^ key) & 0xff;
      buf[off + j * 2 + 1] = ((cs[j] ^ key) >> 8) & 0xff;
      key = rotl3(key);
    }
    buf[e + 4] = cs.length & 0xff;
    buf[e + 5] = cs.length >> 8;
  }
  return buf;
}

/** The text of a string's characters, for building one: a JS string → characters (no terminator). */
export const charsOf = (text) => Array.from(text, (c) => c.charCodeAt(0));
