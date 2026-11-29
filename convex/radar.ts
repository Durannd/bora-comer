// Radar · Tendências: junta sinais de várias fontes, pontua e propõe ângulos para a marca.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction } from "./_generated/server";
import { upcomingDates } from "./lib/calendar";
import { geminiJson, hasGemini } from "./lib/gemini";
import { isFoodNiche } from "./lib/niche";
import { firecrawlSearch, googleTrendingNow, hasFirecrawl, weatherForecast, weatherTriggers, youtubeMostPopular } from "./lib/sources";
import { clamp01, cut, normalizeTag, stringList } from "./lib/text";
import { mediaFitScore, shelfLifeScore, trendScore, velocityFromTraffic } from "./lib/trendScore";

type Kind = "busca" | "data" | "clima" | "evento" | "nicho" | "social";
type Candidate = {
  key: string;
  label: string;
  kind: Kind;
  velocity: number;
  deadline: number;
  evidence: Array<{ source: string; term: string; detail: string; url?: string }>;
};

// Prior de nicho para comida (relatório iFood Move 2026 / WGSN): tendências de consumo de comida.
const FOOD_PRIOR = [
  { label: "Umami e sabores intensos", detail: "iFood Move 2026 (WGSN): umami em alta no delivery" },
  { label: "Premium acessível", detail: "iFood Move 2026: pequenos luxos com preço justo" },
  { label: "Bastidores reais da cozinha", detail: "Formato de maior retenção em Reels de food em 2026" },
  { label: "Pratos regionais e identidade local", detail: "iFood Move 2026: regionalidade ganha espaço" },
];

// Prior geral para os demais comércios: ganchos perenes de comércio local, SEM fonte externa nem número
// (não inventamos relatório nem estatística).
const GENERAL_PRIOR = [
  { label: "Bastidores reais do trabalho", detail: "Mostrar o processo real por trás do produto ou serviço" },
  { label: "Antes e depois de verdade", detail: "Resultado real de um cliente, com permissão" },
  { label: "Compra local e orgulho do bairro", detail: "O público do bairro se reconhece no comércio da vizinhança" },
  { label: "Atendimento que lembra o cliente", detail: "Mostrar o cuidado no atendimento, sem prometer o que não existe" },
];

/** Prior de nicho: comida usa o relatório de consumo; os demais, ganchos gerais sem fonte. */
export function nichePrior(niche: string): { source: string; items: Array<{ label: string; detail: string }> } {
  return isFoodNiche(niche)
    ? { source: "iFood/WGSN", items: FOOD_PRIOR }
    : { source: "Prior geral (sem fonte externa)", items: GENERAL_PRIOR };
}

const HOUR = 3600000;
// Prazo "redondo" (23h de Brasília) em vez de um horário arbitrário da execução.
const endOfDay = (ts: number) => {
  const d = new Date(ts - 3 * HOUR);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 0, 0) + 3 * HOUR;
};

const schema = {
  type: "OBJECT",
  required: ["items"],
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["index", "relevance", "safety", "angle", "rationale", "keywords"],
        properties: {
          index: { type: "INTEGER" },
          relevance: { type: "NUMBER" },
          safety: { type: "NUMBER" },
          angle: { type: "STRING" },
          rationale: { type: "STRING" },
          keywords: { type: "ARRAY", items: { type: "STRING" } },
        },
      },
    },
  },
};

