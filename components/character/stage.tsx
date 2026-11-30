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
 *   O GLB realista carrega pela rede: no Remotion, segure o frame com delayRender até `onReady`.
 * - Lógica pura (config → cena, pose por t) em ./rig.ts.
 */
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { normalizeConfig, type Expression } from "@/convex/lib/characterCatalog";
import { frameCharacter, type FramingFocus, type FramingInsets } from "@/convex/lib/characterFraming";
import type { CharacterConfig } from "@/convex/lib/contracts/character";
import type { MouthKey, UpperKey, Weights } from "@/convex/lib/faceFrame";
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

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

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
  /**
   * (D8) Rosto da fala por quadro (Reel, fala teste): formas de boca e parte de cima com peso (faceFrame) e a
   * piscada da atuação. Sem ele, a boca sai de `mouthOpen`/`talking`.
   */
  face?: { mouth: Weights<MouthKey>; upper: Weights<UpperKey>; blink?: number };
  /** (D8) Rosto por tempo no modo interativo (fala teste do criador): chamado a cada quadro com o relógio. */
  faceAt?: (t: number) => { mouth: Weights<MouthKey>; upper: Weights<UpperKey>; blink?: number } | null;
  /** Olha de leve para o cursor (só no modo interativo, sem `time`). */
  followPointer?: boolean;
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

export function CharacterRig({
  config,
  modelUrl,
  expression,
  weights,
  mouthOpen = 0,
  mouthSource,
  talking,
  time,
  face,
  faceAt,
  followPointer,
  onStatus,
}: RigProps) {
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
  const look = useRef({ x: 0, y: 0 });
  // "Pulinho" só quando troca o tipo de personagem (não a cada ajuste de slider/cor).
  const born = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const introKey = `${config.baseModel}:${config.parts?.especie ?? ""}`;

  const target = weights ?? expressionWeights(expression);
  const deterministic = time !== undefined;

  // Remotion: aplica a pose antes de cada render do frame (não depende do loop do canvas).
  useLayoutEffect(() => {
    if (!model || !deterministic) return;
    scaleModel(model, 1);
    applyPose(model, {
      t: time,
      weights: target,
      mouthOpen: talking ? talkCurve(time) : (mouthSource?.() ?? mouthOpen),
      dt: 1 / 30,
      mouthShapes: face?.mouth,
      upper: face?.upper,
      blink: face?.blink,
    });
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
    // Olhar segue o cursor devagar (amortecido); sem cursor, volta ao centro.
    const lk = look.current;
    const px = followPointer ? clamp(state.pointer.x, -1, 1) : 0;
    const py = followPointer ? clamp(state.pointer.y, -1, 1) : 0;
    const kl = 1 - Math.exp(-dt * 3);
    lk.x += (px * 0.6 - lk.x) * kl;
    lk.y += (py * 0.45 - lk.y) * kl;
    const fa = faceAt?.(t);
    applyPose(model, {
      t,
      weights: c,
      mouthOpen: mouth.current,
      dt: Math.min(dt, 1 / 20),
      look: lk,
      mouthShapes: fa?.mouth,
      upper: fa?.upper,
      blink: fa?.blink,
    });
  });

  return model ? <primitive object={model.group} /> : null;
}

/**
 * Luz de estúdio em três pontos: key quente alta à direita (com sombra), fill fria baixa à esquerda (rosto sem
 * "queixo escuro"), rebote quente do chão, dois rims atrás (um na cor da marca, `rim`) e um ambiente de softboxes
 * (Lightformers) para reflexos suaves na pele e nos olhos, sem HDR externo.
 */
export function CharacterLights({ shadows = true, rim = "#ffd2b0" }: { shadows?: boolean; rim?: string }) {
  return (
    <>
      <hemisphereLight args={["#fff4ea", "#e9c9ae", 0.7]} />
      <directionalLight
        position={[1.8, 2.6, 3.2]}
        intensity={2.1}
        color="#fff1e2"
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-radius={6}
        shadow-camera-left={-1.2}
        shadow-camera-right={1.2}
        shadow-camera-top={2}
        shadow-camera-bottom={-0.5}
      />
      <directionalLight position={[-2.6, 0.9, 2.6]} intensity={0.95} color="#e8efff" />
      <directionalLight position={[0, -1.2, 2]} intensity={0.35} color="#ffd9bd" />
      <directionalLight position={[-1.9, 2.4, -2.6]} intensity={1.9} color="#ffffff" />
      <directionalLight position={[2.2, 1.6, -2.4]} intensity={1.7} color={rim} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={1.3} position={[0.6, 1.6, 3]} scale={[3.2, 2.2, 1]} color="#fff4e8" />
        <Lightformer form="rect" intensity={0.7} position={[-3, 1, 0.5]} rotation-y={Math.PI / 2} scale={[3, 2, 1]} color="#e3edff" />
        <Lightformer form="rect" intensity={1.0} position={[3, 1, -1]} rotation-y={-Math.PI / 2} scale={[3, 2, 1]} color={rim} />
        <Lightformer form="ring" intensity={1.2} position={[0, 4, -2]} scale={2} color="#ffffff" />
        <Lightformer form="rect" intensity={0.5} position={[0, -1.5, 1]} rotation-x={-Math.PI / 2} scale={[4, 4, 1]} color="#ffe2cc" />
      </Environment>
    </>
  );
}

