"use client";

// Radar de tendências em 3D. Distância do centro = 1 - score (quanto mais perto, melhor),
// setor = tipo de sinal, altura = relevância, tamanho = velocidade. Descartadas ficam na borda, apagadas.
import { Line, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { ProjectedLabels, registerLabel, type Anchor } from "./projected-labels";

export type RadarTrend = {
  id: string;
  label: string;
  kind: "busca" | "data" | "clima" | "evento" | "nicho" | "social";
  score: number;
  velocity: number;
  relevance: number;
  status: "ativa" | "descartada" | "usada";
  hoursLeft: number;
};

export const KIND_ORDER: RadarTrend["kind"][] = ["data", "clima", "evento", "busca", "social", "nicho"];
export const KIND_COLOR: Record<RadarTrend["kind"], string> = {
  data: "#c2410c",
  clima: "#1d6fa5",
  evento: "#9f1239",
  busca: "#6b3fa0",
  social: "#8a5a12",
  nicho: "#2f7d4f",
};
export const KIND_SHORT: Record<RadarTrend["kind"], string> = {
  data: "Datas",
  clima: "Clima",
  evento: "Eventos",
  busca: "Buscas",
  social: "Social",
  nicho: "Nicho",
};

const MAX_R = 4;
const SECTOR = (Math.PI * 2) / KIND_ORDER.length;

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function place(t: RadarTrend, slot: number): { x: number; z: number; y: number; angle: number } {
  const sector = KIND_ORDER.indexOf(t.kind);
  // Espalha as tendências do mesmo tipo pelo setor (slot ∈ [0,1]) com um leve ruído estável.
  const jitter = 0.14 + slot * 0.72 + ((hash(t.id) % 100) / 100 - 0.5) * 0.06;
  const angle = (sector + jitter) * SECTOR;
  const r = t.status === "descartada" ? MAX_R - 0.25 : 0.55 + (1 - Math.min(1, t.score)) * (MAX_R - 1);
  const y = t.status === "descartada" ? 0.15 : 0.25 + t.relevance * 0.85;
  return { x: Math.cos(angle) * r, z: Math.sin(angle) * r, y, angle };
}

function Blip({
  trend,
  slot,
  selected,
  hovered,
  sweep,
  reducedMotion,
  onHover,
  onSelect,
}: {
  trend: RadarTrend;
  slot: number;
  selected: boolean;
  hovered: boolean;
  sweep: React.RefObject<number>;
  reducedMotion: boolean;
  onHover: (hover: { id: string; x: number; y: number } | null) => void;
  onSelect: (id: string) => void;
}) {
  const p = useMemo(() => place(trend, slot), [trend, slot]);
  const sphere = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.Mesh>(null);
  const dropped = trend.status === "descartada";
  const color = dropped ? "#b9ada1" : KIND_COLOR[trend.kind];
  const base = 0.11 + trend.velocity * 0.16;
  const urgent = !dropped && trend.hoursLeft > 0 && trend.hoursLeft < 48;

  useFrame((state, delta) => {
    if (!sphere.current) return;
    // Pulso quando o feixe do radar passa pelo ponto.
    let diff = (sweep.current - p.angle) % (Math.PI * 2);
    if (diff < 0) diff += Math.PI * 2;
    const ping = reducedMotion || dropped ? 0 : Math.max(0, 1 - diff / 0.9);
    const target = base * (1 + ping * 0.6 + (hovered || selected ? 0.5 : 0));
    sphere.current.scale.setScalar(THREE.MathUtils.damp(sphere.current.scale.x, target / 0.15, 12, delta));
    if (halo.current) {
      const m = halo.current.material as THREE.MeshBasicMaterial;
      const urgentPulse = urgent && !reducedMotion ? 0.25 + (Math.sin(state.clock.elapsedTime * 4) + 1) * 0.2 : 0;
      m.opacity = Math.max(ping * 0.5, urgentPulse, selected ? 0.55 : 0);
    }
  });

  return (
    <group position={[p.x, 0, p.z]}>
      {/* haste */}
      <mesh position={[0, p.y / 2, 0]}>
        <cylinderGeometry args={[0.012, 0.012, p.y, 6]} />
        <meshBasicMaterial color={color} transparent opacity={dropped ? 0.25 : 0.5} />
      </mesh>
      {/* sombra no disco */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[base * 0.9, 20]} />
        <meshBasicMaterial color={color} transparent opacity={dropped ? 0.15 : 0.35} />
      </mesh>
      <mesh ref={halo} position={[0, p.y, 0]}>
        <sphereGeometry args={[0.34, 20, 20]} />
        <meshBasicMaterial color={urgent ? "#ffb84d" : color} transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh
        ref={sphere}
        position={[0, p.y, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover({ id: trend.id, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY });
          document.body.style.cursor = "pointer";
        }}
        onPointerMove={(e) => onHover({ id: trend.id, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY })}
        onPointerOut={() => {
          onHover(null);
          document.body.style.cursor = "";
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(trend.id);
        }}
      >
        <sphereGeometry args={[0.15, 24, 24]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={dropped ? 0 : 0.55}
          roughness={0.35}
          transparent={dropped}
          opacity={dropped ? 0.55 : 1}
        />
      </mesh>
    </group>
  );
}

function Sweep({ angleRef, reducedMotion }: { angleRef: React.RefObject<number>; reducedMotion: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    if (!reducedMotion) angleRef.current = (angleRef.current + delta * 0.9) % (Math.PI * 2);
    // Setor desenhado de theta=-0.6 a 0; a borda líder fica em angleRef.
    if (mesh.current) mesh.current.rotation.z = angleRef.current;
  });
  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} scale={[1, -1, 1]}>
      <circleGeometry args={[MAX_R, 48, -0.6, 0.6]} />
      <meshBasicMaterial color="#e9a23b" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Grid() {
  const rings = [1.3, 2.3, 3.3, MAX_R];
  const spokes = useMemo(
    () =>
      KIND_ORDER.map((_, i) => {
        const a = i * SECTOR;
        return [new THREE.Vector3(0, 0.015, 0), new THREE.Vector3(Math.cos(a) * MAX_R, 0.015, Math.sin(a) * MAX_R)];
      }),
    [],
  );
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[MAX_R + 0.35, 72]} />
        <meshStandardMaterial color="#2b1d14" roughness={0.9} />
      </mesh>
      {rings.map((r) => (
        <mesh key={r} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <ringGeometry args={[r - 0.012, r + 0.012, 96]} />
          <meshBasicMaterial color="#e9a23b" transparent opacity={r === MAX_R ? 0.5 : 0.22} />
        </mesh>
      ))}
      {spokes.map((pts, i) => (
        <Line key={i} points={pts} color="#e9a23b" transparent opacity={0.18} lineWidth={1} />
      ))}
    </group>
  );
}

