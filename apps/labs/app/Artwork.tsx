"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";
import { createField, scenes } from "./field";
import { useReader } from "./Journal";

const reducedMotion = "(prefers-reduced-motion: reduce)";

export function Artwork() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState<boolean>();
  const reading = Boolean(useReader());
  const update = useRef<(scene: number, playing?: boolean) => void>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const field = createField(element);
    if (!field) return;
    const motion = window.matchMedia(reducedMotion);
    let current = 0;
    let autoplay: boolean | undefined;
    let time = 0;
    let visible = false;
    let id = 0;
    let last = 0;
    let x = 0,
      y = 0,
      targetX = 0,
      targetY = 0;

    function tick(now: number) {
      if (now - last >= 32) {
        time += Math.min(0.08, (now - last) / 1000);
        last = now;
        x += (targetX - x) * 0.075;
        y += (targetY - y) * 0.075;
        field?.draw(current, time, x, y);
      }
      id = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(id);
      if (visible && !document.hidden && (autoplay ?? !motion.matches)) {
        last = performance.now();
        id = requestAnimationFrame(tick);
      }
    }
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    const resize = new ResizeObserver(() => {
      field.resize();
      field.draw(current, time, x, y);
    });
    function move(event: PointerEvent) {
      targetX = (event.clientX / innerWidth) * 2 - 1;
      targetY = (event.clientY / innerHeight) * 2 - 1;
    }
    update.current = (next, play) => {
      if (current !== next) {
        current = next;
        field.draw(current, time, x, y);
      }
      autoplay = play;
      sync();
    };
    visibility.observe(element);
    resize.observe(element);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pointermove", move);
    motion.addEventListener("change", sync);
    return () => {
      update.current = null;
      cancelAnimationFrame(id);
      resize.disconnect();
      visibility.disconnect();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pointermove", move);
      motion.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    update.current?.(scene, reading ? false : playing);
  }, [scene, playing, reading]);

  function step(direction: number) {
    setScene((index) => (index + direction + scenes.length) % scenes.length);
  }

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" />
      <div className="controls" role="group" aria-label="Background artwork">
        <button
          className="circle"
          onClick={() => step(-1)}
          aria-label="Previous artwork"
        >
          <ArrowLeft />
        </button>
        <button
          className="circle"
          onClick={() => step(1)}
          aria-label="Next artwork"
        >
          <ArrowRight />
        </button>
        <span aria-live="polite">
          0{scene + 1} <span className="dim">/ 0{scenes.length}</span>
          <span className="sr-only"> {scenes[scene]}</span>
        </span>
        <button
          className="circle playback"
          data-playing={playing}
          onClick={() =>
            setPlaying(
              playing === undefined
                ? matchMedia(reducedMotion).matches
                : !playing,
            )
          }
        >
          <span className="pause">
            <Pause fill="currentColor" />{" "}
            <span className="sr-only">Pause animation</span>
          </span>
          <span className="play">
            <Play fill="currentColor" />{" "}
            <span className="sr-only">Play animation</span>
          </span>
        </button>
      </div>
    </>
  );
}
