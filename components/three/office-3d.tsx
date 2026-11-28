"use client";

// Escritório virtual em 3D: cada agente numa mesa ao redor do "hub" da Maya.
// O estado vem do Convex (agentRuns) em tempo real; a cena só reflete os dados.
import { ContactShadows, OrbitControls, RoundedBox } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { AGENTS, type AgentKey } from "@/lib/agents";
import { ProjectedLabels, registerLabel, type Anchor } from "./projected-labels";

export type AgentState = {
  key: AgentKey;
  status: "idle" | "rodando" | "ok" | "erro";
  task?: string;
  line?: string;
};

const ORDER: AgentKey[] = ["lia", "theo", "davi", "radar", "vera", "nina", "maya"];
const RADIUS = 3.4;
const SCREEN = { idle: "#4a3a2e", rodando: "#ffb84d", ok: "#5fd38d", erro: "#ff5a5f" } as const;

function seatPosition(index: number): [number, number, number] {
  // Maya fica de frente para a câmera; os outros em arco atrás do hub.
  const angle = Math.PI / 2 + (index / ORDER.length) * Math.PI * 2;
  return [Math.cos(angle) * RADIUS, 0, Math.sin(angle) * RADIUS];
}

function Agent({
  agent,
  position,
  selected,
  reducedMotion,
  onSelect,
}: {
  agent: AgentState;
  position: [number, number, number];
  selected: boolean;
  reducedMotion: boolean;
  onSelect: (key: AgentKey) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const screen = useRef<THREE.MeshStandardMaterial>(null);
  const ring = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);
  const meta = AGENTS[agent.key];
  const working = agent.status === "rodando";
  // Mesa olhando para o centro.
  const rotationY = Math.atan2(-position[0], -position[2]);
  // Com frameloop "demand", hover/seleção/status pedem quadros até a animação assentar.
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [hovered, selected, agent.status, invalidate]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (body.current) {
      const bob = working && !reducedMotion ? Math.sin(t * 8 + position[0]) * 0.04 : 0;
      body.current.position.y = THREE.MathUtils.damp(body.current.position.y, bob, 8, delta);
      const target = hovered || selected ? 1.08 : 1;
      body.current.scale.setScalar(THREE.MathUtils.damp(body.current.scale.x, target, 10, delta));
      if (Math.abs(body.current.scale.x - target) > 0.002 || Math.abs(body.current.position.y - bob) > 0.002) state.invalidate();
    }
    if (screen.current) {
      const flicker =
        working && !reducedMotion ? 1.4 + Math.sin(t * 20) * 0.25 + Math.sin(t * 7.3) * 0.2 : agent.status === "idle" ? 0.15 : 0.9;
      screen.current.emissiveIntensity = flicker;
    }
    if (ring.current) {
      const mat = ring.current.material as THREE.MeshBasicMaterial;
      mat.opacity = working ? 0.45 + Math.sin(t * 4) * 0.25 : selected ? 0.6 : hovered ? 0.4 : 0.18;
      if (working && !reducedMotion) ring.current.rotation.z += delta * 1.5;
    }
  });

  return (
    <group ref={group} position={position} rotation={[0, rotationY, 0]}>
      {/* anel de status no chão */}
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0.35]}>
        <ringGeometry args={[0.85, 1.0, 48, 1, 0, Math.PI * 1.6]} />
        <meshBasicMaterial color={working ? "#ffb84d" : meta.color} transparent opacity={0.2} />
      </mesh>

      {/* mesa */}
      <RoundedBox args={[1.5, 0.08, 0.8]} radius={0.03} position={[0, 0.75, -0.35]} castShadow receiveShadow>
        <meshStandardMaterial color="#c9a27e" roughness={0.6} />
      </RoundedBox>
      {[-0.65, 0.65].map((x) => (
        <mesh key={x} position={[x, 0.37, -0.35]} castShadow>
          <boxGeometry args={[0.06, 0.74, 0.7]} />
          <meshStandardMaterial color="#8a6a50" />
        </mesh>
      ))}

      {/* monitor */}
      <group position={[0, 1.12, -0.55]}>
        <RoundedBox args={[0.9, 0.55, 0.05]} radius={0.02} castShadow>
          <meshStandardMaterial color="#23170f" roughness={0.4} />
        </RoundedBox>
        <mesh position={[0, 0, 0.03]}>
          <planeGeometry args={[0.8, 0.45]} />
          <meshStandardMaterial ref={screen} color="#000" emissive={SCREEN[agent.status]} emissiveIntensity={0.3} toneMapped={false} />
        </mesh>
        <mesh position={[0, -0.36, 0]}>
          <boxGeometry args={[0.08, 0.18, 0.05]} />
          <meshStandardMaterial color="#23170f" />
        </mesh>
      </group>

      {/* agente (corpo estilizado), clicável */}
      <group
        ref={body}
        position={[0, 0, 0.35]}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = "";
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(agent.key);
        }}
      >
        <mesh position={[0, 0.62, 0]} castShadow>
          <capsuleGeometry args={[0.26, 0.5, 8, 16]} />
          <meshStandardMaterial color={meta.color} roughness={0.5} />
        </mesh>
        <mesh position={[0, 1.32, 0]} castShadow>
          <sphereGeometry args={[0.24, 32, 32]} />
          <meshStandardMaterial color="#f3d9c0" roughness={0.6} />
        </mesh>
        {/* cadeira */}
        <mesh position={[0, 0.42, 0.28]} castShadow>
          <boxGeometry args={[0.6, 0.08, 0.5]} />
          <meshStandardMaterial color="#3a2a1e" />
        </mesh>
      </group>
    </group>
  );
}

