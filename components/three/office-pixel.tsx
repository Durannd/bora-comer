"use client";

import { useEffect, useRef, useState } from "react";
import { AGENTS, type AgentKey } from "@/lib/agents";
import type { AgentState } from "./office-3d";

type Point = { x: number; y: number };
type Placement = { desk: Point; free: Point; done: Point; room: string };

const PLACES: Record<AgentKey, Placement> = {
  lia: { desk: { x: 148, y: 177 }, free: { x: 132, y: 696 }, done: { x: 748, y: 690 }, room: "Atendimento" },
  theo: { desk: { x: 318, y: 177 }, free: { x: 185, y: 730 }, done: { x: 797, y: 714 }, room: "Atendimento" },
  davi: { desk: { x: 612, y: 171 }, free: { x: 565, y: 695 }, done: { x: 830, y: 680 }, room: "Criação" },
  radar: { desk: { x: 790, y: 171 }, free: { x: 623, y: 733 }, done: { x: 740, y: 743 }, room: "Criação" },
  vera: { desk: { x: 142, y: 430 }, free: { x: 365, y: 699 }, done: { x: 795, y: 750 }, room: "Operações" },
  nina: { desk: { x: 314, y: 430 }, free: { x: 426, y: 740 }, done: { x: 855, y: 735 }, room: "Operações" },
  maya: { desk: { x: 784, y: 430 }, free: { x: 804, y: 700 }, done: { x: 804, y: 700 }, room: "Estratégia" },
};

const PIXEL_FONT = "'Courier New', monospace";
const APPEARANCE: Record<AgentKey, { hair: string; skin: string; silhouette: "long" | "short" | "neutral" }> = {
  lia: { hair: "#513322", skin: "#ca8d65", silhouette: "long" },
  theo: { hair: "#292735", skin: "#bd825a", silhouette: "short" },
  davi: { hair: "#362e31", skin: "#ecc3a5", silhouette: "short" },
  radar: { hair: "#5b3e2d", skin: "#c9916f", silhouette: "neutral" },
  vera: { hair: "#302733", skin: "#ad7357", silhouette: "long" },
  nina: { hair: "#9b5936", skin: "#edc09a", silhouette: "long" },
  maya: { hair: "#332537", skin: "#d69b79", silhouette: "long" },
};
const CHAT: Record<AgentKey, [string, string]> = {
  lia: ["Posso revisar as avaliações.", "Aguardando novos feedbacks."],
  theo: ["Posso priorizar as respostas.", "Aguardando solicitações."],
  davi: ["Posso preparar um conteúdo.", "Disponível para criar."],
  radar: ["Posso pesquisar tendências.", "Aguardando uma pesquisa."],
  vera: ["Posso conferir os processos.", "Aguardando uma análise."],
  nina: ["Posso organizar o plano.", "Disponível para planejar."],
  maya: ["Posso coordenar a equipe.", "Aguardando uma missão."],
};
const MEETING_CHAT: Partial<Record<AgentKey, [string, string]>> = {
  lia: ["Podemos revisar os feedbacks?", "Levo os pontos para a equipe."],
  theo: ["Vamos definir prioridades.", "Eu organizo as próximas ações."],
  davi: ["E se testarmos outro formato?", "Posso preparar um rascunho."],
  maya: ["Vamos alinhar o próximo passo.", "Depois distribuímos as tarefas."],
};

const MEETING: Partial<Record<AgentKey, Point>> = {
  lia: { x: 741, y: 691 },
  theo: { x: 844, y: 691 },
  davi: { x: 741, y: 774 },
  maya: { x: 844, y: 774 },
};
const MEETING_SPEAKERS: AgentKey[] = ["lia", "theo", "davi", "maya"];