export default function TrendRadar3D({
  trends,
  selected,
  onSelect,
  reducedMotion,
}: {
  trends: RadarTrend[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  reducedMotion: boolean;
}) {
  const sweep = useRef(0);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const hovered = hover?.id ?? null;
  const tip = hover ? trends.find((t) => t.id === hover.id) : undefined;
  const slots = useMemo(() => {
    const byKind = new Map<string, string[]>();
    for (const t of [...trends].sort((a, b) => a.id.localeCompare(b.id))) byKind.set(t.kind, [...(byKind.get(t.kind) ?? []), t.id]);
    const out = new Map<string, number>();
    for (const ids of byKind.values()) ids.forEach((id, i) => out.set(id, ids.length === 1 ? 0.5 : i / (ids.length - 1)));
    return out;
  }, [trends]);
  const labelEls = useRef(new Map<string, HTMLElement>());
  const anchors: Anchor[] = useMemo(
    () => [
      ...KIND_ORDER.map((k, i) => {
        const a = (i + 0.5) * SECTOR;
        return { id: k, position: [Math.cos(a) * (MAX_R + 0.6), 0.1, Math.sin(a) * (MAX_R + 0.6)] as [number, number, number] };
      }),
    ],
    [],
  );
  return (
    <div className="relative isolate h-full w-full overflow-hidden">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 8.2, 8.6], fov: 40 }}
        onPointerMissed={() => onSelect(null)}
        aria-label="Radar de tendências em 3D"
      >
        <color attach="background" args={["#fbf7f2"]} />
        <hemisphereLight args={["#fff6ea", "#5a4030", 1.1]} />
        <directionalLight position={[4, 8, 5]} intensity={1.2} />
        <Grid />
        <Sweep angleRef={sweep} reducedMotion={reducedMotion} />
        {trends.map((t) => (
          <Blip
            key={t.id}
            trend={t}
            slot={slots.get(t.id) ?? 0.5}
            selected={selected === t.id}
            hovered={hovered === t.id}
            sweep={sweep}
            reducedMotion={reducedMotion}
            onHover={setHover}
            onSelect={onSelect}
          />
        ))}
        <OrbitControls enablePan={false} minDistance={8} maxDistance={15} minPolarAngle={0.2} maxPolarAngle={1.15} target={[0, 0, 0.4]} />
        <ProjectedLabels anchors={anchors} elements={labelEls} />
      </Canvas>
      {KIND_ORDER.map((k) => (
        <span
          key={k}
          ref={registerLabel(labelEls, k)}
          className="pointer-events-none absolute top-0 left-0 rounded-full px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap text-white"
          style={{ background: KIND_COLOR[k], visibility: "hidden" }}
        >
          {KIND_SHORT[k]}
        </span>
      ))}
      {hover && tip && <Tooltip trend={tip} x={hover.x} y={hover.y} />}
    </div>
  );
}

function Tooltip({ trend, x, y }: { trend: RadarTrend; x: number; y: number }) {
  const dropped = trend.status === "descartada";
  const urgent = !dropped && trend.hoursLeft > 0 && trend.hoursLeft < 48;
  return (
    <div
      className="pointer-events-none absolute z-10 w-max max-w-[240px] -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-lg bg-white px-3 py-2 shadow-lg ring-1 ring-black/5"
      style={{ left: x, top: y }}
      role="tooltip"
    >
      <p className="text-[11px] text-stone-500">
        {KIND_SHORT[trend.kind]}
        {dropped ? " · ignorada" : urgent ? ` · vence em ${Math.max(1, Math.round(trend.hoursLeft))}h` : ""}
      </p>
      <p className="text-sm leading-tight font-semibold text-stone-900">{trend.label}</p>
      {!dropped && <p className="mt-0.5 text-xs font-semibold text-orange-700">score {Math.round(trend.score * 100)} · clique para ver</p>}
    </div>
  );
}
