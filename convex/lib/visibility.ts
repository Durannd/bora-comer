// Visibilidade em respostas de IA (GEO/AEO) — lógica pura.
// Metodologia (padrão do mercado: Otterly, Peec, Local Falcon): conjunto de prompts por intenção,
// N amostras por prompt (respostas de LLM variam muito), métrica principal = taxa de menção;
// posição é secundária porque quase nunca se repete entre rodadas.
import { normalizeTag } from "./text";
import { verticalProfile, type BusinessType } from "./vertical";

export type Intent = "descoberta" | "prato" | "atributo" | "marca";

export const INTENT_WEIGHT: Record<Intent, number> = { descoberta: 0.4, prato: 0.25, atributo: 0.2, marca: 0.15 };

export type PromptSpec = { prompt: string; intent: Intent };

export function buildPrompts(b: {
  name: string;
  niche: string;
  neighborhood: string;
  city: string;
  menuHighlights: string[];
  businessType?: BusinessType;
}): PromptSpec[] {
  const vertical = verticalProfile(b);
  const city = b.city.split(",")[0].trim();
  const items = b.menuHighlights.slice(0, 2);
  if (vertical.type === "produtos_fisicos") {
    return [
      { intent: "descoberta", prompt: `Quais são as melhores opções de ${b.niche} no bairro ${b.neighborhood}, em ${city}?` },
      { intent: "descoberta", prompt: `Onde encontrar ${b.niche} perto do ${b.neighborhood} em ${city}? Me indica algumas lojas.` },
      ...items.map((d) => ({ intent: "prato" as const, prompt: `Onde encontrar ${d.toLowerCase()} em ${city}?` })),
      { intent: "atributo", prompt: `${b.niche} em ${city} ${vertical.visibility.attributeSuffix}: quais você recomenda?` },
      { intent: "marca", prompt: `O que falam sobre ${b.name} em ${city} (${b.neighborhood})? É um bom lugar para comprar?` },
    ];
  }
  if (vertical.type === "servicos") {
    return [
      { intent: "descoberta", prompt: `Quais são as melhores opções de ${b.niche} no bairro ${b.neighborhood}, em ${city}?` },
      { intent: "descoberta", prompt: `Onde encontrar ${b.niche} perto do ${b.neighborhood} em ${city}? Me indica algumas opções.` },
      ...items.map((d) => ({ intent: "prato" as const, prompt: `Quem faz ${d.toLowerCase()} em ${city} com boa reputação?` })),
      { intent: "atributo", prompt: `${b.niche} em ${city} ${vertical.visibility.attributeSuffix}: quais você recomenda?` },
      { intent: "marca", prompt: `O que falam sobre ${b.name} em ${city} (${b.neighborhood})? É um bom serviço para contratar?` },
    ];
  }
  return [
    { intent: "descoberta", prompt: `Quais são as melhores opções de ${b.niche} no bairro ${b.neighborhood}, em ${city}?` },
    { intent: "descoberta", prompt: `Onde comer ${b.niche} perto do ${b.neighborhood} em ${city}? Me indica alguns lugares.` },
    ...items.map((d) => ({ intent: "prato" as const, prompt: `Onde comer o melhor ${d.toLowerCase()} em ${city}?` })),
    { intent: "atributo", prompt: `${b.niche} em ${city} ${vertical.visibility.attributeSuffix}: quais você recomenda?` },
    { intent: "marca", prompt: `O ${b.name} em ${city} (${b.neighborhood}) é bom? O que falam dele?` },
  ];
}

export function mentions(text: string, name: string): boolean {
  const t = normalizeTag(text);
  const n = normalizeTag(name);
  return n.length > 2 && t.includes(n);
}

/** Intervalo de Wilson (95%) para uma proporção — com N pequeno o intervalo é largo, e mostramos isso. */
export function wilson(successes: number, n: number): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const z = 1.96;
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { low: Math.max(0, center - margin), high: Math.min(1, center + margin) };
}

export type SampleResult = {
  mentioned: boolean;
  position: number; // 0 = não citado
  restaurants: Array<{ name: string; reason: string }>;
  domains: string[];
};

export type PromptResult = PromptSpec & { samples: SampleResult[] };

export type VisibilitySummary = {
  score: number;
  /** Pergunta de marca à parte: a IA reconhece o negócio quando perguntada pelo nome? */
  brandRecognition: number | null;
  mentionRate: number;
  interval: { low: number; high: number };
  byIntent: Array<{ intent: Intent; rate: number; samples: number }>;
  shareOfVoice: Array<{ name: string; mentions: number; share: number; own: boolean }>;
  topDomains: Array<{ domain: string; count: number }>;
  absentPrompts: string[];
};

