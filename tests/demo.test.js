import test from 'node:test';
import assert from 'node:assert/strict';
import { runDemo } from '../scripts/demo.js';

test('the one-command library demo completes', async () => {
  const lines = [];
  await runDemo(line => lines.push(line));
  assert.ok(lines.some(line => line.includes('Harshil borrows')));
  assert.ok(lines.some(line => line.includes('History entries: 1')));
  assert.ok(lines.some(line => line.includes('temporary database')));
});
