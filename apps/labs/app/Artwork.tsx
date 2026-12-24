"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { createField } from "./field";
import { stillTime } from "./scene";
import { useReader } from "./Journal";

const preference = "(prefers-reduced-motion: reduce)";
function subscribe(callback: () => void) {
  const query = matchMedia(preference);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

export function Artwork() {
  const sky = useRef<HTMLCanvasElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useSyncExternalStore(
    subscribe,
    () => matchMedia(preference).matches,
    () => null,
  );
  const [override, setOverride] = useState<boolean>();
  const playing = override ?? reduced === false;
  const reading = Boolean(useReader());
  const controls = useRef<{
    sync: (active: boolean, still: boolean) => void;
    replay: () => void;
  }>(null);

  useEffect(() => {
    const backdrop = sky.current!;
    const layer = canvas.current!;
    const ctx = layer.getContext("2d"),
      background = backdrop.getContext("2d");
    if (!ctx || !background) return;
    const hero = layer.parentElement!;
    const brand = hero.querySelector(".brand")!;
    const font = getComputedStyle(brand).fontFamily;
    const name = brand.textContent!.trim();
    let field: ReturnType<typeof createField> | undefined;
    let disposed = false;
    const pointer = { x: 0, y: 0, strength: 0 };
    const target = { ...pointer };
    let active = false,
      visible = false;
    let time = matchMedia(preference).matches ? stillTime : 0;
    let last = 0,
      id = 0,
      progress = 0;
    function render() {
      field?.draw(time, progress, pointer);
    }
    function tick(now: number) {
      const dt = Math.max(0, Math.min(0.1, (now - last) * 0.001));
      last = now;
      progress = Math.max(0, window.scrollY / hero.clientHeight);
      const damping = 1 - Math.exp(-dt * 8);
      pointer.x += (target.x - pointer.x) * damping;
      pointer.y += (target.y - pointer.y) * damping;
      pointer.strength += (target.strength - pointer.strength) * damping;
      time += dt;
      render();
      id = requestAnimationFrame(tick);
    }
    function schedule() {
      cancelAnimationFrame(id);
      if (field && active && visible && !document.hidden) {
        last = performance.now();
        id = requestAnimationFrame(tick);
      }
    }
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    const resize = new ResizeObserver(() => {
      field?.resize();
      render();
      hero.dataset.artwork = "ready";
    });
    function move(event: PointerEvent) {
      if (!active || (event.target as Element).closest("button, a")) {
        leave();
        return;
      }
      const rect = layer.getBoundingClientRect();
      if (target.strength === 0) {
        pointer.x = event.clientX - rect.left;
        pointer.y = event.clientY - rect.top;
      }
      target.x = event.clientX - rect.left;
      target.y = event.clientY - rect.top;
      target.strength = 1;
    }
    function leave() {
      target.strength = 0;
    }
    visibility.observe(layer);
    document.fonts
      .load(`italic 30px ${font}`, name)
      .catch(() => [])
      .then(() => {
        if (disposed) return;
        field = createField(background, ctx, font, name);
        resize.observe(layer);
        schedule();
      });
    document.addEventListener("visibilitychange", schedule);
    hero.addEventListener("pointermove", move);
    hero.addEventListener("pointerdown", move);
    hero.addEventListener("pointerleave", leave);
    controls.current = {
      sync(run, still) {
        active = run;
        if (still) {
          time = stillTime;
          progress = 0;
          pointer.strength = target.strength = 0;
          render();
        }
        schedule();
      },
      replay() {
        time = 0;
      },
    };
    return () => {
      disposed = true;
      delete hero.dataset.artwork;
      controls.current = null;
      cancelAnimationFrame(id);
      resize.disconnect();
      visibility.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerdown", move);
      hero.removeEventListener("pointerleave", leave);
    };
  }, []);

  useEffect(() => {
    if (reduced !== null)
      controls.current?.sync(
        playing && !reading,
        reduced && override === undefined,
      );
  }, [playing, reading, reduced, override]);

  return (
    <>
      <canvas ref={sky} className="sky" aria-hidden="true" />
      <canvas ref={canvas} className="field" aria-hidden="true" />
      <div className="controls" role="group" aria-label="Background artwork">
        <button
          className="circle"
          aria-label="Replay animation"
          title="Replay animation"
          onClick={() => {
            controls.current?.replay();
            setOverride(true);
          }}
        >
          <RotateCcw />
        </button>
        <button
          className="circle playback"
          aria-label={playing ? "Pause animation" : "Play animation"}
          title={playing ? "Pause animation" : "Play animation"}
          onClick={() => setOverride(!playing)}
        >
          {playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
      </div>
    </>
  );
}
