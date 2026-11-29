"use client";

// Escritório pixel art (Beatriz): cada agente tem a própria mesa, na sala da sua área. Quem está trabalhando
// senta na mesa (monitor aceso + balão animado); quem terminou fica com um ✓; quem está em espera vai para a
// copa. Tudo vem das execuções reais (agentRuns): não há fala inventada nem passeio aleatório.
import { useEffect, useRef, useState } from "react";
import { AGENTS, type AgentKey } from "@/lib/agents";
import type { AgentPhase } from "@/lib/agent-status";
import { PixelSpriteShape } from "./pixel-sprite";

export type SceneAgent = { key: AgentKey; phase: AgentPhase; label: string };

type Point = { x: number; y: number };

/** Mesa (onde senta) e lugar na copa (onde espera) de cada agente. */
const PLACES: Record<AgentKey, { desk: Point; table: Point; copa: Point }> = {
  lia: { desk: { x: 148, y: 177 }, table: { x: 148, y: 133 }, copa: { x: 130, y: 660 } },
  theo: { desk: { x: 318, y: 177 }, table: { x: 318, y: 133 }, copa: { x: 215, y: 672 } },
  davi: { desk: { x: 612, y: 171 }, table: { x: 612, y: 127 }, copa: { x: 300, y: 660 } },
  radar: { desk: { x: 790, y: 171 }, table: { x: 790, y: 127 }, copa: { x: 385, y: 672 } },
  vera: { desk: { x: 142, y: 430 }, table: { x: 142, y: 453 }, copa: { x: 600, y: 660 } },
  nina: { desk: { x: 314, y: 430 }, table: { x: 314, y: 453 }, copa: { x: 690, y: 672 } },
  maya: { desk: { x: 784, y: 430 }, table: { x: 784, y: 453 }, copa: { x: 780, y: 660 } },
};
const KEYS = Object.keys(PLACES) as AgentKey[];

/** Salas com nome claro (e acento): o que se faz ali. */
const ROOMS: Array<{ x: number; y: number; label: string; who: AgentKey[] }> = [
  { x: 64, y: 72, label: "AVALIAÇÕES E CONCORRENTES", who: ["lia", "theo"] },
  { x: 516, y: 72, label: "DIAGNÓSTICO E TENDÊNCIAS", who: ["davi", "radar"] },
  { x: 64, y: 398, label: "PRESENÇA NAS IAS E POSTS", who: ["vera", "nina"] },
  { x: 520, y: 398, label: "COORDENAÇÃO", who: ["maya"] },
];

const PIXEL_FONT = "'Courier New', monospace";
const SCREEN: Record<AgentPhase, string> = { trabalhando: "#ffd36b", terminou: "#7fd69b", nao_terminou: "#f0a06a", espera: "#3a3f58" };
const SPEED = 190; // px por segundo ao andar

const inCopa = (p: Point) => p.y > 540;
const inTop = (p: Point) => p.y < 268;
const inBottom = (p: Point) => p.y > 375 && !inCopa(p);

/** Caminho até o corredor central (y=325), saindo pela porta da sala. */
function toCorridor(p: Point, lane: number): Point[] {
  const door = (p.x < 480 ? 425 : 625) + lane * 6;
  if (inTop(p)) return [{ x: door, y: 250 }, { x: door, y: 325 }];
  if (inBottom(p)) return [{ x: door, y: 392 }, { x: door, y: 325 }];
  // Copa: sobe pelo corredor estreito entre as salas de baixo.
  if (inCopa(p)) return [{ x: 480 + lane * 2, y: 600 }, { x: 480 + lane * 2, y: 325 }];
  return [];
}

function sameRoom(a: Point, b: Point) {
  if (inCopa(a) && inCopa(b)) return true;
  if (inTop(a) && inTop(b)) return a.x < 480 === b.x < 480;
  if (inBottom(a) && inBottom(b)) return a.x < 480 === b.x < 480;
  return false;
}

export function pathTo(start: Point, end: Point, lane = 0): Point[] {
  if (sameRoom(start, end)) return [end];
  return [...toCorridor(start, lane), ...toCorridor(end, lane).reverse(), end];
}

