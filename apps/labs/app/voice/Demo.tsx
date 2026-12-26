"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ListChecks,
  Mail,
  Mic,
  Palette,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { demos, product, frameAt } from "./product";
import s from "./voice.module.css";

const icons = [ListChecks, Palette, Mail];
export default function Demo() {
  const [demo, setDemo] = useState(0);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const current = demos[demo]!;
  const { command, result, rows, highlight, done } = frameAt(current, frame);
  useEffect(() => {
    if (!playing || done) return;
    const timer = window.setTimeout(() => setFrame(frame + 1), 1900);
    return () => window.clearTimeout(timer);
  }, [frame, playing, done, demo]);

  const Control = done ? RotateCcw : playing ? Pause : Play;
  return (
    <section id="demos" className={s.section}>
      <div className={s.heading}>
        <h2>See it in action</h2>
        <div className={s.switcher}>
          {demos.map(({ title }, i) => {
            const Icon = icons[i] ?? Mic;
            return (
              <button
                key={title}
                aria-pressed={i === demo}
                onClick={() => {
                  setDemo(i);
                  setFrame(0);
                  setPlaying(true);
                }}
              >
                <Icon size={17} />
                {title}
              </button>
            );
          })}
        </div>
      </div>
      <div className={s.stage}>
        <div className={s.transcript}>
          <small>
            <Mic size={16} /> Simulated voice demo
          </small>
          <div aria-live="polite" aria-atomic="true">
            <h3>“{command}”</h3>
            <div className={s.result}>
              {result && (
                <>
                  <Check size={17} />
                  {result}
                </>
              )}
            </div>
          </div>
          <button
            onClick={() => {
              if (done) setFrame(0);
              setPlaying(done || !playing);
            }}
          >
            <Control size={17} />
            {done ? "Replay" : playing ? "Pause" : "Play demo"}
          </button>
        </div>
        <div className={s.window} aria-label={product.name + " demo window"}>
          <header>
            {current.windowTitle}
            <span>−　□　×</span>
          </header>
          {rows.map((row, i) => (
            <div key={row} className={i === highlight ? s.mark : undefined}>
              {row}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
