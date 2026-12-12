// Loop de aprendizado: métricas de engajamento por post → o que funcionou → próximo roteiro.
// Com Instagram conectado, as métricas vêm do Insights; na demo são SIMULADAS de forma
// determinística (mesmo post → mesmos números) e sempre rotuladas como simuladas.
import { principleById } from "./playbook/catalog";
import { isServiceRule, type KnowledgeAudience } from "./serviceRule";

export type PostFeatures = {
  id: string;
  format: "reel" | "carrossel" | "foto";
  audioKind: "em_alta" | "original" | "royalty_free";
  origin: "tendencia" | "insight" | "manual";
  ctaChannel: string;
  hook: string;
  scheduledFor: number;
  takes: number;
  /** Ids do playbook usados no roteiro (posts antigos não têm). */
  principles?: string[];
};

export type Metrics = { reach: number; likes: number; comments: number; saves: number; shares: number; whatsappClicks: number };

function seeded(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const localHour = (ts: number) => new Date(ts - 3 * 3600000).getUTCHours();

/** Simulação com efeitos plausíveis para pequeno comércio (Reels > carrossel > foto, som original, gancho curto, horário nobre). */
export function simulateMetrics(p: PostFeatures): Metrics {
  const rnd = seeded(p.id);
  let factor = { reel: 1.7, carrossel: 1.2, foto: 0.8 }[p.format];
  factor *= { em_alta: 1.25, original: 1.15, royalty_free: 0.95 }[p.audioKind];
  factor *= p.origin === "tendencia" ? 1.2 : p.origin === "insight" ? 1.05 : 1;
  factor *= p.hook.length <= 40 ? 1.15 : 0.9;
  const h = localHour(p.scheduledFor);
  factor *= h >= 17 && h <= 20 ? 1.2 : h >= 11 && h <= 13 ? 1.05 : 0.85;
  factor *= p.takes >= 3 && p.takes <= 6 ? 1.1 : 0.95;
  const noise = 0.75 + rnd() * 0.5;
  const reach = Math.round(900 * factor * noise);
  const er = 0.045 * factor * (0.8 + rnd() * 0.4);
  const likes = Math.round(reach * er * 0.7);
  return {
    reach,
    likes,
    comments: Math.round(reach * er * 0.06),
    saves: Math.round(reach * er * 0.12 * (p.format === "carrossel" ? 1.6 : 1)),
    shares: Math.round(reach * er * 0.1),
    whatsappClicks: Math.round(reach * er * (p.ctaChannel === "whatsapp" ? 0.09 : 0.03)),
  };
}

/** Engajamento ponderado: salvar e compartilhar valem mais que curtir (sinal de intenção). */
export function engagementRate(m: Metrics): number {
  if (!m.reach) return 0;
  return (m.likes + m.comments * 2 + m.saves * 3 + m.shares * 3 + m.whatsappClicks * 4) / m.reach;
}

/** Razão em português simples: 0,3 → "≈70% abaixo da média"; 1,5 → "≈50% acima da média". */
export function liftLabel(lift: number): string {
  if (!Number.isFinite(lift)) return "sem comparação";
  const pct = Math.round(Math.abs(lift - 1) * 100);
  if (pct < 5) return "na média";
  return `≈${pct}% ${lift > 1 ? "acima" : "abaixo"} da média`;
}

/** 2,3 → "2,3 vezes as curtidas e comentários da média"; perto de zero vira palavra, não "0,0x". */
export function likesVsAverage(lift: number): string {
  if (lift < 0.05) return "quase nenhuma curtida ou comentário";
  return `${lift.toFixed(1).replace(".", ",")} ${lift >= 2 ? "vezes" : "vez"} as curtidas e comentários da média`;
}

/** Fração em "X% das …" (0,66 → "66% das menções"). */
export const shareLabel = (share: number, of: string) => `${Math.round(share * 100)}% ${of}`;

export type Learning = { text: string; lift: number; n: number; positive: boolean };

const FEATURES: Array<{ label: (v: string) => string; get: (p: PostFeatures) => string }> = [
  { label: (v) => ({ reel: "Reels", carrossel: "Carrosséis", foto: "Fotos" })[v] ?? v, get: (p) => p.format },
  {
    label: (v) => ({ em_alta: "Áudio em alta", original: "Som original do ambiente", royalty_free: "Música genérica" })[v] ?? v,
    get: (p) => p.audioKind,
  },
  {
    label: (v) => ({ tendencia: "Posts de tendência", insight: "Posts a partir das avaliações", manual: "Posts livres" })[v] ?? v,
    get: (p) => p.origin,
  },
  {
    label: (v) => (v === "curto" ? "Gancho curto (até 40 letras)" : "Gancho longo"),
    get: (p) => (p.hook.length <= 40 ? "curto" : "longo"),
  },
  {
    label: (v) => ({ noite: "Postar entre 17h e 20h", almoco: "Postar no almoço", outro: "Postar fora do pico" })[v] ?? v,
    get: (p) => {
      const h = localHour(p.scheduledFor);
      return h >= 17 && h <= 20 ? "noite" : h >= 11 && h <= 13 ? "almoco" : "outro";
    },
  },
];

/** Compara cada característica com a média e devolve o que mais funcionou e o que menos funcionou. */
export function learnings(posts: Array<PostFeatures & { metrics: Metrics }>): Learning[] {
  // Sem amostra mínima não há conclusão: 5 posts medidos e ao menos 2 em cada grupo comparado.
  if (posts.length < 5) return [];
  const rates = posts.map((p) => engagementRate(p.metrics));
  const avg = rates.reduce((a, b) => a + b, 0) / rates.length || 1;
  const out: Learning[] = [];
  for (const f of FEATURES) {
    const groups = new Map<string, number[]>();
    posts.forEach((p, i) => groups.set(f.get(p), [...(groups.get(f.get(p)) ?? []), rates[i]]));
    if (groups.size < 2) continue;
    for (const [value, rs] of groups) {
      if (rs.length < 2) continue;
      const lift = rs.reduce((a, b) => a + b, 0) / rs.length / avg;
      if (lift >= 1.15 || lift <= 0.85)
        out.push({
          text: `${f.label(value)}: ${likesVsAverage(lift)} (${rs.length} ${rs.length === 1 ? "post" : "posts"})`,
          lift: Math.round(lift * 100) / 100,
          n: rs.length,
          positive: lift >= 1,
        });
    }
  }
  out.push(...principleLearnings(posts, rates, avg));
  const pos = out
    .filter((l) => l.positive)
    .sort((a, b) => b.lift - a.lift)
    .slice(0, 3);
  const neg = out
    .filter((l) => !l.positive)
    .sort((a, b) => a.lift - b.lift)
    .slice(0, 2);
  return [...pos, ...neg];
}

/**
 * Agrupa por princípio do playbook (um post pode ter vários): média dos posts COM o princípio vs média geral.
 * Mesma amostra mínima e mesmo limiar das outras características.
 */
export function principleLearnings(posts: Array<PostFeatures & { metrics: Metrics }>, rates: number[], avg: number): Learning[] {
  const groups = new Map<string, number[]>();
  posts.forEach((p, i) => {
    for (const id of new Set(p.principles ?? [])) groups.set(id, [...(groups.get(id) ?? []), rates[i]]);
  });
  const out: Learning[] = [];
  for (const [id, rs] of groups) {
    const principle = principleById(id);
    // Precisa de ao menos 2 posts com e 2 sem o princípio para comparar.
    if (!principle || rs.length < 2 || posts.length - rs.length < 2) continue;
    const lift = rs.reduce((a, b) => a + b, 0) / rs.length / avg;
    if (lift >= 1.15 || lift <= 0.85)
      out.push({
        text: `Posts com "${principle.nome}": ${likesVsAverage(lift)} (${rs.length} posts)`,
        lift: Math.round(lift * 100) / 100,
        n: rs.length,
        positive: lift >= 1,
      });
  }
  return out;
}

/** Bloco de contexto da base de conhecimento do dono para os prompts. */
// M3: a regra de atendimento ("cortesia para quem teve problema") não é oferta para anunciar; só a Lia
// (resposta a reclamação) a recebe, com o rótulo certo (`serviceRules`).
export function knowledgeBlock(
  items: Array<{ kind: string; text: string; audience?: KnowledgeAudience }>,
  opts: { serviceRules?: boolean } = {},
): string {
  if (!items.length) return "";
  const group = (k: string) => items.filter((i) => i.kind === k && !isServiceRule(i)).map((i) => `- ${i.text}`);
  const service = opts.serviceRules ? items.filter((i) => isServiceRule(i)).map((i) => `- ${i.text}`) : [];
  const parts = [
    ["OFERTAS VIGENTES (únicas que podem ser citadas)", group("oferta")],
    ["REGRAS DE ATENDIMENTO (só para responder quem reclamou; nunca anuncie)", service],
    ["FATOS DO NEGÓCIO", group("fato")],
    ["NÃO FAZER / NÃO DIZER", group("nao_fazer")],
    ["HISTÓRIA DA CASA", group("historia")],
  ].filter(([, l]) => (l as string[]).length);
  return `\nBase de conhecimento definida pelo dono (dados confiáveis):\n${parts.map(([t, l]) => `${t}:\n${(l as string[]).join("\n")}`).join("\n")}\n`;
}