function Desk({ x, y, screen, working, reducedMotion }: { x: number; y: number; screen: string; working: boolean; reducedMotion: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-42" y="-12" width="84" height="39" fill="#694735" />
      <rect x="-38" y="-18" width="76" height="37" fill="#d3a671" />
      <rect x="-32" y="17" width="9" height="16" fill="#694735" />
      <rect x="25" y="17" width="9" height="16" fill="#694735" />
      <rect x="-25" y="-25" width="50" height="29" fill="#282a40" />
      <rect x="-21" y="-21" width="42" height="21" fill={screen} className={working && !reducedMotion ? "pixel-screen" : undefined} />
      {working && (
        <g fill="#6b4f1d">
          <rect x="-16" y="-17" width="20" height="3" />
          <rect x="-16" y="-11" width="28" height="3" />
          <rect x="-16" y="-5" width="14" height="3" />
        </g>
      )}
      <rect x="-4" y="4" width="8" height="7" fill="#282a40" />
      <rect x="-18" y="11" width="36" height="4" fill="#f4e8cd" />
    </g>
  );
}

/** Plaquinha na parede, sobre a mesa: de quem é e o que faz. A mesa vazia continua dizendo de quem é. */
function NamePlate({ agent, x, y }: { agent: AgentKey; x: number; y: number }) {
  const text = `${AGENTS[agent].name} · ${AGENTS[agent].role}`.toUpperCase();
  const w = text.length * 6.6 + 12;
  return (
    <g transform={`translate(${x} ${y})`} aria-hidden="true">
      <rect x={-w / 2} y="-10" width={w} height="15" fill="#fffdf5" stroke="#35304c" strokeWidth="2" />
      <rect x={-w / 2 + 4} y="-6" width="5" height="7" fill={AGENTS[agent].color} />
      <text x="5" y="1.5" textAnchor="middle" fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="10.5" fill="#35304c">
        {text}
      </text>
    </g>
  );
}

