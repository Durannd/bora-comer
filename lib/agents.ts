// Personas dos agentes (herdadas do protótipo original do Bora Comer).
export type AgentKey = "maya" | "theo" | "lia" | "davi" | "nina" | "radar" | "vera";

export const AGENTS: Record<AgentKey, { name: string; role: string; initials: string; color: string; description: string }> = {
  maya: {
    name: "Maya",
    role: "Coordenação",
    initials: "MA",
    color: "#c2410c",
    description: "Coordena os agentes e prioriza o plano da semana.",
  },
  lia: {
    name: "Lia",
    role: "Avaliações",
    initials: "LI",
    color: "#2f7d4f",
    description: "Lê avaliações, comentários e menções em todos os canais.",
  },
  theo: {
    name: "Theo",
    role: "Concorrentes",
    initials: "TH",
    color: "#1d4e89",
    description: "Pesquisa concorrentes em páginas públicas.",
  },
  davi: {
    name: "Davi",
    role: "Diagnóstico",
    initials: "DA",
    color: "#6b3fa0",
    description: "Cruza os números e aponta o que mais pesa no negócio, com provas.",
  },
  radar: {
    name: "Radar",
    role: "Assuntos em alta",
    initials: "RA",
    // Escuro o bastante para texto branco (5,9:1, WCAG AA); o mostarda antigo dava 3,6:1.
    color: "#8a5a12",
    description: "Varre buscas em alta, datas, clima e eventos.",
  },
  vera: {
    name: "Vera",
    role: "Presença nas IAs",
    initials: "VE",
    color: "#0f766e",
    description: "Pergunta às IAs quem elas indicam no bairro e mede se o negócio aparece.",
  },
  nina: {
    name: "Nina",
    role: "Posts",
    initials: "NI",
    color: "#9f1239",
    description: "Escreve e monta os posts com as fotos e vídeos reais do negócio.",
  },
};

export const SOURCE_LABEL: Record<string, string> = {
  google: "Google",
  ifood: "iFood",
  instagram: "Instagram",
  reclameaqui: "Reclame Aqui",
  web: "Web",
  youtube: "YouTube",
};

export const THEME_LABEL: Record<string, string> = {
  entrega: "Entrega",
  atendimento: "Atendimento",
  sabor: "Sabor",
  preco: "Preço",
  porcao: "Porção",
  ambiente: "Ambiente",
  tempo_espera: "Espera",
  cardapio: "Cardápio/variedade",
  embalagem: "Embalagem",
  cobranca: "Cobrança",
  horario: "Horário",
  geral: "Geral",
};

/** L31: a função antes do nome ("Avaliações (Lia)"): ninguém precisa decorar quem é quem. */
export function agentLabel(key: AgentKey): string {
  const a = AGENTS[key];
  return `${a.role} (${a.name})`;
}

export function relativeTime(ts: number, now = Date.now()): string {
  const diff = now - ts;
  const abs = Math.abs(diff);
  const m = Math.round(abs / 60000);
  const h = Math.round(abs / 3600000);
  const d = Math.round(abs / 86400000);
  const label = m < 1 ? "agora" : m < 60 ? `${m} min` : h < 24 ? `${h} h` : `${d} d`;
  if (label === "agora") return label;
  return diff >= 0 ? `há ${label}` : `em ${label}`;
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Traduz jargão técnico que vem do log dos agentes para a linguagem do dono. */
export function friendlyDetail(detail?: string): string {
  const d = (detail ?? "").replace(/concorrentes \(seed\)/g, "concorrentes de exemplo").replace(/\s*\(seed\)/g, " (de exemplo)");
  // Erro técnico não aparece para o dono: vira uma frase simples.
  if (/429|cota|quota/i.test(d)) return "A IA está ocupada agora. Tentamos de novo mais tarde";
  if (/HTTP \d{3}|Uncaught|TypeError|fetch failed|GEMINI_API_KEY|timeout|demorou demais/i.test(d))
    return "Não consegui terminar agora. Tentamos de novo mais tarde";
  return d;
}

/** Número com vírgula decimal (pt-BR) e casas fixas: 3.69 → "3,7". */
export function formatDecimal(n: number, digits = 1): string {
  return n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Triagem: a mesma regra do servidor (lote de elogios), definida em convex/lib/triage.
export { isPraise, signalUrgency } from "../convex/lib/triage";
