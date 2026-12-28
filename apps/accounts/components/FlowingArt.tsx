"use client";

import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";

const Dithering = dynamic(() => import("@paper-design/shaders-react").then((all) => all.Dithering), { ssr: false });

const CALM = "(prefers-reduced-motion: reduce)";
const listen = (tell: () => void) => {
  const query = window.matchMedia(CALM);
  query.addEventListener("change", tell);
  return () => query.removeEventListener("change", tell);
};

/** The flowing green of the Xenode sign-in. It flows quicker under the mouse, and stands still for those who want less movement. */
export function FlowingArt({ quick }: { quick: boolean }) {
  const calm = useSyncExternalStore(listen, () => window.matchMedia(CALM).matches, () => true);
  return (
    <div className="flowing-art" aria-hidden="true">
      <Dithering
        colorBack="#00000000"
        colorFront="#7cb686"
        shape="warp"
        type="4x4"
        speed={calm ? 0 : quick ? 0.6 : 0.2}
        minPixelRatio={1}
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}