export const run = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => {
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "radar",
      task: "Procurando assuntos em alta, datas, clima e eventos",
    });
    const log = (line: string) => ctx.runMutation(internal.runs.log, { runId, line });
    try {
      const { business, media }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const now = Date.now();
      const candidates: Candidate[] = [];

      // 1. Google Trends — buscas em alta no Brasil (RSS público).
      try {
        const trending = await googleTrendingNow("BR");
        await log(`Google Trends BR: ${trending.length} buscas em alta`);
        for (const t of trending) {
          candidates.push({
            key: `busca:${normalizeTag(t.term)}`,
            label: t.term,
            kind: "busca",
            velocity: velocityFromTraffic(t.traffic),
            deadline: endOfDay(now + 48 * HOUR),
            evidence: [
              {
                source: "Google Trends",
                term: t.term,
                detail: `${t.traffic || "?"} buscas${t.news[0] ? ` · ${t.news[0].title}` : ""}`,
                url: t.news[0]?.url,
              },
            ],
          });
        }
      } catch (error) {
        await log(`Google Trends indisponível: ${(error as Error).message}`);
      }

      // 2. Calendário comercial e de nicho.
      for (const d of upcomingDates(business.niche, now)) {
        candidates.push({
          key: `data:${d.date}`,
          label: d.label,
          kind: "data",
          velocity: 0.7,
          deadline: d.at,
          evidence: [
            {
              source: "Calendário",
              term: d.label,
              detail: `${new Date(d.at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} · ${d.angle}`,
            },
          ],
        });
      }

      // 3. Clima (Open-Meteo).
      try {
        // Negócio recém-criado ainda sem coordenadas (geocodificação pendente): sem clima nesta rodada.
        if (!business.latitude && !business.longitude) throw new Error("sem coordenadas da cidade");
        const triggers = weatherTriggers(await weatherForecast(business.latitude, business.longitude));
        await log(`Clima ${business.city}: ${triggers.map((t) => t.label).join(", ") || "sem gatilhos"}`);
        for (const t of triggers) {
          candidates.push({
            key: `clima:${t.label}`,
            label: `${t.label} em ${business.city.split(",")[0]}`,
            kind: "clima",
            velocity: 0.6,
            deadline: new Date(`${t.date}T19:00:00-03:00`).getTime(),
            evidence: [{ source: "Open-Meteo", term: t.label, detail: `${t.date}: ${t.detail}` }],
          });
        }
      } catch (error) {
        await log(`Clima indisponível: ${(error as Error).message}`);
      }

      // 4. Eventos locais e buzz do nicho (Firecrawl em páginas públicas).
      if (hasFirecrawl()) {
        try {
          const city = business.city.split(",")[0];
          const results = [
            ...(await firecrawlSearch(`eventos ${city} este fim de semana`, 4)),
            ...(await firecrawlSearch(`${business.niche} tendência viral 2026`, 4)),
          ];
          await log(`Firecrawl: ${results.length} páginas sobre eventos e buzz`);
          for (const r of results) {
            candidates.push({
              key: `web:${r.url}`,
              label: r.title,
              kind: r.title.toLowerCase().includes("evento") || r.url.includes("sympla") ? "evento" : "social",
              velocity: 0.5,
              deadline: endOfDay(now + 72 * HOUR),
              evidence: [{ source: new URL(r.url).hostname.replace("www.", ""), term: r.title, detail: r.snippet, url: r.url }],
            });
          }
        } catch (error) {
          await log(`Firecrawl indisponível: ${(error as Error).message}`);
        }
      }

      // 5. YouTube em alta (opcional).
      const yt = await youtubeMostPopular("BR").catch(() => []);
      for (const video of yt.slice(0, 5)) {
        candidates.push({
          key: `yt:${video.url}`,
          label: video.title,
          kind: "social",
          velocity: velocityFromTraffic(String(video.views)),
          deadline: endOfDay(now + 72 * HOUR),
          evidence: [{ source: "YouTube", term: video.title, detail: `${video.views.toLocaleString("pt-BR")} views`, url: video.url }],
        });
      }

      // 6. Prior de nicho (sempre presente, baixa velocidade).
      const prior = nichePrior(business.niche);
      for (const p of prior.items) {
        candidates.push({
          key: `nicho:${normalizeTag(p.label)}`,
          label: p.label,
          kind: "nicho",
          velocity: 0.35,
          deadline: endOfDay(now + 14 * 24 * HOUR),
          evidence: [{ source: prior.source, term: p.label, detail: p.detail }],
        });
      }

      const mediaTags = media.filter((m) => m.status === "pronto").map((m) => [...(m.tags ?? []), ...(m.dishes ?? [])]);
      await log(`${candidates.length} sinais candidatos · ${mediaTags.length} mídias prontas na biblioteca`);

      // Julgamento do LLM: relevância para ESTE negócio, segurança de marca e ângulo.
      type Judgement = { index: number; relevance: number; safety: number; angle: string; rationale: string; keywords: string[] };
      let judged: Judgement[] = [];
      let llmOk = false;
      const food = isFoodNiche(business.niche);
      if (hasGemini()) {
        try {
          const out = await geminiJson<{ items: Judgement[] }>({
            system: `Você é o Radar de tendências do ${business.name}: ${business.niche} em ${business.neighborhood}, ${business.city}. Público: ${business.audience}. Tom: ${business.tone}. ${food ? "Cardápio" : "Produtos/serviços em destaque"}: ${business.menuHighlights.join(", ")}. Responda um item para CADA candidato, usando o mesmo "index". Assuntos de clima, eventos ou notícias de OUTRAS cidades têm relevance 0. Se dois candidatos forem o mesmo assunto (ex.: chuva no Open-Meteo e alerta de chuva no Google Trends), dê relevance alta só ao mais local e 0 ao outro. Avalie: relevance (0 a 1: dá para a marca entrar nesse assunto de forma natural e útil para o público? futebol/novela/celebridade só se houver gancho real com ${food ? "comida/rolê" : `o que o negócio vende (${business.niche})`}), safety (0 a 1: 0 para tragédia, morte, política, crime, religião, polêmica, marca de terceiro; 1 para assunto leve), angle (como a marca entra no assunto em UMA frase, usando ${food ? "o cardápio real e gravações reais da cozinha/salão" : "os produtos/serviços reais e gravações reais da loja, do atendimento e da equipe"}; nunca imagem gerada por IA), rationale (por que vale ou não, 1 frase), keywords (3 a 5 palavras do que precisaria aparecer no vídeo, ex.: ${food ? '"chapa", "smash", "batata", "salão cheio"' : '"vitrine", "atendimento", "antes e depois", "equipe"'}).`,
            parts: [
              {
                text: JSON.stringify(
                  candidates.map((c, index) => ({
                    index,
                    assunto: c.label,
                    tipo: c.kind,
                    evidencia: c.evidence.map((e) => `${e.source}: ${cut(e.detail, 160)}`),
                  })),
                ),
              },
            ],
            schema,
            temperature: 0.2,
            maxOutputTokens: 6000,
          });
          judged = out.items;
          llmOk = true;
        } catch (error) {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: `LLM indisponível (${(error as Error).message.slice(0, 120)}). Usando modo determinístico`,
          });
        }
      }
      if (!llmOk) {
        judged = candidates.map((c, index) => ({
          index,
          relevance: c.kind === "busca" || c.kind === "social" ? 0.15 : 0.7,
          safety: 0.9,
          angle:
            c.kind === "data"
              ? (c.evidence[0].detail.split("·")[1]?.trim() ?? c.label)
              : `Conectar "${c.label}" ${food ? "ao cardápio da casa" : "aos produtos e serviços da casa"}`,
          rationale: "Classificação heurística (sem LLM).",
          keywords: business.menuHighlights.slice(0, 3).map((m) => normalizeTag(m)),
        }));
      }

      const byIndex = new Map(judged.map((j) => [j.index, j]));
      const scored = candidates.flatMap((c, index) => {
        const j = byIndex.get(index);
        if (!j) return [];
        const scores = {
          velocity: c.velocity,
          relevance: clamp01(j.relevance),
          mediaFit: mediaTags.length
            ? mediaFitScore(
                stringList(j.keywords, 5, 40).map(normalizeTag),
                mediaTags.map((t) => t.map(normalizeTag)),
              )
            : 0.5,
          shelfLife: shelfLifeScore(c.deadline, now),
          safety: clamp01(j.safety),
        };
        const score = trendScore(scores);
        return [
          {
            key: c.key.slice(0, 200),
            label: cut(c.label, 120),
            kind: c.kind,
            evidence: c.evidence,
            scores,
            score,
            deadline: c.deadline,
            angle: cut(j.angle, 300),
            rationale: cut(j.rationale, 300),
            status: score > 0 ? ("ativa" as const) : ("descartada" as const),
          },
        ];
      });
      // Guarda as 8 melhores e algumas descartadas (transparência: o dono vê por que ignoramos).
      const isActive = (s: (typeof scored)[number]) => s.score > 0 && s.scores.relevance >= 0.3;
      const active = scored
        .filter(isActive)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
      const dropped = scored
        .filter((s) => !isActive(s))
        .sort((a, b) => b.scores.velocity - a.scores.velocity)
        .slice(0, 4)
        .map((s) => ({ ...s, status: "descartada" as const }));
      const keep = [...active, ...dropped];
      await ctx.runMutation(internal.trends.replace, { businessId, items: keep });
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `${keep.filter((k) => k.status === "ativa").length} tendências relevantes de ${candidates.length} sinais`,
      });
      return keep.length;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});
