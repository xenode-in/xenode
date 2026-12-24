import test from "node:test";
import assert from "node:assert/strict";
import { composition, cycle, sequence, stillTime } from "../app/scene.ts";

test("the eclipse rises once and the dust returns without a jump", () => {
  const first = sequence(0, 0);
  assert.equal(first.rise, 1);
  assert.equal(first.gather, 0);
  assert.ok(first.glass > 0);
  const next = sequence(cycle, 0);
  assert.deepEqual(next, { ...first, rise: 0 });
  assert.ok(sequence(cycle - 0.001, 0).gather < 0.00001);
  assert.deepEqual(sequence(cycle + stillTime, 0), sequence(stillTime, 0));
});

test("reduced motion starts fully formed, scrolling releases and restores the letters", () => {
  const idle = sequence(stillTime, 0);
  assert.deepEqual(idle, { rise: 0, gather: 1, glass: 1, release: 0 });
  const mid = sequence(stillTime, 0.14);
  assert.ok(mid.glass > 0 && mid.glass < 1);
  assert.ok(mid.release > 0 && mid.release < 1);
  const journal = sequence(stillTime, 1);
  assert.equal(journal.glass, 0);
  assert.equal(journal.release, 1);
  assert.deepEqual(sequence(stillTime, -0.1), idle);
});

test("the eclipse spans the viewport and leaves space for the wordmark", () => {
  for (const [width, height] of [
    [320, 660],
    [375, 844],
    [768, 1024],
    [1440, 810],
    [3440, 1280],
  ]) {
    const { radius, cx, horizon, size, cy, travel } = composition(
      width,
      height,
    );
    assert.ok(radius >= cx);
    assert.ok(cy + size / 2 < horizon);
    const edge = horizon + radius - Math.sqrt(radius ** 2 - cx ** 2);
    assert.ok(edge > horizon && edge + travel < height);
  }
});
