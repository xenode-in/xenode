type Context = CanvasRenderingContext2D;
type Offset = { x: number; y: number };
const { sin, cos, exp, min, max, floor } = Math;

function generator(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function paintStars(
  ctx: Context,
  width: number,
  height: number,
  dpr: number,
) {
  const random = generator(139);
  const scale = min(2, dpr, 2700 / width, 2000 / height);
  ctx.canvas.width = Math.round(width * scale);
  ctx.canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  for (let i = 0; i < (width * height) / 850; i++) {
    const x = random() * width,
      y = random() * height,
      size = random() ** 7;
    ctx.globalAlpha = (0.2 + random() * 0.6) * (0.5 + size * 0.5);
    ctx.fillStyle = "#f5fff9";
    if (size > 0.82) {
      ctx.shadowColor = "#ffffff";
      ctx.shadowBlur = 5 * scale;
    }
    ctx.beginPath();
    ctx.arc(x, y, 0.34 + size * 0.78, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}

const random = generator(803);
const lattice = Float32Array.from({ length: 4096 }, () => random() * 2 - 1);
function noise(x: number) {
  const i = floor(x),
    f = x - i;
  return (
    lattice[i & 4095] +
    (lattice[(i + 1) & 4095] - lattice[i & 4095]) * f * f * (3 - 2 * f)
  );
}

// A ray fades gradually towards the zenith and very quickly below the fold.
// Tabulate the profile once, outside the per-frame integration.
const profile = Float32Array.from({ length: 2048 }, (_, i) => {
  const d = (i - 384) / 1024;
  return d < 0
    ? 0.56 * exp(-d * d * 1700) + 0.33 * exp(d * 21) + 0.11 * exp(d * 8)
    : 0.32 * exp(-d * 31) + 0.44 * exp(-d * 7) + 0.24 * exp(-d * 3.1);
});

// Build a lookup table when the color changes. The strongest channel
// lights up first, then the other channels catch up in the bright folds.
export function auroraPalette(hex: string) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const low = min(...rgb),
    range = max(...rgb) - low;
  const [red, green, blue] = rgb.map((channel) => {
    const saturation = min(1, range * 5);
    const tint = (channel - low) / max(0.001, range);
    return 0.78 * (1 - saturation) + saturation * (0.19 + 3.25 * tint ** 1.3);
  });
  return Uint32Array.from({ length: 4096 }, (_, i) => {
    const light = i / 512;
    const channel = (strength: number) =>
      Math.round(
        255 * (1 - exp(-strength * light ** 1.12 - 0.06 * light ** 2)),
      );
    return (
      (255 << 24) | (channel(blue) << 16) | (channel(green) << 8) | channel(red)
    );
  });
}

export function createAurora(ctx: Context, width: number, height: number) {
  // Most detail runs across the sky. Spend more samples horizontally and
  // cap the work per frame independently of the screen's pixel density.
  const w = (ctx.canvas.width = min(1152, max(160, Math.round(width * 1.12))));
  const h = (ctx.canvas.height = min(384, Math.round(height * 0.52)));
  const image = ctx.createImageData(w, h);
  const pixels = new Uint32Array(image.data.buffer);
  const light = new Float32Array(w * h);
  const portrait = min(1, max(0, 1.4 - width / height));
  const samples = 3 * w;

  // Project a pleated ribbon into columns. Sampling along the ribbon lets
  // multiple folds add light to the same column, even as they turn in depth.
  function curtain(time: number, far: boolean, offset: Offset, scroll: number) {
    const t = time * (far ? -0.19 : 0.24) + 2.18;
    const phase = far ? 3.7 : 0;
    let previous = 0;
    for (let n = -samples * 0.2; n < samples * 1.2; n++) {
      const u = n / samples;
      const wave =
        (far ? 14 : 17) * u + t + phase + 0.67 * sin(u * 7 - t * 0.7);
      const ripple = u * 39 - t * 0.64 + phase;
      const x =
        u +
        0.061 * sin(wave) +
        0.01 * sin(ripple) +
        0.002 * noise(32 * u + t) +
        offset.x * (far ? 0.014 : 0.045);
      // Account for the projected width of each strand. Tight folds retain
      // a little extra energy without collapsing into hard vertical lines.
      const spread = Math.abs(x - previous) * samples;
      previous = x;
      const col = x * (w - 1);
      if (col < 0 || col >= w - 1) continue;
      const side = 2 * (x - 0.5);
      const y =
        (far ? 0.66 : 0.765) -
        (0.44 - 0.22 * portrait) * side * side +
        (far ? 0.17 : -0.16) * side * (1 - 0.45 * portrait) +
        0.081 * cos(wave) +
        0.019 * cos(ripple) +
        0.049 * sin(9 * u - t * 0.43 + phase) +
        0.004 * noise(45 * u + t * 0.4) +
        offset.y * 0.035 +
        scroll * (far ? 0.06 : 0.14);
      const drift = u + 0.014 * t;
      const threads =
        0.36 * noise(44 * drift) +
        0.27 * noise(153 * drift) +
        0.22 * noise(483 * drift) +
        0.14 * noise(989 * drift);
      const power =
        (far ? 0.31 : 0.99) *
        (0.48 + 1.25 * side * side) *
        (0.051 + 0.84 * spread) *
        exp(threads + 0.64 * noise(u * 11 + t * 0.48 + phase));
      const reach =
        (0.43 +
          0.19 * side * side +
          0.15 * noise(14 * u + t * 0.5) +
          threads * 0.12) *
        (far ? 0.8 : 1);
      const step = 1024 / (h * reach);
      const left = floor(col);
      const a = (power * (1 - col + left)) / 3,
        b = (power * (col - left)) / 3;
      const end = min(h, Math.ceil(y * h + 384 / step));
      const start = max(0, Math.ceil(y * h - 1663 / step));
      let idx = left * h + start;
      let z = 384 + (y * h - start) * step;
      for (let j = start; j < end; j++, idx++, z -= step) {
        const ray = profile[z | 0];
        light[idx] += ray * a;
        light[idx + h] += ray * b;
      }
    }
  }

  return (
    time: number,
    scroll: number,
    pointer: Offset,
    colors: Uint32Array,
  ) => {
    light.fill(0);
    curtain(time, true, pointer, scroll);
    curtain(time, false, pointer, scroll);
    // Rays fan out towards the horizon. Reproject each row, smoothing
    // neighbouring strands to keep fine detail stable during motion.
    for (let y = 0; y < h; y++) {
      const v = y / h;
      const zoom = 0.9 - 0.24 * v + 0.1 * v * v;
      let x = (w - 1) * (0.466 - zoom * 0.5 + 0.085 * v * v);
      for (let i = y * w; i < (y + 1) * w; i++, x += zoom) {
        const whole = floor(x);
        const j = whole * h + y;
        const weight = x - whole;
        const value =
          light[j - h] * (1 - weight) +
          light[j] * (2 - weight) +
          light[j + h] * (1 + weight) +
          light[j + h * 2] * weight;
        pixels[i] = colors[min(4095, (128 * value) | 0)];
      }
    }
    ctx.putImageData(image, 0, 0);
  };
}
