// Sample Xenode's italic wordmark once. Its height map gives the optical
// surface and the particle volume a shared contour.
export function makeCrystal(font: string, name: string) {
  const ctx = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true })!;
  const em = 330;
  const tracking = -em * 0.055;
  ctx.font = `italic ${em}px ${font}`;
  ctx.letterSpacing = tracking + "px";
  const metrics = ctx.measureText(name);
  const height =
    metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  const width = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;
  const w = (ctx.canvas.width = Math.ceil(width + 36));
  const h = (ctx.canvas.height = Math.ceil(height + 36));
  ctx.font = `italic ${em}px ${font}`;
  ctx.letterSpacing = tracking + "px";
  ctx.translate(w / 2, h / 2);
  ctx.fillStyle = "#fff";
  ctx.fillText(
    name,
    (metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2,
    (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2,
  );
  ctx.resetTransform();
  const image = ctx.getImageData(0, 0, w, h);
  const data = image.data;
  const points: {
    x: number;
    y: number;
    i: number;
    nx: number;
    ny: number;
    edge: number;
  }[] = [];
  const alpha = (i: number) => data[i * 4 + 3] / 255 || 0;
  // The short bevel reflects narrow highlights while the face transmits
  // the darker sky. Sample the normals just once, before animating.
  for (let j = 0; j < w * h; j++) {
    if (!alpha(j)) continue;
    let nx = 0,
      ny = 0;
    for (let r = 1; r <= 6; r++) {
      nx += (alpha(j - r) - alpha(j + r)) / 6;
      ny += (alpha(j - r * w) - alpha(j + r * w)) / 6;
    }
    points.push({
      x: ((j % w) - w / 2) / height,
      y: (Math.floor(j / w) - h / 2) / height,
      i: j * 4,
      nx,
      ny,
      edge: Math.min(1, Math.hypot(nx, ny)),
    });
  }

  function draw(
    out: CanvasRenderingContext2D,
    size: number,
    t: number,
    yaw: number,
    pitch: number,
    opacity: number,
  ) {
    const offset = 1.4 * Math.sin(t * 0.36) + yaw;
    const lightX = Math.cos(t * 0.55),
      lightY = Math.sin(t * 0.55);
    for (const { x, y, nx, ny, edge, i } of points) {
      const normal = nx * lightX + ny * lightY;
      const ray =
        x * 0.69 +
        y +
        offset +
        normal * 0.48 +
        0.087 * Math.sin(x * 7 - t * 0.52);
      const ribbon = 1 / (1 + 310 * ray * ray);
      const fresnel = edge * (0.63 + 0.34 * normal);
      const shine = (0.08 + fresnel) / (1 + ((ray - 0.17) * 24) ** 2);
      const light = 0.19 + 0.4 * ribbon + 0.09 * y + fresnel;
      data[i] = 4 + 180 * light + 320 * shine;
      data[i + 1] = 12 + 225 * light + 390 * shine;
      data[i + 2] = 29 + 290 * light + 460 * shine;
    }
    ctx.putImageData(image, 0, 0);
    const bw = (w * size) / height,
      bh = (h * size) / height;
    out.save();
    out.globalCompositeOperation = "source-over";
    out.transform(
      Math.cos(yaw),
      Math.sin(pitch) * Math.sin(yaw),
      0,
      Math.cos(pitch),
      0,
      0,
    );
    for (let z = -3; z <= 3; z++) {
      out.globalAlpha = opacity * (z === 3 ? 0.79 : 0.15);
      out.drawImage(
        ctx.canvas,
        -bw / 2 + z * size * 0.025 * Math.tan(yaw),
        -bh / 2 - z * size * 0.025 * Math.tan(pitch),
        bw,
        bh,
      );
    }
    out.restore();
  }
  return { points, draw, aspect: width / height };
}
