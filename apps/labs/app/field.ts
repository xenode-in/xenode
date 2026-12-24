// Accumulate light instead of drawing opaque circles. Folds in a sheet of
// particles then form bright crests naturally, even without GPU acceleration.
const { sin, cos, exp, PI } = Math;
const tau = 2 * PI;
export const scenes = ["Tidal field", "Orbit", "Interference"];

function makePoints(count: number) {
  // Stable coordinates keep the field still when paused or resized.
  let seed = 725;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const points = new Float32Array(count * 5);
  for (let i = 0; i < points.length; i += 5) {
    points[i] = random();
    points[i + 1] = random();
    points[i + 2] = (random() + random() + random() - 1.5) * random() ** 4;
    points[i + 3] = 0.16 + 2.1 * random() ** 5;
    points[i + 4] = random() * tau;
  }
  return points;
}

export function createField(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const bloom = document.createElement("canvas");
  const glow = bloom.getContext("2d");
  if (!ctx || !glow) return;

  const points = makePoints(140000);
  let width = 0;
  let height = 0;
  let frame: ImageData;
  let light: Float32Array;
  let count = 0;

  function resize() {
    const scale = Math.min(
      2,
      1920 / canvas.clientWidth,
      1200 / canvas.clientHeight,
    );
    width = canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    height = canvas.height = Math.max(
      1,
      Math.round(canvas.clientHeight * scale),
    );
    bloom.width = Math.ceil(width / 5);
    bloom.height = Math.ceil(height / 5);
    frame = new ImageData(width, height);
    light = new Float32Array(width * height);
    count = Math.min(points.length, Math.ceil((width * height) / 14) * 5);
  }

  function dot(x: number, y: number, energy: number) {
    if (x < 0 || y < 0 || x >= width - 1 || y >= height - 1) return;
    const ix = x | 0;
    const iy = y | 0;
    const p = ix + iy * width;
    const dx = x - ix;
    const dy = y - iy;
    light[p] += energy * (1 - dx) * (1 - dy);
    light[p + 1] += energy * dx * (1 - dy);
    light[p + width] += energy * (1 - dx) * dy;
    light[p + width + 1] += energy * dx * dy;
  }

  function draw(
    scene: number,
    time: number,
    pointerX: number,
    pointerY: number,
  ) {
    if (!width || !ctx || !glow) return;
    light.fill(0);
    const t = time * 0.4;
    const compact = Math.min(1, width / height);
    const sway = 0.038 * sin(t * 0.62) + 0.03 * pointerX;
    for (let i = 0; i < count; i += 5) {
      const u = points[i];
      const v = points[i + 1];
      const scatter = points[i + 2];
      const phase = points[i + 4];
      let energy = points[i + 3] * (0.87 + 0.24 * sin(phase + t * 3));
      let x = u;
      let y;

      if (i < count * 0.014) {
        x += 0.01 * sin(t + phase) + pointerX * 0.012;
        y = v + 0.012 * cos(t + phase) + pointerY * 0.012;
        energy *= 0.3 + 0.4 * v;
      } else if (scene === 0) {
        // Two opposing swells, with a lower, faster ripple in the foreground.
        x += (v - 0.5) * sway + 0.012 * sin(t * 0.85 + phase);
        const z = v * 7;
        const left = exp(-(((x - 0.06 - sway + 0.085 * z) * 3.5) ** 2));
        const right = exp(-(((x - 1.045 + sway + 0.075 * z) * 4.7) ** 2));
        const crest = 0.5 + 0.5 * cos(z * 1.8 + x * 5 + 0.65 * sin(t));
        const ripple =
          sin(x * 10 - z * 1.2 + 0.6 * sin(t * 0.9)) * 0.052 +
          sin(x * 17 + z * 2.5 - t) * 0.019;
        y =
          0.65 +
          0.43 * v +
          ripple -
          compact *
            (left * (0.17 + crest * 0.23) + right * (0.1 + (1 - crest) * 0.31));
        y += 0.013 * sin(32 * x + z * 6 + t) + scatter * (0.038 + v * 0.12);
        energy *= (0.78 + 0.33 * cos(z * 5 + 9 * x - t)) * (1.1 - 0.68 * v);
      } else if (scene === 1) {
        const theta = tau * u + t * 0.25;
        const radius =
          0.26 + v * 0.39 + 0.03 * sin(3 * theta + t) + 0.05 * scatter;
        x = 0.5 + radius * cos(theta) + sway;
        y =
          0.79 +
          radius * (sin(theta) * 0.36 - cos(theta) * 0.26) +
          0.055 * sin(4 * theta - v * 9 + t) +
          0.11 * scatter;
        energy *= 0.7 + 0.3 * cos(v * 32);
      } else {
        const band = Math.floor(4 * v);
        const depth = v * 4 - band;
        x += 0.012 * sin(phase + t);
        y =
          0.69 +
          0.15 * depth +
          0.065 * scatter +
          (0.12 + 0.18 * Math.abs(x - 0.5)) *
            sin(x * 7 + band * 1.57 + depth * 1.8 + t + sway * 9);
        energy *= 0.8;
      }

      const px = x * width;
      const py = (y + pointerY * 0.028 * (v - 0.5)) * height;
      // Isolated glints a little above the surface catch more light.
      if (scatter < -0.26 && phase > 5.9) energy *= 4;
      dot(px, py, energy);
      if (energy > 1.15) {
        const halo = energy * 0.24;
        dot(px - 1, py, halo);
        dot(px + 1, py, halo);
        dot(px, py - 1, halo);
        dot(px, py + 1, halo);
      }
    }

    // Deep Xenode blue at the edges of each point, ice-white at its core.
    const pixels = frame.data;
    pixels.fill(0);
    for (let i = 0; i < light.length; i++) {
      const power = light[i];
      if (power === 0) continue;
      pixels[i * 4] = power * 108;
      pixels[i * 4 + 1] = power * 209;
      pixels[i * 4 + 2] = power * 520;
      pixels[i * 4 + 3] = 255;
    }
    ctx.putImageData(frame, 0, 0);
    glow.drawImage(canvas, 0, 0, bloom.width, bloom.height);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(bloom, 0, 0, width, height);
    // Blur the reduced light map, not the full viewport.
    glow.filter = "blur(3px)";
    glow.drawImage(bloom, 0, 0);
    glow.filter = "none";
    ctx.drawImage(bloom, 0, 0, width, height);
    ctx.restore();
  }
  return { draw, resize };
}
