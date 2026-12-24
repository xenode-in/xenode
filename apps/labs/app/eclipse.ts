import { generator, type Composition } from "./scene";

type Context = CanvasRenderingContext2D;

export function glow(
  ctx: Context,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  gradient.addColorStop(0, color);
  gradient.addColorStop(0.35, color.slice(0, 7) + "29");
  gradient.addColorStop(1, color.slice(0, 7) + "00");
  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function noiseMap() {
  const random = generator(39);
  const lattice = Float32Array.from(
    { length: 256 * 256 },
    () => random() - 0.5,
  );
  return (x: number, y: number) => {
    const a = Math.floor(x),
      b = Math.floor(y);
    const i = (b & 255) * 256,
      j = ((b + 1) & 255) * 256;
    const u = a & 255,
      v = (a + 1) & 255;
    const fx = x - a,
      fy = y - b;
    const dx = fx * fx * (3 - 2 * fx),
      dy = fy * fy * (3 - 2 * fy);
    return (
      (lattice[i + u] * (1 - dx) + lattice[i + v] * dx) * (1 - dy) +
      (lattice[j + u] * (1 - dx) + lattice[j + v] * dx) * dy
    );
  };
}

// Bake the long-exposure haze once per size. Distance is measured from
// the curved horizon. Scattering drops off faster inside the shadow.
export function paintEclipse(ctx: Context, view: Composition) {
  const { width, height, horizon, radius, cx, size } = view;
  const random = generator(803);
  const noise = noiseMap();
  const w = ctx.canvas.width,
    h = ctx.canvas.height;
  const image = ctx.createImageData(w, h);
  const pixels = image.data;
  const source = -0.24 * size;
  for (let col = 0; col < w; col++) {
    const x = (col * width) / w - cx;
    const edge = horizon + radius - Math.sqrt(radius * radius - x * x);
    const spread = (x - source) / size;
    const intensity = 0.15 + 0.85 / (1 + spread * spread * 1.8);
    for (let row = 0; row < h; row++) {
      const y = (edge - (row * height) / h) / size;
      const p = (row * w + col) * 4;
      const d = y > 0 ? y : -y * 11;
      let mist = 0;
      if (d < 1.7 && y > 0) {
        const u = x / size + 3;
        const v = y + 0.14 * u;
        const warp = noise(3 * u, 4 * v);
        const z = v + 0.23 * warp + 0.06 * noise(u * 9, v * 16);
        mist =
          (0.46 * warp +
            0.32 * noise(6 * u, 10 * z) +
            0.19 * noise(u * 19, z * 25) +
            0.12 * noise(u * 38, z * 60) +
            0.07 * noise(u * 97, z * 141)) *
          Math.min(1, d * 15);
      }
      const blue = (intensity * (1 + mist * 1.65)) / (1 + d * 5 + d * d * 3);
      const rim = intensity / (1 + d * 73);
      const sun = 1 / (1 + spread * spread * 39 + d * d * 670);
      const grain = (random() - 0.5) * (0.9 + 14 * blue);
      pixels[p] = 1 + 12 * blue + 75 * rim + 200 * sun + grain;
      pixels[p + 1] = 3 + 87 * blue + 86 * rim + 195 * sun + grain;
      pixels[p + 2] = 9 + 228 * blue + 78 * rim + 120 * sun + grain;
      pixels[p + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.globalCompositeOperation = "lighter";
  const arc = Math.asin(cx / radius);
  ctx.beginPath();
  ctx.arc(cx, horizon + radius, radius, -Math.PI / 2 - arc, -Math.PI / 2 + arc);
  const limb = ctx.createLinearGradient(0, 0, width, 0);
  limb.addColorStop(0, "#2158de14");
  limb.addColorStop(0.44, "#d6f1ffef");
  limb.addColorStop(1, "#2158de14");
  ctx.strokeStyle = limb;
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Several diffuse streams of dust catch the light at different depths.
  for (let i = 0; i < width * 31; i++) {
    const x = (random() * 2 - 1) * cx;
    const edge = horizon + radius - Math.sqrt(radius * radius - x * x);
    const u = x / size;
    const stream = 0.025 + 0.11 * (1 + Math.sin(u * 3 + (i % 3) * 0.55));
    const y = edge - size * (random() ** 2 * stream + random() ** 6 * 0.28);
    const s = 0.28 + random() ** 5 * 1.15;
    ctx.globalAlpha = (random() * 0.8) / (1 + u * u * 0.46);
    ctx.fillStyle = i % 4 ? "#549aff" : "#dcf4ff";
    ctx.fillRect(x + cx, y, s, s);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
