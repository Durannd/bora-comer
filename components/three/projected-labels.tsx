"use client";

// Rótulos HTML que acompanham pontos 3D sem criar roots React extras (drei <Html> cria uma
// root por rótulo, o que conflita com o StrictMode do React 19). A cada frame projetamos a
// posição 3D para a tela e movemos o elemento DOM via style, sem re-render.
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, type RefObject } from "react";
import * as THREE from "three";

export type Anchor = { id: string; position: [number, number, number] };

export function ProjectedLabels({ anchors, elements }: { anchors: Anchor[]; elements: RefObject<Map<string, HTMLElement>> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  const camPos = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    camera.getWorldPosition(camPos);
    for (const a of anchors) {
      const el = elements.current?.get(a.id);
      if (!el) continue;
      v.set(a.position[0], a.position[1], a.position[2]);
      const distance = v.distanceTo(camPos);
      v.project(camera);
      if (v.z > 1) {
        el.style.visibility = "hidden";
        continue;
      }
      const x = ((v.x + 1) / 2) * size.width;
      const y = ((1 - v.y) / 2) * size.height;
      // Mais perto da câmera = um pouco maior e por cima.
      const scale = THREE.MathUtils.clamp(11 / distance, 0.75, 1.25);
      el.style.visibility = "visible";
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) scale(${scale})`;
      // Faixa baixa (1–30) e o contêiner da cena é `isolate`: os rótulos nunca passam por cima de um
      // diálogo/modal (z-50), como o do QR code.
      el.style.zIndex = String(THREE.MathUtils.clamp(Math.round(30 - distance), 1, 30));
    }
  });
  return null;
}

/** Callback ref que registra o elemento no Map compartilhado. */
export function registerLabel(elements: RefObject<Map<string, HTMLElement>>, id: string) {
  return (el: HTMLElement | null) => {
    if (!elements.current) return;
    if (el) elements.current.set(id, el);
    else elements.current.delete(id);
  };
}
