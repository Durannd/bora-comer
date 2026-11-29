// Personagem pixel art de cada agente (o mesmo da cena do escritório), em módulo leve para as listas
// poderem mostrar o rosto sem carregar a cena inteira.
import { AGENTS, type AgentKey } from "@/lib/agents";
import { cn } from "@/lib/utils";

export const APPEARANCE: Record<AgentKey, { hair: string; skin: string; silhouette: "long" | "short" | "neutral" }> = {
  lia: { hair: "#513322", skin: "#ca8d65", silhouette: "long" },
  theo: { hair: "#292735", skin: "#bd825a", silhouette: "short" },
  davi: { hair: "#362e31", skin: "#ecc3a5", silhouette: "short" },
  radar: { hair: "#5b3e2d", skin: "#c9916f", silhouette: "neutral" },
  vera: { hair: "#302733", skin: "#ad7357", silhouette: "long" },
  nina: { hair: "#9b5936", skin: "#edc09a", silhouette: "long" },
  maya: { hair: "#332537", skin: "#d69b79", silhouette: "long" },
};

/** Corpo do personagem com os pés na origem (0,0); ocupa de y=-51 a y=3. */
export function PixelSpriteShape({ agent }: { agent: AgentKey }) {
  const look = APPEARANCE[agent];
  const shade = AGENTS[agent].color;
  return (
    <>
      <rect x={look.silhouette === "long" ? -12 : -10} y="-29" width={look.silhouette === "long" ? 24 : 20} height="20" fill={shade} />
      {look.silhouette === "long" && <path d="M-12 -13H12L16 0H-16Z" fill={shade} />}
      {look.silhouette === "neutral" && <rect x="-13" y="-21" width="26" height="4" fill="#e3b75e" />}
      <rect x="-13" y="-25" width="5" height="14" fill={shade} />
      <rect x="8" y="-25" width="5" height="14" fill={shade} />
      <rect x="-8" y="-9" width="6" height="12" fill="#343454" />
      <rect x="2" y="-9" width="6" height="12" fill="#343454" />
      <rect x="-11" y="-49" width="22" height="21" fill={look.skin} />
      {look.silhouette === "long" && (
        <>
          <rect x="-16" y="-50" width="6" height="28" fill={look.hair} />
          <rect x="10" y="-50" width="6" height="28" fill={look.hair} />
        </>
      )}
      <rect x="-13" y="-51" width="26" height={look.silhouette === "short" ? 7 : 10} fill={look.hair} />
      <rect x="-6" y="-39" width="3" height="3" fill="#41302e" />
      <rect x="4" y="-39" width="3" height="3" fill="#41302e" />
    </>
  );
}

/** Rosto (meio corpo) do agente para listas e legendas. Decorativo: o nome vem ao lado, em texto. */
export function PixelAvatar({ agent, working, className }: { agent: AgentKey; working?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-[#35304c] bg-[#e6d7bc]",
        working && "agent-working",
        className,
      )}
    >
      <svg viewBox="-20 -54 40 40" className="size-full" style={{ imageRendering: "pixelated" }}>
        <PixelSpriteShape agent={agent} />
      </svg>
    </span>
  );
}
