"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useAccent, xenodeGreen } from "@xenode/ui/theme-provider";
import { auroraPalette, createAurora, paintStars } from "./aurora";
import { useReader } from "./Journal";

const preference = "(prefers-reduced-motion: reduce)";
function subscribe(callback: () => void) {
  const query = matchMedia(preference);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

export function Artwork() {
  const accent = useAccent();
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
    recolor: (color: string) => void;
    replay: () => void;
  }>(null);

  useEffect(() => {
    const backdrop = sky.current!;
    const layer = canvas.current!;
    const ctx = layer.getContext("2d", { alpha: false }),
      background = backdrop.getContext("2d");
    if (!ctx || !background) return;
    const hero = layer.parentElement!;
    let colors = auroraPalette(xenodeGreen);
    let render: ReturnType<typeof createAurora> | undefined;
    const pointer = { x: 0, y: 0 };
    const target = { ...pointer };
    let active = false,
      visible = false;
    let time = 0;
    let last = 0,
      id = 0,
      progress = 0;
    function tick(now: number) {
      const dt = Math.max(0, Math.min(0.1, (now - last) * 0.001));
      last = now;
      progress = Math.max(0, window.scrollY / hero.clientHeight);
      const damping = 1 - Math.exp(-dt * 3);
      pointer.x += (target.x - pointer.x) * damping;
      pointer.y += (target.y - pointer.y) * damping;
      time += dt;
      render?.(time, progress, pointer, colors);
      id = requestAnimationFrame(tick);
    }
    function schedule() {
      cancelAnimationFrame(id);
      if (active && visible && !document.hidden) {
        last = performance.now();
        id = requestAnimationFrame(tick);
      }
    }
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    const resize = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = layer;
      if (!width || !height) return;
      paintStars(background, width, height, devicePixelRatio);
      render = createAurora(ctx, width, height);
      render(time, progress, pointer, colors);
    });
    function move(event: PointerEvent) {
      if (!active || event.pointerType === "touch") return;
      const rect = layer.getBoundingClientRect();
      target.x = (event.clientX - rect.left) / rect.width - 0.5;
      target.y = (event.clientY - rect.top) / rect.height - 0.5;
    }
    function leave() {
      target.x = target.y = 0;
    }
    visibility.observe(layer);
    resize.observe(layer);
    document.addEventListener("visibilitychange", schedule);
    hero.addEventListener("pointermove", move);
    hero.addEventListener("pointerleave", leave);
    controls.current = {
      sync(run, still) {
        active = run;
        if (still) {
          time = 0;
          progress = 0;
          leave();
          pointer.x = pointer.y = 0;
          render?.(time, progress, pointer, colors);
        }
        schedule();
      },
      recolor(color) {
        colors = auroraPalette(color);
        render?.(time, progress, pointer, colors);
      },
      replay() {
        time = 0;
        leave();
        pointer.x = pointer.y = 0;
      },
    };
    return () => {
      controls.current = null;
      cancelAnimationFrame(id);
      resize.disconnect();
      visibility.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", leave);
    };
  }, []);

  useEffect(() => {
    controls.current?.recolor(accent);
  }, [accent]);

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
