"use client";

/**
 * Palco reutilizável do personagem da marca.
 *
 * - `<CharacterStage config expression mouthOpen size />`: canvas pronto (luz de estúdio key/fill/rim, ambiente
 *   suave, ACES, sombra de contato, fundo em gradiente da cor `colors.fundo`). Opcionais: `modelUrl` (GLB próprio,
 *   estilo realista), `interactive` (órbita + zoom), `focus` ("rosto" | "corpo"), `talking` (boca falando sem
 *   áudio), `mouthSource` (função 0..1 lida a cada frame, ex.: volume do áudio), `onCanvas` (canvas para miniatura).
 *   Carregue com `next/dynamic` + `ssr:false` (three.js não roda no servidor).
 * - `<CharacterRig config ... time />`: só o personagem, SEM canvas — para usar dentro de outro <Canvas> ou do
 *   `<ThreeCanvas>` do @remotion/three. Com `time` (segundos = frame/fps) a pose é determinística e os pesos de
 *   expressão (`weights`) são usados como vieram (sem suavização). Junte com `<CharacterLights />`.
 *   VRM/GLB carregam pela rede: no Remotion, segure o frame com delayRender até `onReady`.
 * - Lógica pura (config → cena, pose por t) em ./rig.ts.
 */
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { normalizeConfig, type Expression } from "@/convex/lib/characterCatalog";
import type { CharacterConfig } from "@/convex/lib/contracts/character";
import {
  applyPose,
  buildCharacter,
  disposeCharacter,
  expressionWeights,
  isProcedural,
  loadCharacterModel,
  scaleModel,
  talkCurve,
  type CharacterModel,
  type ExpressionWeights,
} from "./rig";

export type CharacterStatus = "loading" | "ready" | "error";

type RigProps = {
  config: CharacterConfig;
  modelUrl?: string | null;
  expression?: Expression;
  /** Pesos explícitos (Remotion); sobrepõem `expression`. */
  weights?: ExpressionWeights;
  mouthOpen?: number;
  mouthSource?: () => number;
  talking?: boolean;
  /** Tempo em segundos (Remotion). Sem ele, usa o relógio do canvas. */
  time?: number;
  onStatus?: (status: CharacterStatus, model?: CharacterModel) => void;
};

/** Só o que muda a geometria (nome, voz e personalidade não reconstroem a cena). */
function sceneKey(config: CharacterConfig, modelUrl?: string | null): string {
  const c = normalizeConfig(config);
  return JSON.stringify({
    baseModel: c.baseModel,
    morphs: c.morphs,
    parts: c.parts,
    colors: c.colors,
    logoText: c.logoText ?? "",
    modelUrl: modelUrl ?? "",
  });
}

