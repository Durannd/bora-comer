// Personagem 3D da marca (criador da frente D) dentro do Reel: o MESMO rig do Estúdio, com pose
// determinística por quadro (time = frame/fps) num <ThreeCanvas> do Remotion. O quadro só é capturado
// depois que o modelo (VRM/GLB pela rede) carrega. Plano médio: rosto + ombros, câmera fixa.
import { ThreeCanvas } from "@remotion/three";
import { useLayoutEffect, useRef, useState } from "react";
import { continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { CharacterConfig } from "../../../convex/lib/contracts/character";
import { CharacterLights, CharacterRig } from "../../character/stage";
import type { CharacterModel } from "../../character/rig";
import type { CharacterExpression } from "./character-layer";

/** Enquadramento fixo (sem animação de câmera): mesmo plano no gancho, no PiP e no cartão final. */
function Framing({ model }: { model: CharacterModel | null }) {
  const camera = useThree((s) => s.camera);
  const headY = model?.headY ?? 1;
  const height = model?.height ?? 1.25;
  const realistic = model?.kind === "vrm" || model?.kind === "proprio";
  useLayoutEffect(() => {
    // Gente de verdade (VRM/GLB) tem cabeça pequena: chega mais perto. Boneco/mascote têm cabeção.
    const target = new THREE.Vector3(0, headY - (realistic ? 0.14 : height * 0.1), 0);
    const dist = realistic ? 1.15 : Math.max(1.4, height * 1.3);
    camera.position.set(0.18, target.y + 0.08, dist);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }, [camera, headY, height, realistic]);
  return null;
}

export function Character3D({
  config,
  modelUrl,
  expression,
  mouthOpen,
  size,
  onFail,
}: {
  config: CharacterConfig;
  modelUrl?: string | null;
  expression: CharacterExpression;
  mouthOpen: number;
  size: number;
  /** Modelo não carregou: quem chamou volta para a miniatura 2D. */
  onFail?: () => void;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const [handle] = useState(() => delayRender("Carregando o personagem 3D", { timeoutInMilliseconds: 60_000 }));
  const [model, setModel] = useState<CharacterModel | null>(null);
  const released = useRef(false);
  const release = () => {
    if (released.current) return;
    released.current = true;
    continueRender(handle);
  };
  return (
    <ThreeCanvas
      width={size}
      height={size}
      camera={{ fov: 30, near: 0.05, far: 50, position: [0.18, 1, 2.2] }}
      gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      style={{ width: size, height: size }}
    >
      <CharacterLights shadows={false} />
      <CharacterRig
        config={config}
        modelUrl={modelUrl}
        expression={expression}
        mouthOpen={mouthOpen}
        time={frame / fps}
        onStatus={(status, m) => {
          if (status === "ready" && m) {
            setModel(m);
            release();
          } else if (status === "error") {
            onFail?.();
            release();
          }
        }}
      />
      <Framing model={model} />
    </ThreeCanvas>
  );
}