/** Hub central: gira mais rápido e brilha quando há agentes trabalhando. */
function Hub({ activity, reducedMotion }: { activity: number; reducedMotion: boolean }) {
  const core = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  useFrame((state, delta) => {
    if (!core.current || !mat.current) return;
    const speed = reducedMotion ? 0 : 0.25 + activity * 0.6;
    core.current.rotation.y += delta * speed;
    core.current.rotation.x += delta * speed * 0.4;
    core.current.position.y = 1.25 + (reducedMotion ? 0 : Math.sin(state.clock.elapsedTime * 1.5) * 0.06);
    const glow = activity > 0 ? 1.6 : 0.35;
    mat.current.emissiveIntensity = THREE.MathUtils.damp(mat.current.emissiveIntensity, glow, 4, delta);
    if (Math.abs(mat.current.emissiveIntensity - glow) > 0.01) state.invalidate();
  });
  return (
    <group>
      <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.9, 1, 0.9, 48]} />
        <meshStandardMaterial color="#e9dccd" roughness={0.7} />
      </mesh>
      <mesh ref={core} position={[0, 1.25, 0]}>
        <icosahedronGeometry args={[0.38, 1]} />
        <meshStandardMaterial ref={mat} color="#c2410c" emissive="#e9a23b" emissiveIntensity={0.35} flatShading toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Pacotes de dados indo de cada agente ativo até o hub (handoff entre agentes). */
function Packets({ sources, reducedMotion }: { sources: Array<[number, number, number]>; reducedMotion: boolean }) {
  const COUNT = 3;
  const refs = useRef<Array<THREE.Mesh | null>>([]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    sources.forEach((src, s) => {
      for (let i = 0; i < COUNT; i++) {
        const mesh = refs.current[s * COUNT + i];
        if (!mesh) continue;
        const p = reducedMotion ? 0.5 : (t * 0.45 + i / COUNT + s * 0.17) % 1;
        // arco quadrático: mesa → hub, subindo no meio
        tmp.set(src[0] * (1 - p) * 0.82, 1.2 + Math.sin(p * Math.PI) * 1.1, src[2] * (1 - p) * 0.82);
        mesh.position.copy(tmp);
        mesh.scale.setScalar(0.6 + Math.sin(p * Math.PI) * 0.6);
      }
    });
  });
  return (
    <>
      {sources.flatMap((_, s) =>
        Array.from({ length: COUNT }, (_, i) => (
          <mesh
            key={`${s}-${i}`}
            ref={(el) => {
              refs.current[s * COUNT + i] = el;
            }}
          >
            <sphereGeometry args={[0.07, 12, 12]} />
            <meshBasicMaterial color="#ffb84d" toneMapped={false} />
          </mesh>
        )),
      )}
    </>
  );
}

/** Em telas estreitas (celular) abre o campo de visão para o disco caber na largura. */
function ResponsiveFov() {
  const get = useThree((s) => s.get);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  useEffect(() => {
    const { camera, invalidate } = get();
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const BASE = 38;
    const REF_ASPECT = 1.5;
    const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE / 2)) * REF_ASPECT);
    camera.fov = aspect >= REF_ASPECT ? BASE : Math.min(62, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfH) / aspect)));
    camera.updateProjectionMatrix();
    invalidate();
  }, [get, aspect]);
  return null;
}

