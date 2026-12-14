import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampStoryProgress, pickleStoryChapter, pickleStoryProgress } from '../src/lib/pickle-story-progress';

test('the scroll story starts at its sticky header offset and ends before the next section', () => {
  assert.equal(pickleStoryProgress(900, 2300, 800, 72), 0);
  assert.equal(pickleStoryProgress(72, 2300, 800, 72), 0);
  assert.equal(pickleStoryProgress(-678, 2300, 800, 72), 0.5);
  assert.equal(pickleStoryProgress(-1428, 2300, 800, 72), 1);
  assert.equal(pickleStoryProgress(-1700, 2300, 800, 72), 1);
});

test('reversing native scroll reverses the sequence without stored time or accumulated motion', () => {
  const positions = [70, -480, -1030, -480, 70];
  assert.deepEqual(positions.map(top => pickleStoryProgress(top, 1800, 700, 70)), [0, 0.5, 1, 0.5, 0]);
  // Orientation changes use the newly measured section and frame, not old pixels.
  assert.equal(pickleStoryProgress(-480, 1500, 400, 70), 0.5);
});

test('static, collapsed and invalid dimensions cannot produce an unbounded scene position', () => {
  assert.equal(pickleStoryProgress(0, 500, 500, 70), 1);
  assert.equal(pickleStoryProgress(0, 400, 500, 70), 1);
  assert.equal(pickleStoryProgress(Number.NaN, 1500, 500, 70), 0);
  assert.deepEqual([-5, 0, 0.5, 1, 10, Infinity, NaN].map(clampStoryProgress), [0, 0, 0.5, 1, 1, 0, 0]);
});

test('chapter labels move forward and backward at the tumble and closing transitions', () => {
  assert.deepEqual([0, 0.279, 0.28, 0.789, 0.79, 1, 0.5, 0.1].map(pickleStoryChapter), [0, 0, 1, 1, 2, 2, 1, 0]);
});
