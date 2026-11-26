"use client";

import { useEffect, useState } from "react";

/** WebGL disponível e usuário sem preferência por movimento reduzido. */
export function use3DSupport() {
  const [state, setState] = useState<{ ready: boolean; webgl: boolean; reducedMotion: boolean }>({ ready: false, webgl: false, reducedMotion: false });
  useEffect(() => {
    let webgl = false;
    try {
      const canvas = document.createElement("canvas");
      webgl = Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
    } catch {
      webgl = false;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setState({ ready: true, webgl, reducedMotion: media.matches });
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return state;
}