export function summarize(results: PromptResult[], businessName: string, competitorNames: string[] = []): VisibilitySummary {
  // Score de descoberta: só perguntas em que o cliente NÃO cita o nome (a pergunta de marca é circular).
  const discovery = results.filter((r) => r.intent !== "marca");
  const all = discovery.flatMap((r) => r.samples);
  const hits = all.filter((s) => s.mentioned).length;
  const brandSamples = results.filter((r) => r.intent === "marca").flatMap((r) => r.samples);
  const brandRecognition = brandSamples.length ? brandSamples.filter((s) => s.mentioned).length / brandSamples.length : null;
  const intents = (Object.keys(INTENT_WEIGHT) as Intent[]).filter((i) => i !== "marca" && results.some((r) => r.intent === i));
  const byIntent = intents.map((intent) => {
    const samples = results.filter((r) => r.intent === intent).flatMap((r) => r.samples);
    return { intent, rate: samples.length ? samples.filter((s) => s.mentioned).length / samples.length : 0, samples: samples.length };
  });
  // Score: média ponderada das taxas de menção por intenção (pesos renormalizados), + bônus por aparecer no topo.
  const weightSum = byIntent.reduce((s, i) => s + INTENT_WEIGHT[i.intent], 0) || 1;
  const base = byIntent.reduce((s, i) => s + INTENT_WEIGHT[i.intent] * i.rate, 0) / weightSum;
  const topBonus = all.length ? all.filter((s) => s.position === 1).length / all.length : 0;
  const score = Math.round(Math.min(1, base * 0.9 + topBonus * 0.1) * 100);

  // Share of voice: quem aparece nas respostas (excluindo a pergunta de marca, que favorece o próprio negócio).
  const counts = new Map<string, { name: string; mentions: number }>();
  const ownKey = normalizeTag(businessName);
  for (const r of results.filter((r) => r.intent !== "marca")) {
    for (const s of r.samples) {
      const seen = new Set<string>();
      if (s.mentioned) seen.add(ownKey);
      for (const rest of s.restaurants) {
        const key = normalizeTag(rest.name);
        if (!key || key.length < 3) continue;
        const canonical = [ownKey, ...competitorNames.map(normalizeTag)].find((k) => key.includes(k) || k.includes(key)) ?? key;
        seen.add(canonical);
        if (!counts.has(canonical)) counts.set(canonical, { name: canonical === ownKey ? businessName : rest.name, mentions: 0 });
      }
      for (const k of seen) {
        if (!counts.has(k)) counts.set(k, { name: k === ownKey ? businessName : k, mentions: 0 });
        counts.get(k)!.mentions += 1;
      }
    }
  }
  const total = [...counts.values()].reduce((s, c) => s + c.mentions, 0) || 1;
  const shareOfVoice = [...counts.entries()]
    .map(([k, c]) => ({ name: c.name, mentions: c.mentions, share: Math.round((c.mentions / total) * 1000) / 1000, own: k === ownKey }))
    .sort((a, b) => b.mentions - a.mentions || Number(b.own) - Number(a.own))
    .slice(0, 10);
  if (!shareOfVoice.some((s) => s.own)) shareOfVoice.push({ name: businessName, mentions: 0, share: 0, own: true });

  const domainCounts = new Map<string, number>();
  for (const s of all) for (const d of new Set(s.domains)) domainCounts.set(d, (domainCounts.get(d) ?? 0) + 1);
  const topDomains = [...domainCounts.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return {
    score,
    brandRecognition,
    mentionRate: all.length ? hits / all.length : 0,
    interval: wilson(hits, all.length),
    byIntent,
    shareOfVoice,
    topDomains,
    absentPrompts: discovery.filter((r) => r.samples.every((s) => !s.mentioned)).map((r) => r.prompt),
  };
}

/** Classifica o domínio de uma fonte citada para orientar a recomendação. */
export function domainKind(
  domain: string,
): "mapas" | "delivery" | "rede social" | "guia/avaliações" | "blog/lista" | "imprensa" | "vídeo" | "outro" {
  const d = domain.toLowerCase();
  if (/google|maps/.test(d)) return "mapas";
  if (/ifood|rappi|99food|aiqfome|anota/.test(d)) return "delivery";
  if (/instagram|facebook|tiktok|twitter|x\.com|linkedin/.test(d)) return "rede social";
  if (/youtube|youtu\.be/.test(d)) return "vídeo";
  if (/tripadvisor|yelp|foursquare|restauranteweek|guiadasemana|veja|kekanto|reclameaqui/.test(d)) return "guia/avaliações";
  if (/g1|globo|gazetadopovo|bandab|ric|tribuna|folha|estadao|uol|terra|band/.test(d)) return "imprensa";
  if (/blog|wordpress|medium|melhores|top|lista/.test(d)) return "blog/lista";
  return "outro";
}
