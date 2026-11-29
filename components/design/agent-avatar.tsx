// Rosto pixel art do agente (busto), o mesmo personagem da cena do escritório, no lugar das iniciais.
import { AGENTS, type AgentKey } from "@/lib/agents";
import { AGENT_LOOK } from "@/lib/agent-look";
import { cn } from "@/lib/utils";

export function AgentAvatar({
  agent,
  size = 32,
  busy,
  className,
}: {
  agent: AgentKey;
  size?: number;
  /** Trabalhando agora: anel pulsando na cor do agente. */
  busy?: boolean;
  className?: string;
}) {
  const look = AGENT_LOOK[agent];
  const meta = AGENTS[agent];
  const long = look.silhouette === "long";
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full", className)}
      style={{ width: size, height: size, background: `${meta.color}1f`, boxShadow: `inset 0 0 0 1.5px ${meta.color}55` }}
      title={`${meta.name} · ${meta.role}`}
    >
      <svg viewBox="-20 -56 40 44" width={size * 0.86} height={size * 0.86} aria-hidden="true" shapeRendering="crispEdges">
        <rect x={long ? -12 : -10} y="-29" width={long ? 24 : 20} height="20" fill={meta.color} />
        {look.silhouette === "neutral" && <rect x="-13" y="-21" width="26" height="4" fill="#e3b75e" />}
        <rect x="-11" y="-49" width="22" height="21" fill={look.skin} />
        {long && (
          <>
            <rect x="-16" y="-50" width="6" height="28" fill={look.hair} />
            <rect x="10" y="-50" width="6" height="28" fill={look.hair} />
          </>
        )}
        <rect x="-13" y="-51" width="26" height={look.silhouette === "short" ? 7 : 10} fill={look.hair} />
        <rect x="-6" y="-39" width="3" height="3" fill="#41302e" />
        <rect x="4" y="-39" width="3" height="3" fill="#41302e" />
      </svg>
      {busy && (
        <span
          className="absolute inset-0 animate-ping rounded-full motion-reduce:hidden"
          style={{ boxShadow: `0 0 0 2px ${meta.color}` }}
          aria-hidden="true"
        />
      )}
      <span className="sr-only">{meta.name}</span>
    </span>
  );
}
