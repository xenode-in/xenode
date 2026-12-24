import { makeCrystal } from "./crystal";
import { glow, paintEclipse } from "./eclipse";
import { composition, ease, generator, sequence } from "./scene";

type Context = CanvasRenderingContext2D;
const { sin, cos, PI } = Math;

function particles(count: number, crystal: ReturnType<typeof makeCrystal>) {
  const random = generator(197);
  return Array.from({ length: count }, () => {
    const side = random() < 0.5 ? -1 : 1;
    const { x, y } =
      crystal.points[Math.floor(random() * crystal.points.length)];
    return {
      side,
      x,
      y,
      z: random() * 0.15 - 0.075,
      reach: random(),
      phase: random() * 2 * PI,
      speed: random(),
      brightness: random() ** 4,
      offset: random() - 0.5,
    };
  });
}

function fit(ctx: Context, width: number, height: number, scale: number) {
  ctx.canvas.width = Math.round(width * scale);
  ctx.canvas.height = Math.round(height * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}

export function createField(
  sky: Context,
  ctx: Context,
  font: string,
  name: string,
) {
  const crystal = makeCrystal(font, name);
  const spark = document.createElement("canvas").getContext("2d")!;
  fit(spark, 32, 32, 1);
  glow(spark, 16, 16, 16, 16, "#498fff60");
  glow(spark, 16, 16, 7, 7, "#4fbaff");
  glow(spark, 16, 16, 3, 3, "#ffffff");

  const dust = particles(16500, crystal);
  let view = composition(1, 1);
  let count = 0;
  let extension = 0;
  function resize() {
    const width = sky.canvas.clientWidth,
      height = sky.canvas.clientHeight;
    if (!width || !height) return;
    view = composition(width, height);
    extension = ctx.canvas.clientHeight - height;
    const scale = Math.min(devicePixelRatio, 2, 2300 / width, 1800 / height);
    fit(sky, width, height, Math.min(scale, 1560 / width, 1040 / height));
    fit(ctx, width, height + extension, scale);
    count = Math.min(dust.length, Math.round(3800 + width * 9));
    paintEclipse(sky, view);
  }

  function draw(
    t: number,
    scroll: number,
    pointer: { x: number; y: number; strength: number },
  ) {
    const { width, height, horizon, radius, cx, cy, size } = view;
    const { rise, glass, release, gather } = sequence(t, scroll);
    const lift = view.travel * rise * (1 - release);
    const limb = horizon + lift;
    const tilt = (pointer.x / width - 0.5) * pointer.strength;
    const yaw = -0.13 + 0.15 * sin(t * 0.32) + tilt * 0.42;
    const pitch =
      0.06 +
      0.055 * cos(t * 0.41) +
      (pointer.y / height - 0.5) * pointer.strength * 0.16;
    const wordHeight = Math.min(
      (width * (width < 760 ? 0.83 : 0.68)) / crystal.aspect,
      height * 0.23,
    );
    const centerY = cy + wordHeight * 0.019 * sin(t * 0.87);
    const centerX = cx + tilt * wordHeight * 0.035;
    const a = cos(yaw),
      b = sin(yaw),
      c = cos(pitch),
      d = sin(pitch);

    sky.canvas.style.transform = `translateY(${lift}px)`;
    sky.canvas.parentElement!.style.setProperty("--rise", `${lift}px`);
    sky.canvas.style.opacity = String(1 - release * 0.92);
    ctx.clearRect(0, 0, width, height + extension);
    if (scroll >= 0.88) return;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1 - release;
    const pulse = size * (1 + 0.09 * sin(t * 0.77));
    const source = size * 0.24;
    const ySun = limb + radius - Math.sqrt(radius * radius - source * source);
    glow(ctx, cx - source, ySun, pulse * 0.66, pulse * 0.07, "#a1d0ff8c");
    glow(ctx, cx - source, ySun, pulse * 0.35, pulse * 0.012, "#e4f6ffbe");

    if (glass > 0) {
      ctx.save();
      ctx.translate(centerX, centerY);
      crystal.draw(ctx, wordHeight, t, yaw, pitch, glass);
      ctx.restore();
    }

    const arc = Math.asin(cx / radius);
    const pullRadius = Math.min(width * 0.38, 205);
    const fade = 1 - ease((scroll - 0.52) / 0.36);
    for (let i = 0; i < count; i++) {
      const p = dust[i];
      const phase = p.phase + t * (0.21 + 0.17 * p.speed);
      const shimmer = 0.73 + 0.27 * sin(phase * 4);
      const angle = p.side * arc * (p.reach + 0.025 * sin(phase));
      const distance =
        radius + p.offset * size * 0.14 + p.speed ** 4 * size * 0.27;
      let x = cx + distance * sin(angle);
      let y = limb + radius - distance * cos(angle);
      let alpha = 0.76;
      if (i % 9 === 0) {
        // A little depth in front of the distant stars.
        x = width * p.reach + sin(phase) * 16;
        y = height * (p.offset + 0.5) + cos(phase) * 12;
        alpha = y < limb ? 0.78 : 0.14;
      } else if (i % 4 !== 0) {
        // Most motes condense into glass. A smaller stream keeps orbiting.
        const fixed = i % 5 !== 0;
        const f = fixed
          ? ease(gather * 1.66 - p.speed * 0.66)
          : 0.5 + 0.5 * sin(phase * 1.9);
        const drift = p.speed ** 7 * 0.18;
        const tx =
          centerX + wordHeight * (p.x * a + p.z * b + drift * sin(phase));
        const ty =
          centerY +
          wordHeight *
            (p.y * c + p.x * b * d - p.z * a * d + drift * cos(phase));
        const arcHeight = sin(f * PI);
        x +=
          (tx - x) * f + p.side * arcHeight * size * (0.12 + 0.13 * cos(phase));
        y +=
          (ty - y) * f -
          arcHeight * size * (0.17 + p.offset * 0.22 + 0.07 * sin(phase));
        alpha = fixed ? 0.95 - 0.58 * glass : 0.88;
      }

      // On scroll the two arms flare out around the copy, then fall into
      // the space above the journal covers. All paths reverse on scroll-up.
      if (release > 0) {
        const f = ease(release * 1.45 - 0.45 * p.speed);
        const endX = cx + p.side * cx * p.reach;
        const endY =
          height +
          extension *
            (0.48 + 0.56 * p.offset + 0.16 * sin(phase + p.reach * 5));
        x +=
          (endX - x) * f +
          sin(f * PI) * p.side * width * (0.23 + 0.1 * p.offset);
        y += (endY - y) * f + size * 0.16 * sin(f * PI) * sin(phase);
        const softness = Math.max(0, 1 - 4 * p.offset * p.offset);
        alpha += (0.48 * softness - alpha) * f;
      }

      const dx = pointer.x - x,
        dy = pointer.y - y;
      const pull =
        Math.max(0, 1 - (dx * dx + dy * dy) / pullRadius ** 2) ** 2 *
        pointer.strength;
      x += dx * pull * 0.77;
      y += dy * pull * 0.77;
      if (x < 0 || x > width || y < 0 || y > height + extension) continue;
      const energy = (alpha + pull * 0.38) * shimmer * fade;
      ctx.globalAlpha = Math.min(1, energy);
      if (p.brightness > 0.77) {
        const r = (2.5 + p.brightness ** 12 * 6) * shimmer;
        ctx.drawImage(spark.canvas, x - r, y - r, r * 2, r * 2);
      } else {
        ctx.fillStyle = i % 3 ? "#74adff" : "#d9edff";
        const dot = 0.54 + p.brightness * 1.37;
        ctx.fillRect(x, y, dot, dot);
      }
    }
    ctx.globalAlpha = 1;
  }
  return { draw, resize };
}
