export const stillTime = 7;
export const cycle = 24;

export function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export function sequence(time: number, scroll: number) {
  // The first rise plays once. A dim outline keeps the wordmark legible
  // between cycles as the dust falls back into the corona.
  const beat = time % cycle;
  const gather = ease((beat - 0.35) / 3.15) * (1 - ease((beat - 21) / 3));
  const glass = ease((beat - 1.85) / 1.85) * (1 - ease((beat - 20.5) / 2.25));
  const release = ease(scroll / 0.58);
  return {
    rise: 1 - ease(time / 2.1),
    gather,
    glass: (0.42 + 0.58 * glass) * (1 - ease(scroll / 0.28)),
    release,
  };
}

export function composition(width: number, height: number) {
  const radiusDrop = Math.min(height * 0.29, width * 0.152);
  const size = Math.min(width * 0.55, height * 0.305);
  return {
    width,
    height,
    size,
    cx: width / 2,
    cy: height * 0.327,
    horizon: height * 0.505,
    travel: Math.max(
      0,
      Math.min(height * 0.155, height * 0.42 - (width <= 760 ? 245 : 221)),
    ),
    radius: width ** 2 / (8 * radiusDrop) + radiusDrop / 2,
  };
}
export type Composition = ReturnType<typeof composition>;

export function generator(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