export default function Office3D({
  agents,
  selected,
  onSelect,
  reducedMotion,
}: {
  agents: AgentState[];
  selected: AgentKey | null;
  onSelect: (key: AgentKey | null) => void;
  reducedMotion: boolean;
}) {
  const byKey = new Map(agents.map((a) => [a.key, a]));
  const seats = ORDER.map((key, i) => ({ agent: byKey.get(key) ?? { key, status: "idle" as const }, position: seatPosition(i) }));
  const active = seats.filter((s) => s.agent.status === "rodando" && s.agent.key !== "maya");
  const activity = seats.filter((s) => s.agent.status === "rodando").length;

  const labelEls = useRef(new Map<string, HTMLElement>());
  // Fora da tela, a cena para de desenhar; parada (ninguém trabalhando), só desenha quando algo muda.
  const wrapper = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = wrapper.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "100px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const animating = activity > 0 && !reducedMotion;
  const frameloop = !visible ? "never" : animating ? "always" : "demand";
  const anchors: Anchor[] = seats.map((st) => {
    const r = Math.atan2(-st.position[0], -st.position[2]);
    return { id: st.agent.key, position: [st.position[0] + Math.sin(r) * 0.35, 2.0, st.position[2] + Math.cos(r) * 0.35] };
  });

  return (
    <div ref={wrapper} className="relative isolate h-full w-full overflow-hidden">
      <Canvas
        frameloop={frameloop}
        shadows="percentage"
        dpr={[1, 2]}
        // Câmera mais baixa e mais longe: o disco do chão cabe inteiro (antes a borda da frente era cortada).
        camera={{ position: [0, 5.6, 13], fov: 38 }}
        onPointerMissed={() => onSelect(null)}
        aria-label="Escritório virtual em 3D com os agentes"
      >
        <color attach="background" args={["#fbf7f2"]} />
        <fog attach="fog" args={["#fbf7f2", 14, 24]} />
        <hemisphereLight args={["#fff6ea", "#c9a27e", 0.9]} />
        <directionalLight position={[5, 9, 6]} intensity={1.6} castShadow shadow-mapSize={[1024, 1024]} />

        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[6.2, 64]} />
          <meshStandardMaterial color="#f3ebe1" roughness={1} />
        </mesh>
        <ContactShadows position={[0, 0.005, 0]} opacity={0.35} scale={14} blur={2.4} far={4} />

        <ResponsiveFov />
        <Hub activity={activity} reducedMotion={reducedMotion} />
        <Packets sources={active.map((s) => s.position)} reducedMotion={reducedMotion} />
        {seats.map((s) => (
          <Agent
            key={s.agent.key}
            agent={s.agent}
            position={s.position}
            selected={selected === s.agent.key}
            reducedMotion={reducedMotion}
            onSelect={onSelect}
          />
        ))}

        <OrbitControls
          makeDefault
          enablePan={false}
          minDistance={8}
          maxDistance={16}
          minPolarAngle={0.35}
          maxPolarAngle={1.2}
          // Sem giro automático: girar sozinho exigiria desenhar sem parar (a cena parada não gasta GPU).
          autoRotate={false}
          target={[0, 0.1, 0.8]}
        />
        <ProjectedLabels anchors={anchors} elements={labelEls} />
      </Canvas>
      {seats.map(({ agent }) => {
        const meta = AGENTS[agent.key];
        const working = agent.status === "rodando";
        return (
          <div
            key={agent.key}
            ref={registerLabel(labelEls, agent.key)}
            className="pointer-events-none absolute top-0 left-0 flex origin-bottom flex-col items-center whitespace-nowrap select-none"
            style={{ visibility: "hidden" }}
          >
            {working && (
              <span className="mb-1 max-w-[220px] truncate rounded-md bg-white/95 px-2 py-0.5 text-[11px] text-stone-700 shadow">
                {agent.line ?? "trabalhando…"}
              </span>
            )}
            <span className="rounded-full px-2.5 py-0.5 text-[13px] font-semibold text-white shadow" style={{ background: meta.color }}>
              {meta.name}
              {working ? " ·  trabalhando" : agent.status === "erro" ? " · erro" : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}