export function CharacterRig({ config, modelUrl, expression, weights, mouthOpen = 0, mouthSource, talking, time, onStatus }: RigProps) {
  const key = sceneKey(config, modelUrl);
  const procedural = useMemo(() => {
    const k = JSON.parse(key) as { modelUrl: string } & Partial<CharacterConfig>;
    const c = normalizeConfig(k);
    return isProcedural(c) ? buildCharacter(c) : null;
  }, [key]);
  const [loaded, setLoaded] = useState<{ key: string; model: CharacterModel } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const model = procedural ?? (loaded?.key === key ? loaded.model : null);
  const statusRef = useRef(onStatus);
  useEffect(() => {
    statusRef.current = onStatus;
  });

  useEffect(() => {
    if (procedural) return;
    let alive = true;
    const k = JSON.parse(key) as { modelUrl: string } & Partial<CharacterConfig>;
    statusRef.current?.("loading");
    loadCharacterModel(normalizeConfig(k), k.modelUrl || null)
      .then((m) => {
        if (alive) setLoaded({ key, model: m });
        else disposeCharacter(m);
      })
      .catch((error: unknown) => {
        console.error("personagem: falha ao carregar o modelo", error);
        if (alive) setFailed(key);
      });
    return () => {
      alive = false;
    };
  }, [key, procedural]);

  useEffect(() => () => disposeCharacter(procedural), [procedural]);
  useEffect(() => () => disposeCharacter(loaded?.model), [loaded]);
  useEffect(() => {
    if (model) statusRef.current?.("ready", model);
    else if (failed === key) statusRef.current?.("error");
  }, [model, failed, key]);

  // Suavização (só no modo interativo): expressões e boca entram/saem com amortecimento.
  const cur = useRef<ExpressionWeights>({ feliz: 0, surpreso: 0, piscadinha: 0 });
  const mouth = useRef(0);
  // "Pulinho" só quando troca o tipo de personagem (não a cada ajuste de slider/cor).
  const born = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const introKey = `${config.baseModel}:${config.parts?.especie ?? ""}`;

  const target = weights ?? expressionWeights(expression);
  const deterministic = time !== undefined;

  // Remotion: aplica a pose antes de cada render do frame (não depende do loop do canvas).
  useLayoutEffect(() => {
    if (!model || !deterministic) return;
    scaleModel(model, 1);
    applyPose(model, { t: time, weights: target, mouthOpen: talking ? talkCurve(time) : (mouthSource?.() ?? mouthOpen), dt: 1 / 30 });
  });

  useFrame((state, dt) => {
    if (!model || deterministic) return;
    const t = state.clock.elapsedTime;
    const k = 1 - Math.exp(-dt * 10);
    const c = cur.current;
    c.feliz += (target.feliz - c.feliz) * k;
    c.surpreso += (target.surpreso - c.surpreso) * k;
    c.piscadinha += (target.piscadinha - c.piscadinha) * k;
    const raw = talking ? talkCurve(t) : (mouthSource?.() ?? mouthOpen);
    mouth.current += (raw - mouth.current) * (1 - Math.exp(-dt * 22));
    // Entrada com "pulinho" quando o modelo troca.
    if (born.current.key !== introKey) born.current = { key: introKey, at: t };
    const age = Math.min(1, (t - born.current.at) / 0.45);
    scaleModel(model, (0.92 + 0.08 * age) * (1 + Math.sin(age * Math.PI) * 0.06 * (1 - age)));
    applyPose(model, { t, weights: c, mouthOpen: mouth.current, dt: Math.min(dt, 1 / 20) });
  });

  return model ? <primitive object={model.group} /> : null;
}

/** Luz de estúdio: key quente, fill fria, dois rims e um ambiente suave sem HDR externo. */
export function CharacterLights({ shadows = true }: { shadows?: boolean }) {
  return (
    <>
      <hemisphereLight args={["#fff6ec", "#c9b8a6", 0.45]} />
      <directionalLight
        position={[2.2, 3.6, 3]}
        intensity={2.3}
        color="#fff0de"
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-1.2}
        shadow-camera-right={1.2}
        shadow-camera-top={2}
        shadow-camera-bottom={-0.5}
      />
      <directionalLight position={[-3, 1.8, 2]} intensity={0.7} color="#dce8ff" />
      <directionalLight position={[-1.8, 2.6, -3]} intensity={2.2} color="#ffffff" />
      <directionalLight position={[2, 2, -2.5]} intensity={1.2} color="#ffe2c4" />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={1.6} position={[0, 2.5, 3]} scale={[4, 2, 1]} color="#fff4e8" />
        <Lightformer form="rect" intensity={0.9} position={[-3, 1, 0]} rotation-y={Math.PI / 2} scale={[3, 2, 1]} color="#e3edff" />
        <Lightformer form="rect" intensity={1.2} position={[3, 1, -1]} rotation-y={-Math.PI / 2} scale={[3, 2, 1]} color="#ffe6cc" />
        <Lightformer form="ring" intensity={1.4} position={[0, 4, -2]} scale={2} color="#ffffff" />
      </Environment>
    </>
  );
}

export type StageFocus = "rosto" | "corpo";

