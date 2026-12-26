"use client";

import { useSyncExternalStore } from "react";
import { Check, Monitor, Moon, Palette, Pipette, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { setAccent, useAccent, xenodeGreen } from "../../theme-provider";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const modes = [
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "light", label: "Light", Icon: Sun },
  { value: "system", label: "System", Icon: Monitor },
];

const accents = [
  { name: "Xenode Green", color: xenodeGreen },
  { name: "Imperial Blue", color: "#1664ff" },
  { name: "Deep Navy", color: "#284774" },
  { name: "Violet", color: "#ab86ed" },
  { name: "Rose", color: "#ed87a3" },
  { name: "Neutral", color: "#aaaaaa" },
];

const subscribe = () => () => {};

export function AccentPicker() {
  const color = useAccent();
  const preset = accents.find((entry) => entry.color === color);
  return (
    <div className="xenode-colors" role="group" aria-label="Accent color">
      <div className="xenode-color-label">
        Color <span>{preset?.name ?? color.toUpperCase()}</span>
      </div>
      <div className="xenode-swatches">
        {accents.map((entry) => (
          <button
            key={entry.color}
            type="button"
            onClick={() => setAccent(entry.color)}
            title={entry.name}
            aria-label={entry.name}
            aria-pressed={color === entry.color}
            style={{ backgroundColor: entry.color }}
          >
            {color === entry.color && (
              <Check
                size={15}
                strokeWidth={3}
                color={
                  entry.color === "#284774" || entry.color === "#1664ff"
                    ? "white"
                    : "black"
                }
              />
            )}
          </button>
        ))}
        <label
          className="xenode-custom"
          title="Custom color"
          data-active={!preset}
        >
          <Pipette size={14} />
          <input
            type="color"
            aria-label="Custom color"
            value={color}
            onChange={(event) => setAccent(event.currentTarget.value)}
          />
        </label>
      </div>
    </div>
  );
}

type AppearanceProps = { showAccent?: boolean };

export function Appearance({ showAccent = true }: AppearanceProps) {
  const { theme, setTheme } = useTheme();
  const mode = useSyncExternalStore(
    subscribe,
    () => theme,
    () => "dark",
  );
  return (
    <div className="xenode-appearance">
      <div className="xenode-modes" role="group" aria-label="Mode">
        {modes.map(({ value, label, Icon }) => (
          <button
            type="button"
            key={value}
            onClick={() => setTheme(value)}
            aria-pressed={mode === value}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      {showAccent && <AccentPicker />}
    </div>
  );
}

export function ThemeMenu({ showAccent = true }: AppearanceProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="xenode-appearance-trigger"
          aria-label="Change appearance"
          title="Change appearance"
        >
          <Palette size={17} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        collisionPadding={12}
        aria-label="Appearance"
        className="xenode-appearance-panel"
      >
        <h2>Appearance</h2>
        <Appearance showAccent={showAccent} />
      </PopoverContent>
    </Popover>
  );
}
