const { test } = require('node:test');
const assert = require('node:assert/strict');
const { steadyCorner } = require('../reactions/drag.js');

// Windows with 150% scaling rounds a window's size, so what comes back is a pixel or two off what was asked.
test('rounding does not make her creep across the screen', () => {
  const asked = { x: 2536, y: 1430 };
  assert.deepEqual(steadyCorner({ x: 2216, y: 961, width: 320, height: 470 }, asked), asked);
  assert.deepEqual(steadyCorner({ x: 2217, y: 1012, width: 320, height: 420 }, asked), asked);
});

test('but when she really was moved, that is where she is', () => {
  assert.deepEqual(steadyCorner({ x: 100, y: 200, width: 320, height: 420 }, { x: 2536, y: 1430 }), { x: 420, y: 620 });
  assert.deepEqual(steadyCorner({ x: 100, y: 200, width: 320, height: 420 }, null), { x: 420, y: 620 });
});
