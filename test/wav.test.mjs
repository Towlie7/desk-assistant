import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav } from '../renderer/voice/wav.js';

test('encodeWav writes a 16-bit mono PCM header and clamps samples', () => {
  const buf = encodeWav(new Float32Array([0, 1, -1, 2]), 16000);
  assert.equal(buf.byteLength, 44 + 8);
  const v = new DataView(buf);
  const str = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  assert.equal(str(0), 'RIFF');
  assert.equal(v.getUint32(4, true), 36 + 8);
  assert.equal(str(8), 'WAVE');
  assert.equal(str(12), 'fmt ');
  assert.equal(v.getUint16(20, true), 1);       // PCM
  assert.equal(v.getUint16(22, true), 1);       // mono
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint32(28, true), 32000);   // byte rate
  assert.equal(v.getUint16(34, true), 16);
  assert.equal(str(36), 'data');
  assert.equal(v.getUint32(40, true), 8);
  const samples = [0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true));
  assert.deepEqual(samples, [0, 32767, -32768, 32767]);
});
