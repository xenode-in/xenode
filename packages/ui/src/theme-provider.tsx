"use client";

import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

export const xenodeGreen = "#7cb686";
const key = "xenode-accent";
const valid = /^#[0-9a-f]{6}$/;

// Only a validated hex color can become a CSS value. Apply the saved color
// before the first paint, alongside next-themes' mode initialization.
const bootstrap = `try {
  const color = localStorage.getItem("${key}");
  if (${valid}.test(color) && color !== "${xenodeGreen}") {
    document.documentElement.style.setProperty("--custom-color", color);
    document.documentElement.dataset.accent = "custom";
  }
} catch {}`;

function applyAccent(value: string | null) {
  const root = document.documentElement;
  if (value && valid.test(value) && value !== xenodeGreen) {
    root.style.setProperty("--custom-color", value);
    root.dataset.accent = "custom";
  } else {
    root.style.removeProperty("--custom-color");
    delete root.dataset.accent;
  }
  window.dispatchEvent(new Event(key));
}

export function setAccent(color: string) {
  if (!valid.test(color)) return;
  applyAccent(color);
  try {
    localStorage.setItem(key, color);
  } catch {
    // A browser blocking persistence can still use the picker in this tab.
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(key, listener);
  return () => window.removeEventListener(key, listener);
}

export function useAccent() {
  return useSyncExternalStore(
    subscribe,
    () =>
      document.documentElement.style.getPropertyValue("--custom-color") ||
      xenodeGreen,
    () => xenodeGreen,
  );
}

function Preferences() {
  const { theme, setTheme } = useTheme();
  useEffect(() => {
    if (theme && !["dark", "light", "system"].includes(theme)) setTheme("dark");
  }, [theme, setTheme]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) applyAccent(event.newValue);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  return null;
}

export function ThemeProvider({
  children,
  nonce,
}: {
  children: ReactNode;
  nonce?: string;
}) {
  return (
    <NextThemesProvider
      nonce={nonce}
      attribute="class"
      defaultTheme="dark"
      enableSystem
      disableTransitionOnChange
    >
      <script
        nonce={nonce}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: bootstrap }}
      />
      <Preferences />
      {children}
    </NextThemesProvider>
  );
}