export type StageFocus = "rosto" | "corpo";

/**
 * Câmera para o modelo, pelas medidas reais (cabeça medida no osso Head do GLB, ou no boneco/mascote): ver
 * convex/lib/characterFraming.ts. Usada no criador, na miniatura e no Reel.
 */
export function cameraFor(
  model: Pick<CharacterModel, "height" | "headY" | "headR" | "group"> | null,
  focus: FramingFocus,
  fov = 30,
  aspect = 1,
  insets?: FramingInsets,
) {
  const f = frameCharacter(model ? { ...model, ...boxOf(model.group) } : {}, focus, fov, aspect, insets);
  return { target: new THREE.Vector3(...f.target), position: new THREE.Vector3(...f.position), distance: f.distance };
}

/** Topo e largura reais do modelo (orelhas, chapéu, braços), medidos uma vez por modelo. */
function boxOf(group: THREE.Object3D): { top: number; width: number } {
  const cached = group.userData.frameBox as { top: number; width: number } | undefined;
  if (cached) return cached;
  group.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(group);
  // A escala do "pulinho" de entrada (0,92..1) não entra na conta.
  const k = (group.userData.baseScale as number | undefined) ? group.scale.x / (group.userData.baseScale as number) : 1;
  const box = b.isEmpty() ? { top: 0, width: 0 } : { top: b.max.y / k, width: (b.max.x - b.min.x) / k };
  group.userData.frameBox = box;
  return box;
}