const LOUNGE_SPOTS: Point[][] = [
  [{ x: 132, y: 696 }, { x: 370, y: 713 }, { x: 556, y: 709 }],
  [{ x: 184, y: 728 }, { x: 422, y: 738 }, { x: 612, y: 733 }],
  [{ x: 562, y: 700 }, { x: 149, y: 727 }, { x: 384, y: 712 }],
  [{ x: 622, y: 735 }, { x: 194, y: 689 }, { x: 432, y: 741 }],
  [{ x: 365, y: 699 }, { x: 568, y: 737 }, { x: 161, y: 699 }],
  [{ x: 426, y: 738 }, { x: 617, y: 701 }, { x: 209, y: 731 }],
  [{ x: 802, y: 704 }, { x: 387, y: 742 }, { x: 573, y: 706 }],
];

function pathTo(start: Point, end: Point, lane = 0): Point[] {
  const centerX = 480 + lane * 12;
  const inLounge = (p: Point) => p.y > 565;
  if (inLounge(start) || inLounge(end)) {
    const roomDoor = (p: Point) => p.x < 250 ? 145 : p.x < 475 ? 365 : p.x < 690 ? 585 : 805;
    return [
      ...(inLounge(start) ? [{ x: roomDoor(start), y: 617 }, { x: roomDoor(start), y: 557 }] : []),
      ...(!inLounge(start) ? pathTo(start, { x: centerX, y: 330 }, lane) : []),
      { x: centerX, y: 540 },
      ...(!inLounge(end) ? [{ x: centerX, y: 330 }, ...pathTo({ x: centerX, y: 330 }, end, lane)] : [{ x: roomDoor(end) + lane * 2, y: 557 }, { x: roomDoor(end) + lane * 2, y: 617 }, end]),
    ];
  }
  const inRoom = (p: Point) => p.y < 268 || p.y > 375;
  const sameRoom = inRoom(start) && inRoom(end) &&
    (start.y < 268) === (end.y < 268) && (start.x < 480) === (end.x < 480);
  if (sameRoom || (!inRoom(start) && !inRoom(end))) return [end];
  const entryX = (end.x < 480 ? 425 : 625) + lane * 5;
  const exitX = (start.x < 480 ? 425 : 625) + lane * 5;
  const exitY = start.y < 268 ? 250 : 395;
  const entryY = end.y < 268 ? 250 : 395;
  return [
    ...(inRoom(start) ? [{ x: exitX, y: exitY }] : []),
    { x: exitX, y: 325 },
    { x: entryX, y: 325 },
    ...(inRoom(end) ? [{ x: entryX, y: entryY }] : []),
    end,
  ];
}

function Furniture({ x, y, monitor = true }: { x: number; y: number; monitor?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-42" y="-12" width="84" height="39" fill="#694735" />
      <rect x="-38" y="-18" width="76" height="37" fill="#d3a671" />
      <rect x="-32" y="17" width="9" height="16" fill="#694735" />
      <rect x="25" y="17" width="9" height="16" fill="#694735" />
      {monitor && (
        <g>
          <rect x="-25" y="-25" width="50" height="29" fill="#282a40" />
          <rect x="-21" y="-21" width="42" height="21" fill="#6cbcc6" />
          <rect x="-4" y="4" width="8" height="7" fill="#282a40" />
          <rect x="-18" y="11" width="36" height="4" fill="#f4e8cd" />
        </g>
      )}
    </g>
  );
}

