import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NativeSessions } from '../server/lib/native.mjs';

function fake() {
  const w = [];
  const n = Object.create(NativeSessions.prototype);
  n.current = { id: 'x', exit: null, child: { stdin: { writableLength: 0, write: (b) => w.push(Buffer.from(b)) } } };
  return { n, w };
}

test('input() sends CMD.INPUT with the mask, no touch', () => {
  const { n, w } = fake();
  n.input(0x108);
  assert.equal(w[0].readUInt32LE(0), 1);
  assert.equal(w[0].readUInt32LE(4), 17);
  assert.equal(w[0].readUInt32LE(8), 0x108);
  assert.equal(w[0][8 + 16], 0);
});

test('speed() sends CMD.SPEED as float32', () => {
  const { n, w } = fake();
  n.speed(4);
  assert.equal(w[0].readUInt32LE(0), 2);
  assert.equal(w[0].readFloatLE(8), 4);
});

test('bad values and no session are refused', () => {
  const { n } = fake();
  for (const v of [-1, 0x1000, 1.5, '3', null]) assert.throws(() => n.input(v), { status: 400 });
  for (const v of [0, 5, 2.5, '2', undefined]) assert.throws(() => n.speed(v), { status: 400 });
  n.current = null;
  assert.throws(() => n.input(1), { status: 404 });
});
