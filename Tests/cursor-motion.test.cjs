// Run: node Tests/cursor-motion.test.cjs
const assert = require('node:assert/strict');
const { cursorPosition } = require('../Resources/Graphics/graphics.js');
const points = [
  { at: 0, x: 100, y: 200 },
  { at: 1, x: 500, y: 200, curve: 40 },
  { at: 2, x: 500, y: 200 },
];
assert.deepEqual(cursorPosition(points, -1), { x: 100, y: 200 });
assert.deepEqual(cursorPosition(points, 1), { x: 500, y: 200 });
assert.deepEqual(cursorPosition(points, 1.5), { x: 500, y: 200 });
assert.deepEqual(cursorPosition(points, 4), { x: 500, y: 200 });
const middle = cursorPosition(points, 0.5);
assert.deepEqual(middle, { x: 300, y: 240 });
cursorPosition(points, 1.9);
assert.deepEqual(cursorPosition(points, 0.5), middle);
const beginning = cursorPosition(points, 0.001);
assert(Math.abs(beginning.x - 100) < 0.002, 'movement starts with low velocity');
console.log('Cursor path: endpoints, normal curve, holds, reverse seek and eased departure passed.');