function Character({
  agent,
  target,
  selected,
  reducedMotion,
  lane,
  onSelect,
}: {
  agent: SceneAgent;
  target: Point;
  selected: boolean;
  reducedMotion: boolean;
  lane: number;
  onSelect: (key: AgentKey) => void;
}) {
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pos, setPos] = useState<{ p: Point; ms: number }>({ p: target, ms: 0 });
  const current = useRef(target);
  const tx = target.x;
  const ty = target.y;

  useEffect(() => {
    if (reducedMotion) return;
    const stops = pathTo(current.current, { x: tx, y: ty }, lane);
    let timer: number | undefined;
    let i = 0;
    const step = () => {
      const next = stops[i++];
      if (!next) return;
      const ms = Math.max(120, (Math.hypot(next.x - current.current.x, next.y - current.current.y) / SPEED) * 1000);
      current.current = next;
      setPos({ p: next, ms });
      timer = window.setTimeout(step, ms);
    };
    // Pequeno atraso por agente: ninguém sai andando em fila indiana.
    timer = window.setTimeout(step, 120 + (lane + 3) * 90);
    return () => window.clearTimeout(timer);
  }, [tx, ty, reducedMotion, lane]);

  const shown = reducedMotion ? target : pos.p;
  const walking = !reducedMotion && Math.hypot(pos.p.x - tx, pos.p.y - ty) > 2;
  const busy = agent.phase === "trabalhando";
  const atDesk = !inCopa(shown);
  const a = AGENTS[agent.key];

  return (
    <g
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${a.name}, ${a.role}: ${agent.label}`}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(agent.key);
        }
      }}
      onClick={() => onSelect(agent.key)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        transform: `translate(${shown.x}px, ${shown.y}px)`,
        transition: reducedMotion ? "none" : `transform ${pos.ms}ms linear`,
        cursor: "pointer",
        outline: "none",
      }}
    >
      <title>{`${a.name} (${a.role}): ${agent.label}`}</title>
      {/* Área de toque maior que o desenho. */}
      <rect x="-26" y="-84" width="52" height="92" fill="transparent" />
      <g className={busy && atDesk && !walking && !reducedMotion ? "pixel-working" : walking ? "pixel-walk" : ""}>
        <ellipse cy="4" rx="15" ry="5" fill="#372b40" opacity=".22" />
        <PixelSpriteShape agent={agent.key} />
      </g>
      {(selected || hover || focused) && (
        <rect x="-22" y="-58" width="44" height="64" fill="none" stroke={focused ? "#ffffff" : "#ffcf55"} strokeWidth="3" strokeDasharray="6 3" />
      )}
      <g transform="translate(0 -66)">
        <rect x="-30" y="-13" width="60" height="20" rx="4" fill={selected ? "#c2410c" : "#27243f"} />
        <text textAnchor="middle" y="1" fill="#fff" fontSize="11" fontFamily={PIXEL_FONT} fontWeight="bold">
          {a.name}
        </text>
      </g>
      {busy && !walking && (
        // Balão "pensando" com três pontinhos que acendem em sequência.
        <g transform="translate(24 -58)" aria-hidden="true">
          <rect x="0" y="-16" width="34" height="20" fill="#fffdf5" stroke="#35304c" strokeWidth="2" />
          <path d="M2 4 L-6 10 L8 4Z" fill="#fffdf5" stroke="#35304c" strokeWidth="2" strokeLinejoin="miter" />
          {[0, 1, 2].map((i) => (
            <rect
              key={i}
              x={6 + i * 9}
              y="-9"
              width="5"
              height="5"
              fill="#35304c"
              className={reducedMotion ? undefined : "pixel-dot"}
              style={{ animationDelay: `${i * 0.25}s` }}
            />
          ))}
        </g>
      )}
      {agent.phase === "terminou" && !walking && (
        <g transform="translate(20 -50)" aria-hidden="true">
          <rect x="0" y="-12" width="18" height="18" fill="#2f7d4f" stroke="#1d4d31" strokeWidth="2" />
          <path d="M4 -3 L8 1 L14 -7" fill="none" stroke="#fff" strokeWidth="3" />
        </g>
      )}
      {agent.phase === "nao_terminou" && !walking && (
        <g transform="translate(20 -50)" aria-hidden="true">
          <rect x="0" y="-12" width="18" height="18" fill="#e9a23b" stroke="#8a5a12" strokeWidth="2" />
          <rect x="7.5" y="-8" width="3" height="7" fill="#35304c" />
          <rect x="7.5" y="1" width="3" height="3" fill="#35304c" />
        </g>
      )}
    </g>
  );
}

export default function OfficePixel({
  agents,
  selected,
  onSelect,
  reducedMotion,
}: {
  agents: SceneAgent[];
  selected: AgentKey | null;
  onSelect: (key: AgentKey) => void;
  reducedMotion: boolean;
}) {
  const phaseOf = (key: AgentKey) => agents.find((a) => a.key === key)?.phase ?? "espera";
  return (
    <div className="relative w-full bg-[#21283e]">
      <style>{`
        @keyframes pixel-type { 0%,100% { transform: translateY(0); } 50% { transform: translateY(2px); } }
        @keyframes pixel-step { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        @keyframes pixel-dot { 0%,100% { opacity: .2; } 40% { opacity: 1; } }
        @keyframes pixel-screen { 0%,100% { opacity: 1; } 50% { opacity: .78; } }
        .pixel-working { animation: pixel-type .32s steps(2) infinite; }
        .pixel-walk { animation: pixel-step .5s steps(2) infinite; }
        .pixel-dot { animation: pixel-dot 1s steps(3) infinite; }
        .pixel-screen { animation: pixel-screen 1.2s steps(2) infinite; }
        @media (prefers-reduced-motion: reduce) { .pixel-working, .pixel-walk, .pixel-dot, .pixel-screen { animation: none; } }
      `}</style>
      <svg
        viewBox="0 0 960 720"
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label="Escritório dos agentes: quatro salas de trabalho e a copa, onde fica quem está em espera"
        className="block h-auto w-full"
        style={{ imageRendering: "pixelated" }}
      >
        <defs>
          <pattern id="floor-pixels" width="32" height="32" patternUnits="userSpaceOnUse">
            <rect width="32" height="32" fill="#e6d7bc" />
            <path d="M32 0H0V32" fill="none" stroke="#d5c3a7" strokeWidth="2" />
          </pattern>
        </defs>
        <rect width="960" height="720" fill="#28364d" />
        <rect x="28" y="31" width="904" height="500" fill="url(#floor-pixels)" stroke="#192c3d" strokeWidth="15" />
        <rect x="28" y="531" width="904" height="170" fill="url(#floor-pixels)" stroke="#192c3d" strokeWidth="15" />
        {/* Salas de trabalho */}
        <rect x="44" y="49" width="420" height="214" fill="#f1dfbc" />
        <rect x="496" y="49" width="418" height="214" fill="#ddeddf" />
        <rect x="44" y="378" width="411" height="136" fill="#e9d7ea" />
        <rect x="505" y="378" width="409" height="136" fill="#f7dfce" />
        <path d="M480 32V262 M462 379V521 M498 379V521 M28 278H355 M690 278H932 M28 365H355 M690 365H932" stroke="#594f66" strokeWidth="15" />
        <path d="M42 42H922 M42 521H430 M530 521H922 M42 42V700 M922 42V700 M42 700H922" stroke="#394458" strokeWidth="18" fill="none" />
        <rect x="358" y="267" width="334" height="100" fill="#c5cbd3" />
        {ROOMS.map((r) => (
          <g key={r.label}>
            <title>{r.who.map((k) => `${AGENTS[k].name}: ${AGENTS[k].description}`).join("\n")}</title>
            <text x={r.x} y={r.y} fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="15" fill="#47405d">
              {r.label}
            </text>
          </g>
        ))}
        {/* Copa: quem está em espera fica aqui. */}
        <rect x="48" y="545" width="864" height="146" fill="#f3e3c7" />
        <text x="64" y="572" fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="15" fill="#47405d">
          COPA · EM ESPERA
        </text>
        <g aria-hidden="true">
          {/* sofá */}
          <rect x="70" y="596" width="150" height="24" fill="#835a8f" />
          <rect x="77" y="587" width="136" height="21" fill="#c89ad2" />
          {/* balcão do café */}
          <rect x="250" y="590" width="120" height="30" fill="#b7794d" />
          <rect x="258" y="582" width="104" height="22" fill="#e3ae76" />
          <rect x="272" y="572" width="16" height="14" fill="#3b2a25" />
          <rect x="330" y="588" width="12" height="10" fill="#f6f1db" />
          {/* mesa de jogos */}
          <rect x="560" y="590" width="120" height="30" fill="#354c5e" />
          <rect x="567" y="584" width="106" height="22" fill="#65c3b5" />
          {/* estante */}
          <rect x="770" y="578" width="120" height="40" fill="#af7b59" />
          <rect x="778" y="584" width="20" height="12" fill="#c2410c" />
          <rect x="804" y="584" width="20" height="12" fill="#2f7d4f" />
          <rect x="830" y="584" width="20" height="12" fill="#1d4e89" />
        </g>
        {/* Plantas */}
        {[
          { x: 75, y: 112 },
          { x: 880, y: 112 },
          { x: 424, y: 482 },
          { x: 880, y: 482 },
        ].map((p, i) => (
          <g key={i} transform={`translate(${p.x} ${p.y})`} aria-hidden="true">
            <rect x="-11" y="1" width="22" height="15" fill="#b97753" />
            <rect x="-17" y="-17" width="34" height="24" fill="#5b9c75" />
            <rect x="-10" y="-26" width="20" height="18" fill="#80ba80" />
          </g>
        ))}
        {/* Mesa de reunião da Maya */}
        <g aria-hidden="true">
          <rect x="560" y="447" width="122" height="31" rx="3" fill="#a86c48" />
          <rect x="568" y="441" width="106" height="25" fill="#f1c282" />
          <rect x="579" y="447" width="28" height="10" fill="#b1d1dc" />
          <rect x="627" y="447" width="28" height="10" fill="#b1d1dc" />
        </g>
        {KEYS.map((key) => {
          const t = PLACES[key].table;
          const phase = phaseOf(key);
          return (
            <g key={key}>
              <Desk x={t.x} y={t.y} screen={SCREEN[phase]} working={phase === "trabalhando"} reducedMotion={reducedMotion} />
              <NamePlate agent={key} x={t.x} y={t.y - 36} />
            </g>
          );
        })}
        {agents.map((agent) => {
          const place = PLACES[agent.key];
          const atDesk = agent.phase !== "espera";
          return (
            <Character
              key={agent.key}
              agent={agent}
              target={atDesk ? place.desk : place.copa}
              selected={selected === agent.key}
              reducedMotion={reducedMotion}
              lane={KEYS.indexOf(agent.key) - 3}
              onSelect={onSelect}
            />
          );
        })}
      </svg>
    </div>
  );
}