function Character({
  agent,
  position,
  selected,
  reducedMotion,
  lane,
  onSelect,
}: {
  agent: AgentState;
  position: Point;
  selected: boolean;
  reducedMotion: boolean;
  lane: number;
  onSelect: (key: AgentKey) => void;
}) {
  const [hover, setHover] = useState(false);
  const busy = agent.status === "rodando";
  const shade = AGENTS[agent.key].color;
  const [currentPosition, setCurrentPosition] = useState(position);
  const currentRef = useRef(position);
  const destinationX = position.x;
  const destinationY = position.y;
  useEffect(() => {
    if (reducedMotion) return;
    const stops = pathTo(currentRef.current, { x: destinationX, y: destinationY }, lane);
    let next = 0;
    const travel = window.setInterval(() => {
      const point = stops[next];
      if (!point) {
        window.clearInterval(travel);
        return;
      }
      currentRef.current = point;
      setCurrentPosition(point);
      next += 1;
    }, 1050 + (lane + 3) * 140);
    return () => window.clearInterval(travel);
  }, [destinationX, destinationY, reducedMotion, lane]);
  const look = APPEARANCE[agent.key];
  const walking = Math.hypot(currentPosition.x - destinationX, currentPosition.y - destinationY) > 2;
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${AGENTS[agent.key].name}: ${busy ? "executando tarefa" : agent.status === "erro" ? "erro" : "disponível"}`}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(agent.key);
        }
      }}
      onClick={() => onSelect(agent.key)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        transform: `translate(${reducedMotion ? position.x : currentPosition.x}px, ${reducedMotion ? position.y : currentPosition.y}px)`,
        transition: reducedMotion ? "none" : "transform .75s linear",
        cursor: "pointer",
        outline: "none",
      }}
    >
      <title>{AGENTS[agent.key].name} — {agent.task ?? "Disponível"}</title>
      <g className={busy && !reducedMotion && !walking ? "pixel-working" : walking && !reducedMotion ? "pixel-walk" : ""}>
        <ellipse cy="4" rx="15" ry="5" fill="#372b40" opacity=".22" />
        <rect x={look.silhouette === "long" ? -12 : -10} y="-29" width={look.silhouette === "long" ? 24 : 20} height="20" fill={shade} />
        {look.silhouette === "long" && <path d="M-12 -13H12L16 0H-16Z" fill={shade} />}
        {look.silhouette === "neutral" && <rect x="-13" y="-21" width="26" height="4" fill="#e3b75e" />}
        <rect x="-13" y="-25" width="5" height="14" fill={shade} />
        <rect x="8" y="-25" width="5" height="14" fill={shade} />
        <rect x="-8" y="-9" width="6" height="12" fill="#343454" />
        <rect x="2" y="-9" width="6" height="12" fill="#343454" />
        <rect x="-11" y="-49" width="22" height="21" fill={look.skin} />
        {look.silhouette === "long" && <><rect x="-16" y="-50" width="6" height="28" fill={look.hair} /><rect x="10" y="-50" width="6" height="28" fill={look.hair} /></>}
        <rect x="-13" y="-51" width="26" height={look.silhouette === "short" ? 7 : 10} fill={look.hair} />
        <rect x="-6" y="-39" width="3" height="3" fill="#41302e" />
        <rect x="4" y="-39" width="3" height="3" fill="#41302e" />
      </g>
      {(selected || hover) && <rect x="-20" y="-56" width="40" height="59" fill="none" stroke="#ffcf55" strokeWidth="3" strokeDasharray="6 3" />}
      <g transform="translate(0 -66)">
        <rect x="-31" y="-13" width="62" height="20" rx="4" fill="#27243f" />
        <text textAnchor="middle" y="1" fill="#fff" fontSize="11" fontFamily={PIXEL_FONT} fontWeight="bold">
          {AGENTS[agent.key].name}{busy ? " ⚡" : agent.status === "erro" ? " !" : ""}
        </text>
      </g>
    </g>
  );
}

export default function OfficePixel({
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
  const working = agents.filter((agent) => agent.status === "rodando").length;
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (reducedMotion) return;
    const interval = window.setInterval(() => setTick((current) => current + 1), 4500);
    return () => window.clearInterval(interval);
  }, [reducedMotion]);
  const isMeeting = (key: AgentKey) => tick % 16 >= 10 && tick % 16 <= 13 && Boolean(MEETING[key]);
  const meetingSpeaker = MEETING_SPEAKERS[tick % MEETING_SPEAKERS.length];
  const speaker = agents.find((agent) => agent.key === selected) ??
    agents.find((agent) => agent.status === "erro") ??
    agents.find((agent) => agent.status === "rodando") ??
    agents.find((agent) => agent.status === "idle" && isMeeting(agent.key) && agent.key === meetingSpeaker) ??
    agents.find((agent, index) => agent.status === "idle" && (tick + index * 3) % 19 === 0);
  const speech = speaker?.status === "rodando"
    ? (speaker.line ? `Registro da tarefa: ${speaker.line}` : "Estou executando uma tarefa. Você pode acompanhar os registros clicando em mim.")
    : speaker?.status === "erro" ? "Preciso de ajuda: a última execução apresentou um erro."
    : speaker?.status === "ok" ? "A última tarefa foi concluída. Clique para ver o resultado."
    : speaker && isMeeting(speaker.key) ? MEETING_CHAT[speaker.key]?.[tick % 2]
    : speaker ? CHAT[speaker.key][tick % 2] : undefined;
  return (
    <div className="relative h-full w-full overflow-auto bg-[#21283e]">
      <style>{`
        @keyframes pixel-type { 0%,100% { transform: translateY(0); } 50% { transform: translateY(2px); } }
        @keyframes pixel-step { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        .pixel-working { animation: pixel-type .32s steps(2) infinite; }
        .pixel-walk { animation: pixel-step .5s steps(2) infinite; }
        @media (prefers-reduced-motion: reduce) { .pixel-working, .pixel-walk { animation: none; } }
      `}</style>
      <svg viewBox="0 0 960 850" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Escritório pixel art do Bora Comer com salas de trabalho, recepção, refeitório, jogos e reuniões" className="h-full min-h-[520px] w-full" style={{ imageRendering: "pixelated" }}>
        <defs>
          <pattern id="floor-pixels" width="32" height="32" patternUnits="userSpaceOnUse">
            <rect width="32" height="32" fill="#e6d7bc" />
            <path d="M32 0H0V32" fill="none" stroke="#d5c3a7" strokeWidth="2" />
          </pattern>
        </defs>
        <rect width="960" height="850" fill="#28364d" />
        <rect x="28" y="31" width="904" height="500" fill="url(#floor-pixels)" stroke="#192c3d" strokeWidth="15" />
        <rect x="28" y="531" width="904" height="279" fill="url(#floor-pixels)" stroke="#192c3d" strokeWidth="15" />
        <rect x="44" y="49" width="420" height="214" fill="#f1dfbc" />
        <rect x="496" y="49" width="418" height="214" fill="#ddeddf" />
        <rect x="44" y="378" width="420" height="136" fill="#e9d7ea" />
        <rect x="496" y="378" width="418" height="136" fill="#f7dfce" />
        <path d="M480 32V262 M480 379V532 M28 278H355 M690 278H932 M28 365H355 M690 365H932" stroke="#594f66" strokeWidth="15" />
        <path d="M42 42H922 M42 521H430 M530 521H922 M42 42V810 M922 42V810 M42 810H922" stroke="#394458" strokeWidth="18" fill="none" />
        <g fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="15" fill="#47405d">
          <text x="67" y="80">ATENDIMENTO &amp; FEEDBACK</text>
          <text x="522" y="80">CRIACAO &amp; TENDENCIAS</text>
          <text x="68" y="404">OPERACOES</text>
          <text x="523" y="404">SALA DE ESTRATEGIA</text>
        </g>
        <rect x="358" y="267" width="334" height="100" fill="#c5cbd3" />
        <rect x="48" y="589" width="201" height="204" fill="#f0d9e7" />
        <rect x="259" y="589" width="206" height="204" fill="#fbe6b9" />
        <rect x="476" y="589" width="212" height="204" fill="#d4eae2" />
        <rect x="699" y="589" width="213" height="204" fill="#d9daf1" />
        <path d="M254 590V792 M470 590V792 M693 590V792" stroke="#55465d" strokeWidth="9" />
        <path d="M43 584H104 M185 584H325 M404 584H537 M625 584H755 M846 584H919" stroke="#55465d" strokeWidth="11" />
        <g fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="14" fill="#47405d">
          <text x="76" y="620">SALA DE ESPERA</text>
          <text x="284" y="620">REFEITORIO</text>
          <text x="501" y="620">SALA DE JOGOS</text>
          <text x="724" y="620">REUNIOES</text>
        </g>
        <rect x="78" y="650" width="132" height="22" fill="#835a8f" />
        <rect x="85" y="641" width="118" height="21" fill="#c89ad2" />
        <rect x="95" y="752" width="100" height="12" fill="#a77c5a" />
        <rect x="307" y="654" width="113" height="44" fill="#b7794d" />
        <rect x="316" y="645" width="95" height="42" fill="#e3ae76" />
        <rect x="330" y="661" width="21" height="12" fill="#f6f1db" />
        <rect x="377" y="661" width="21" height="12" fill="#f6f1db" />
        <rect x="519" y="647" width="123" height="50" fill="#354c5e" />
        <rect x="526" y="654" width="108" height="30" fill="#65c3b5" />
        <rect x="539" y="663" width="24" height="6" fill="#fff3ad" />
        <rect x="589" y="663" width="23" height="6" fill="#fff3ad" />
        <rect x="741" y="646" width="130" height="26" fill="#af7b59" />
        <rect x="751" y="638" width="110" height="22" fill="#e0b47f" />
        <path d="M375 267V365 M416 267V365 M458 267V365 M500 267V365 M542 267V365 M584 267V365 M626 267V365 M668 267V365" stroke="#b2b8c4" strokeWidth="2" strokeDasharray="8 8" />
        <text x="527" y="295" fill="#596078" fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="13" textAnchor="middle">CORREDOR</text>
        {[{ x: 148, y: 133 }, { x: 318, y: 133 }, { x: 612, y: 127 }, { x: 790, y: 127 }, { x: 142, y: 453 }, { x: 314, y: 453 }, { x: 784, y: 453 }].map((p, i) => <Furniture key={i} x={p.x} y={p.y} />)}
        <g>
          <rect x="560" y="447" width="122" height="31" rx="3" fill="#a86c48" />
          <rect x="568" y="441" width="106" height="25" fill="#f1c282" />
          <rect x="579" y="447" width="28" height="10" fill="#b1d1dc" />
          <rect x="627" y="447" width="28" height="10" fill="#b1d1dc" />
        </g>
        {[{ x: 75, y: 102 }, { x: 876, y: 100 }, { x: 75, y: 476 }, { x: 870, y: 470 }].map((p, i) => (
          <g key={i} transform={`translate(${p.x} ${p.y})`}>
            <rect x="-11" y="1" width="22" height="15" fill="#b97753" />
            <rect x="-17" y="-17" width="34" height="24" fill="#5b9c75" />
            <rect x="-10" y="-26" width="20" height="18" fill="#80ba80" />
          </g>
        ))}
        {agents.map((agent) => {
          const place = PLACES[agent.key];
          const meeting = agent.status === "idle" && tick % 16 >= 10 && tick % 16 <= 13 && Boolean(MEETING[agent.key]);
          const roam = Math.floor(tick / 5);
          const position = agent.status === "rodando" ? place.desk : agent.status === "ok" ? place.done : meeting ? MEETING[agent.key]! : LOUNGE_SPOTS[Object.keys(PLACES).indexOf(agent.key)][reducedMotion ? 0 : roam % 3];
          return <Character key={agent.key} agent={agent} position={position} selected={selected === agent.key} reducedMotion={reducedMotion} lane={Object.keys(PLACES).indexOf(agent.key) - 3} onSelect={onSelect} />;
        })}
        <rect x="40" y="542" width="880" height="1" fill="#5f7381" />
      </svg>
      {speaker && speech && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 max-w-[min(320px,calc(100%-24px))] rounded-xl border-2 border-[#35304c] bg-[#fffdf5] px-4 py-3 shadow-[5px_5px_0_#35304c]">
          <div className="mb-1 flex items-center gap-2 text-xs font-bold text-[#322c47]">
            <span className="inline-block size-2.5 rounded-full" style={{ background: AGENTS[speaker.key].color }} />
            {AGENTS[speaker.key].name}
            <span className="ml-auto font-normal text-[#756e85]">{speaker.status === "rodando" ? "Registro real" : "Fala ambiental"}</span>
          </div>
          <p className="break-words text-sm leading-relaxed whitespace-normal text-[#322c47]">{speech}</p>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-[#222b43]/90 px-3 py-1.5 font-mono text-xs text-white">
        {working > 0 ? `${working} agente(s) executando tarefas reais` : "Equipe disponível · clique em um agente"}
      </div>
    </div>
  );
}
