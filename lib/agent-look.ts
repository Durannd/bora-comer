// Aparência pixel art de cada agente (mesma da cena do escritório): usada pelos avatares em todo o app.
import type { AgentKey } from "./agents";

export const AGENT_LOOK: Record<AgentKey, { hair: string; skin: string; silhouette: "long" | "short" | "neutral" }> = {
  lia: { hair: "#513322", skin: "#ca8d65", silhouette: "long" },
  theo: { hair: "#292735", skin: "#bd825a", silhouette: "short" },
  davi: { hair: "#362e31", skin: "#ecc3a5", silhouette: "short" },
  radar: { hair: "#5b3e2d", skin: "#c9916f", silhouette: "neutral" },
  vera: { hair: "#302733", skin: "#ad7357", silhouette: "long" },
  nina: { hair: "#9b5936", skin: "#edc09a", silhouette: "long" },
  maya: { hair: "#332537", skin: "#d69b79", silhouette: "long" },
};