function CameraRig({ model, focus, safeArea }: { model: CharacterModel | null; focus: StageFocus; safeArea?: StageSafeArea }) {
  const camera = useThree((s) => s.camera);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const pxHeight = useThree((s) => s.size.height);
  const insetTop = safeArea ? safeArea.top / Math.max(1, pxHeight) : 0;
  const insetBottom = safeArea ? safeArea.bottom / Math.max(1, pxHeight) : 0;
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const ownTarget = useRef(new THREE.Vector3(0, 0.6, 0));
  const goal = useRef<{ target: THREE.Vector3; dist: number; active: boolean }>({
    target: new THREE.Vector3(0, 0.6, 0),
    dist: 3,
    active: true,
  });
  const height = model?.height;
  const headY = model?.headY;
  const headR = model?.headR;

  useEffect(() => {
    const g = goal.current;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 30;
    const f = cameraFor(model ? model : null, focus, fov, aspect, { top: insetTop, bottom: insetBottom });
    g.target.copy(f.target);
    g.dist = f.distance;
    g.active = true;
  }, [focus, height, headY, headR, aspect, camera, model, insetTop, insetBottom]);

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

/** Pixels cobertos por controles por cima do palco (barra em cima, expressões embaixo). */
export type StageSafeArea = { top: number; bottom: number };

export type CharacterStageProps = Omit<RigProps, "time" | "weights" | "onStatus"> & {
  size?: keyof typeof SIZES | number | "fill";
  interactive?: boolean;
  focus?: StageFocus;
  className?: string;
  onCanvas?: (canvas: HTMLCanvasElement) => void;
  onStatus?: (status: CharacterStatus) => void;
  /** Modelo pronto (ex.: o criador avisa quando o GLB não tem boca animável). */
  onModel?: (model: CharacterModel) => void;
  /** Fundo em gradiente (desligue para miniatura transparente). */
  background?: boolean;
  /** Controles por cima do palco: o personagem é enquadrado só na faixa livre. */
  safeArea?: StageSafeArea;
};

export function CharacterStage({
  size = "md",
  interactive = false,
  focus = "corpo",
  className,
  onCanvas,
  onStatus,
  onModel,
  background = true,
  safeArea,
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
        <CharacterLights rim={lighten(normalizeConfig(rig.config).colors.avental, 0.35)} />
        <CharacterRig
          followPointer={interactive}
          {...rig}
          onStatus={(s, m) => {
            setStatus(s);
            if (m) {
              setModel(m);
              onModel?.(m);
            }
            onStatus?.(s);
          }}
        />
        <ContactShadows position={[0, 0.001, 0]} opacity={0.5} scale={2.4} blur={2.2} far={1.2} resolution={512} color="#3b2414" />
        {interactive && (
          <OrbitControls
            makeDefault
            enablePan={false}
            enableDamping
            dampingFactor={0.08}
            minDistance={0.25}
            maxDistance={9}
            minPolarAngle={0.35}
            maxPolarAngle={Math.PI / 1.85}
          />
        )}
        <CameraRig model={model} focus={focus} safeArea={safeArea} />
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

// ---------- retrato (miniatura) ----------

/** Pose fixa do retrato: olhos abertos, cabeça quase de frente (o neutro e o "feliz" batem quadro a quadro). */
export const PORTRAIT_TIME = 2.6;

/**
 * Enquadramento de plano médio (cabeça e tronco): o MESMO no criador e nas miniaturas prontas. Boneco/mascote
 * mantêm o corte pela altura (as miniaturas prontas e as referências dos retratos por IA dependem dele); o avatar
 * realista mira a cabeça medida no osso Head (pela altura, a cabeça pequena saía no canto de cima).
 */
export function portraitFraming(model: Pick<CharacterModel, "height" | "headY" | "headR" | "group" | "kind">, fov = PORTRAIT_FOV) {
  if (model.kind === "proprio") return cameraFor(model, "retrato", fov, 1);
  const top = model.height * 1.13;
  const bottom = model.height * 0.3;
  const span = top - bottom;
  const dist = (span / 2 / Math.tan(((fov / 2) * Math.PI) / 180)) * 1.02;
  const y = (top + bottom) / 2;
  return { target: new THREE.Vector3(0, y, 0), position: new THREE.Vector3(dist * 0.16, y + span * 0.04, dist), distance: dist };
}

const PORTRAIT_FOV = 24;

function PortraitCamera({ model, onShot }: { model: CharacterModel | null; onShot?: (canvas: HTMLCanvasElement) => void }) {
  const camera = useThree((s) => s.camera);
  const canvas = useThree((s) => s.gl.domElement);
  const frames = useRef(-1);
  const done = useRef(false);
  useLayoutEffect(() => {
    if (!model) return;
    const f = portraitFraming(model);
    camera.position.copy(f.position);
    camera.lookAt(f.target);
    camera.updateProjectionMatrix();
    frames.current = 0;
  }, [model, camera]);
  // Espera uns quadros (ambiente e sombras assentam) e entrega o canvas para a captura.
  useFrame(() => {
    if (!model || done.current || frames.current < 0) return;
    frames.current++;
    if (frames.current >= 4) {
      done.current = true;
      onShot?.(canvas);
    }
  });
  return null;
}

export type CharacterPortraitProps = {
  config: CharacterConfig;
  modelUrl?: string | null;
  expression?: Expression;
  /** Lado do quadrado em px de CSS (o canvas sai em `size * dpr`). */
  size: number;
  dpr?: number;
  /** Canvas pronto (fundo transparente, plano médio, pose fixa): leia com toBlob/toDataURL. */
  onShot?: (canvas: HTMLCanvasElement) => void;
  onStatus?: (status: CharacterStatus) => void;
};

/**
 * Retrato do personagem para miniatura: fundo TRANSPARENTE (sem gradiente nem sombra de chão), plano médio,
 * luz de estúdio e pose fixa. Usado pelo criador ao salvar e para gerar as miniaturas prontas da demo.
 */
export function CharacterPortrait({ config, modelUrl, expression = "neutro", size, dpr = 1, onShot, onStatus }: CharacterPortraitProps) {
  const [model, setModel] = useState<CharacterModel | null>(null);
  const avental = normalizeConfig(config).colors.avental;
  return (
    <div style={{ width: size, height: size, background: "transparent" }}>
      <Canvas
        shadows="percentage"
        dpr={dpr}
        camera={{ fov: PORTRAIT_FOV, position: [0, 1, 4], near: 0.05, far: 50 }}
        gl={{
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
        style={{ background: "transparent" }}
      >
        <CharacterLights rim={lighten(avental, 0.35)} />
        <CharacterRig
          config={config}
          modelUrl={modelUrl}
          expression={expression}
          time={PORTRAIT_TIME}
          onStatus={(s, m) => {
            if (m) setModel(m);
            onStatus?.(s);
          }}
        />
        <PortraitCamera model={model} onShot={onShot} />
      </Canvas>
    </div>
  );
}
