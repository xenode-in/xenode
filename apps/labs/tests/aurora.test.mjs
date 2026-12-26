import test from "node:test";
import assert from "node:assert/strict";
import { auroraPalette, createAurora } from "../app/aurora.ts";

const green = auroraPalette("#7cb686");
function scene(width, height) {
  let frame;
  const ctx = {
    canvas: {},
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (image) => {
      frame = image.data.slice();
    },
  };
  const draw = createAurora(ctx, width, height);
  return (time, scroll = 0, pointer = { x: 0, y: 0 }, colors = green) => {
    draw(time, scroll, pointer, colors);
    return frame;
  };
}

test("the still and replay frames match even after scrolling and pointer motion", () => {
  const draw = scene(390, 844);
  const still = draw(0);
  assert.notDeepEqual(draw(0, 0.5), still);
  assert.notDeepEqual(draw(0, 0, { x: 0.5, y: -0.5 }), still);
  assert.deepEqual(draw(0), still);
});

test("nearby frames shift gradually and the sky keeps moving past a minute", () => {
  const draw = scene(640, 660);
  const start = draw(60);
  const distance = (frame) =>
    frame.reduce((sum, v, i) => sum + Math.abs(v - start[i]), 0);
  const step = distance(draw(60 + 1 / 60));
  assert.ok(step > 0);
  assert.ok(distance(draw(61)) > step * 5);
});

test("the first frame has green highlights and a dark sky on narrow and wide screens", () => {
  for (const [width, height] of [
    [320, 660],
    [768, 1024],
    [1440, 900],
    [3440, 1280],
  ]) {
    const pixels = scene(width, height)(0);
    let dark = 0,
      bright = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 1] < 30) dark++;
      if (pixels[i + 1] > 235 && pixels[i + 2] > 55 && pixels[i] < 130)
        bright++;
    }
    const count = pixels.length / 4;
    assert.ok(dark / count > 0.25);
    assert.ok(bright / count > 0.005);
  }
});

test("changing the color repaints a paused frame without moving its folds", () => {
  const draw = scene(390, 844);
  const initial = draw(5);
  const blue = draw(5, 0, undefined, auroraPalette("#1664ff"));
  assert.notDeepEqual(blue, initial);
  for (let i = 0; i < blue.length; i += 4)
    assert.equal(blue[i + 2], initial[i + 1]);
  assert.deepEqual(draw(5), initial);
});