function CameraRig({ model, focus }: { model: CharacterModel | null; focus: StageFocus }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const ownTarget = useRef(new THREE.Vector3(0, 0.6, 0));
  const goal = useRef<{ target: THREE.Vector3; dist: number; active: boolean }>({
    target: new THREE.Vector3(0, 0.6, 0),
    dist: 3,
    active: true,
  });
  const height = model?.height ?? 1.25;
  const headY = model?.headY ?? 1;
  const realistic = model?.kind === "vrm" || model?.kind === "proprio";

  useEffect(() => {
    const g = goal.current;
    if (focus === "rosto") {
      g.target.set(0, headY, 0);
      // Boneco e mascote têm cabeção (proporção chibi); VRM/GLB têm cabeça "de gente".
      g.dist = realistic ? 0.95 : 1.75;
    } else {
      g.target.set(0, height * 0.5, 0);
      g.dist = Math.max(2.5, height * 2.45);
    }
    g.active = true;
  }, [focus, height, headY, realistic]);

  useFrame((_, dt) => {
    const g = goal.current;
    if (!g.active) return;
    const k = 1 - Math.exp(-dt * 5);
    const target = controls?.target ?? ownTarget.current;
    target.lerp(g.target, k);
    const dir = camera.position.clone().sub(target).normalize();
    if (dir.lengthSq() < 0.5) dir.set(0, 0.1, 1).normalize();
    camera.position.lerp(target.clone().addScaledVector(dir, g.dist), k);
    camera.lookAt(target);
    controls?.update();
    if (camera.position.distanceTo(target.clone().addScaledVector(dir, g.dist)) < 0.002 && target.distanceTo(g.target) < 0.002)
      g.active = false;
  });
  return null;
}

const SIZES = { sm: 180, md: 340, lg: 560 } as const;

function lighten(hex: string, k: number) {
  return `#${new THREE.Color(hex).lerp(new THREE.Color("#ffffff"), k).getHexString()}`;
}
function darken(hex: string, k: number) {
  return `#${new THREE.Color(hex).multiplyScalar(1 - k).getHexString()}`;
}

export type CharacterStageProps = Omit<RigProps, "time" | "weights" | "onStatus"> & {
  size?: keyof typeof SIZES | number | "fill";
  interactive?: boolean;
  focus?: StageFocus;
  className?: string;
  onCanvas?: (canvas: HTMLCanvasElement) => void;
  onStatus?: (status: CharacterStatus) => void;
  /** Fundo em gradiente (desligue para miniatura transparente). */
  background?: boolean;
};

export function CharacterStage({
  size = "md",
  interactive = false,
  focus = "corpo",
  className,
  onCanvas,
  onStatus,
  background = true,
  ...rig
}: CharacterStageProps) {
  const [model, setModel] = useState<CharacterModel | null>(null);
  const [status, setStatus] = useState<CharacterStatus>("loading");
  const fundo = normalizeConfig(rig.config).colors.fundo;
  const height = size === "fill" ? "100%" : typeof size === "number" ? size : SIZES[size];
  const bg = background
    ? `radial-gradient(120% 85% at 50% 28%, ${lighten(fundo, 0.55)} 0%, ${fundo} 52%, ${darken(fundo, 0.22)} 100%)`
    : undefined;

  return (
    <div
      className={className}
      style={{ position: "relative", width: "100%", height, background: bg, borderRadius: "inherit", overflow: "hidden" }}
    >
      <Canvas
        // PCFSoftShadowMap saiu do three: "percentage" (PCF) evita o aviso no console, como no escritório 3D.
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ fov: 30, position: [0.35, 0.9, 3.2], near: 0.05, far: 50 }}
        gl={{
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
        }}
        onCreated={({ gl }) => onCanvas?.(gl.domElement)}
      >
        <CharacterLights />
        <CharacterRig
          {...rig}
          onStatus={(s, m) => {
            setStatus(s);
            if (m) setModel(m);
            onStatus?.(s);
          }}
        />
        <ContactShadows position={[0, 0.001, 0]} opacity={0.42} scale={3} blur={2.4} far={1.4} resolution={512} color="#3b2414" />
        {interactive && (
          <OrbitControls
            makeDefault
            enablePan={false}
            enableDamping
            dampingFactor={0.08}
            minDistance={0.55}
            maxDistance={5}
            minPolarAngle={0.35}
            maxPolarAngle={Math.PI / 1.85}
          />
        )}
        <CameraRig model={model} focus={focus} />
      </Canvas>
      {status !== "ready" && (
        <div className="text-muted-foreground pointer-events-none absolute inset-0 grid place-items-center text-sm">
          {status === "error" ? "Não deu para carregar o personagem." : "Montando o personagem…"}
        </div>
      )}
    </div>
  );
}

export default CharacterStage;
