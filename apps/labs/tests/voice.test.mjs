import { test } from "node:test";
import assert from "node:assert/strict";
import { demos, frameAt } from "../app/voice/product.ts";

for (const scene of demos) {
  test(scene.title + " shows each command before applying its result", () => {
    let rows = scene.initial;
    assert.ok(scene.steps.length);
    scene.steps.forEach((step, index) => {
      const start = frameAt(scene, index * 2);
      assert.equal(start.command, step.command);
      assert.equal(start.result, null);
      assert.deepEqual(start.rows, rows);
      assert.equal(start.done, false);
      const end = frameAt(scene, index * 2 + 1);
      assert.equal(end.result, step.result);
      assert.deepEqual(end.rows, step.rows);
      if (end.highlight !== undefined) assert.ok(end.rows[end.highlight]);
      assert.equal(end.done, index === scene.steps.length - 1);
      rows = end.rows;
    });
    assert.deepEqual(frameAt(scene, 0).rows, scene.initial);
  });
}
