const { test } = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../voice/speech-catalog.js');

const SOURCE = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29/';

test('speech catalog is pinned', () => {
  for (const [engine, limit] of [['gpu', 345e6], ['cpu', 110e6]]) {
    const items = catalog[engine];
    assert.equal(items.length, 29);
    for (const i of items) {
      assert.ok(i.url.startsWith(SOURCE), i.url);
      assert.match(i.sha256, /^[0-9a-f]{64}$/);
      assert.ok(!/fp16/.test(i.url));
      assert.equal(i.unpack, 'none');
    }
    assert.equal(new Set(items.map((i) => i.id)).size, 29);
    assert.ok(items.reduce((n, i) => n + i.size, 0) < limit);
  }
  assert.equal(catalog.gpu[0].sha256, '651ea8291843a92276a4a003581a215cb07d15e47dde6fcfb1b768f9a1682054');
  assert.equal(catalog.cpu[0].sha256, 'c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c');
  assert.ok(catalog.cpu.some((i) => i.file === 'voices/af_heart.bin'));
});
