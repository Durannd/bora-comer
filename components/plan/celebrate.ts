// Explosão de confete em CSS/WAAPI, sem dependência. Respeita prefers-reduced-motion.
import { prefersReducedMotion } from "./types";

const COLORS = ["var(--ember)", "var(--mustard)", "var(--basil)", "#f97316", "#7c3aed"];

export function celebrate(origin?: HTMLElement | null, big = false): void {
  if (typeof document === "undefined" || prefersReducedMotion()) return;
  const rect = origin?.getBoundingClientRect();
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 3;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "60", overflow: "hidden" });
  document.body.appendChild(layer);
  const count = big ? 70 : 28;
  const animations: Animation[] = [];
  for (let i = 0; i < count; i++) {
    const piece = document.createElement("span");
    const size = 5 + Math.random() * 6;
    Object.assign(piece.style, {
      position: "absolute",
      left: `${x}px`,
      top: `${y}px`,
      width: `${size}px`,
      height: `${size * (Math.random() > 0.5 ? 1 : 2.2)}px`,
      background: COLORS[i % COLORS.length],
      borderRadius: Math.random() > 0.6 ? "999px" : "2px",
    });
    layer.appendChild(piece);
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const dist = (big ? 180 : 90) + Math.random() * (big ? 220 : 110);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - (big ? 120 : 60);
    animations.push(
      piece.animate(
        [
          { transform: "translate(-50%, -50%) scale(0.4) rotate(0deg)", opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) scale(1) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.55 },
          { transform: `translate(${dx * 1.1}px, ${dy + 160}px) scale(0.8) rotate(${Math.random() * 720}deg)`, opacity: 0 },
        ],
        { duration: (big ? 1600 : 1000) + Math.random() * 500, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" },
      ),
    );
  }
  Promise.allSettled(animations.map((a) => a.finished)).then(() => layer.remove());
}
