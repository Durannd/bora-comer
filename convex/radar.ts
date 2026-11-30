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
import { clusterByName, dedupeCandidates, heatScore, mergeInto, lexicalFit, momentumOf, ongoingUntil, pautaWhy, pickPautas, type JudgeCandidate } from "./lib/trendJudge";
import { noDashes } from "./lib/research";
import { mediaFitScore, shelfLifeScore, trendScore, velocityFromTraffic } from "./lib/trendScore";
import { radarResearch } from "./research";

type Candidate = JudgeCandidate;

const EVENT_RE = /festival|fest\b|feira|evento|show|semana d|encontro|circuito|competi|concurso|inaugura/i;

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
    : { source: "Assuntos de sempre do segmento (sem pesquisa na web)", items: GENERAL_PRIOR };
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
        required: ["index", "relevance", "safety", "angle", "rationale", "keywords", "title"],
        properties: {
          index: { type: "INTEGER" },
          relevance: { type: "NUMBER" },
          safety: { type: "NUMBER" },
          angle: { type: "STRING" },
          rationale: { type: "STRING" },
          keywords: { type: "ARRAY", items: { type: "STRING" } },
          title: { type: "STRING" },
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
      const { business, media, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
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
            engagement: velocityFromTraffic(t.traffic),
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
              web: true,
              evidence: [{ source: new URL(r.url).hostname.replace("www.", ""), term: r.title, detail: r.snippet, url: r.url }],
            });
          }
        } catch (error) {
          await log(`Firecrawl indisponível: ${(error as Error).message}`);
        }
      }

      // 4b. Pesquisa dos últimos 30 dias (busca do Google via Gemini, cache de 24 h). Cobre a busca web
      // quando o Firecrawl está desligado; falha aqui nunca derruba o ciclo.
      try {
        const { findings } = await radarResearch(ctx, businessId, business, log, now);
        for (const f of findings) {
          // Prazo: o dia do evento (data futura) ou o último dia de algo em andamento ("segue até 13 de dezembro").
          const until = ongoingUntil(f.text, now);
          const eventDay =
            f.date && Date.parse(`${f.date}T23:00:00-03:00`) > now
              ? Date.parse(`${f.date}T23:00:00-03:00`)
              : until
                ? Date.parse(`${until}T23:00:00-03:00`)
                : 0;
          candidates.push({
            key: `web:${normalizeTag(f.text).slice(0, 80)}`,
            label: cut(f.text, 120),
            kind: EVENT_RE.test(f.text) ? "evento" : "nicho",
            velocity: 0.4,
            deadline: eventDay || endOfDay(now + 5 * 24 * HOUR),
            web: true,
            evidence: f.sources.slice(0, 3).map((src) => ({
              source: src.title,
              term: cut(f.text, 80),
              detail: cut(f.text, 240),
              url: src.url,
              ...(f.date ? { date: f.date } : {}),
            })),
          });
        }
      } catch (error) {
        await log(`Pesquisa na web indisponível: ${(error as Error).message.slice(0, 120)}`);
      }

      // 5. YouTube em alta (opcional).
      const yt = await youtubeMostPopular("BR").catch(() => []);
      for (const video of yt.slice(0, 5)) {
        candidates.push({
          key: `yt:${video.url}`,
          label: video.title,
          kind: "social",
          velocity: velocityFromTraffic(String(video.views)),
          engagement: velocityFromTraffic(String(video.views)),
          deadline: endOfDay(now + 72 * HOUR),
          evidence: [{ source: "YouTube", term: video.title, detail: `${video.views.toLocaleString("pt-BR")} visualizações`, url: video.url }],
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
      const rawCount = candidates.length;
      // Juiz, passo 1: o mesmo assunto vindo de fontes diferentes vira um candidato só (evidências somadas).
      const merged = dedupeCandidates(candidates).slice(0, 60);
      candidates.length = 0;
      candidates.push(...merged);
      await log(`${rawCount} sinais candidatos (${candidates.length} depois de juntar repetidos) · ${mediaTags.length} mídias prontas na biblioteca`);
      const offers = knowledge.filter((k) => k.kind === "oferta").map((k) => cut(k.text, 100)).slice(0, 4);

      // Julgamento do LLM: relevância para ESTE negócio, segurança de marca e ângulo.
      type Judgement = { index: number; relevance: number; safety: number; angle: string; rationale: string; keywords: string[]; title?: string };
      let judged: Judgement[] = [];
      let llmOk = false;
      const food = isFoodNiche(business.niche);
      if (hasGemini()) {
        try {
          const out = await geminiJson<{ items: Judgement[] }>({
            system: `Você é o Radar de tendências do ${business.name}: ${business.niche} em ${business.neighborhood}, ${business.city}. Público: ${business.audience}. Tom: ${business.tone}. ${food ? "Cardápio" : "Produtos/serviços em destaque"}: ${business.menuHighlights.join(", ")}.${offers.length ? ` Ofertas vigentes: ${offers.join("; ")}.` : ""} Responda um item para CADA candidato, usando o mesmo "index". Assuntos de clima, eventos ou notícias de OUTRAS cidades têm relevance 0. Se dois candidatos forem o mesmo assunto (ex.: chuva no Open-Meteo e alerta de chuva no Google Trends), dê relevance alta só ao mais local e 0 ao outro. Avalie: relevance (0 a 1: dá para a marca entrar nesse assunto de forma natural e útil para o público? futebol/novela/celebridade só se houver gancho real com ${food ? "comida/rolê" : `o que o negócio vende (${business.niche})`}), safety (0 a 1: 0 para tragédia, morte, política (inclui evento de partido, sindicato ou movimento político), crime, religião, polêmica, campanha de marca famosa; 1 para assunto leve), angle (como a marca entra no assunto em UMA frase, usando ${food ? "o cardápio real e gravações reais da cozinha/salão" : "os produtos/serviços reais e gravações reais da loja, do atendimento e da equipe"}; nunca imagem gerada por IA), rationale (por que vale ou não, 1 frase), keywords (3 a 5 palavras do que precisaria aparecer no vídeo, ex.: ${food ? '"chapa", "smash", "batata", "salão cheio"' : '"vitrine", "atendimento", "antes e depois", "equipe"'}), title (nome curto do assunto, 2 a 6 palavras, nomes próprios primeiro, ex.: "CWBurguer Fest até 13/12"). Achados da web (evento/nicho com data e site) são o que a cidade e o ramo estão comentando: valem pelo ASSUNTO. Evento, festival ou novidade do MESMO ramo na mesma cidade tem relevance de 0,6 a 0,9 mesmo sendo de outros negócios (a cidade está falando do que a marca vende); tendência do ramo no Brasil, até 0,6; novidade de outra cidade específica, 0. O angle nunca diz que a marca participa do evento nem copia a promoção de outro; ele pega carona no assunto com o que a casa já tem.`,
            parts: [
              {
                text: JSON.stringify(
                  candidates.map((c, index) => ({
                    index,
                    assunto: c.label,
                    tipo: c.kind,
                    evidencia: c.evidence.slice(0, 3).map((e) => `${e.source}${e.date ? ` (${e.date})` : ""}: ${cut(e.detail, 160)}`),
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
        } catch {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: "A IA não respondeu agora; segui com o modo básico (sem IA)",
          });
        }
      }
      if (!llmOk) {
        judged = candidates.map((c, index) => ({
          index,
          relevance: c.web
            ? 0.3 + 0.5 * lexicalFit(`${c.label} ${c.evidence.map((e) => e.detail).join(" ")}`, `${business.niche} ${business.menuHighlights.join(" ")} ${business.neighborhood}`)
            : c.kind === "busca" || c.kind === "social"
              ? 0.15
              : 0.7,
          safety: 0.9,
          angle:
            c.kind === "data"
              ? (c.evidence[0].detail.split("·")[1]?.trim() ?? c.label)
              : `Conectar "${c.label}" ${food ? "ao cardápio da casa" : "aos produtos e serviços da casa"}`,
          rationale: "Classificado pelas regras básicas (sem IA).",
          keywords: business.menuHighlights.slice(0, 3).map((m) => normalizeTag(m)),
        }));
      }

      const byIndex = new Map(judged.map((j) => [j.index, j]));
      // Juiz, passo 2: achados da web que a IA nomeou igual viram um assunto só, com as fontes somadas
      // (o principal é o de maior relevância no grupo).
      const judgedList = candidates.flatMap((c, index) => {
        const j = byIndex.get(index);
        return j ? [{ c, j }] : [];
      });
      const groups = clusterByName(
        judgedList.map(({ c, j }) => (c.web && j.title?.trim() ? j.title : c.label)),
        judgedList.map(({ c }) => !c.web),
        0.5,
        judgedList.map(({ c }) => `${c.label} ${c.evidence[0]?.detail ?? ""}`),
      );
      const final = groups.map((g) => {
        const members = g.map((i) => judgedList[i]).sort((a, b) => clamp01(b.j.relevance) - clamp01(a.j.relevance));
        return { c: mergeInto(members[0].c, members.slice(1).map((m) => m.c)), j: members[0].j };
      });
      const scored = final.flatMap(({ c, j }) => {
        const momentum = momentumOf(c, now);
        // Juiz, passo 2: assunto da web ganha "calor" por recência, fontes independentes e engajamento.
        const scores = {
          velocity: c.web || c.engagement !== undefined ? Math.max(c.velocity, heatScore(c, now)) : c.velocity,
          relevance: clamp01(j.relevance),
          mediaFit: mediaTags.length
            ? mediaFitScore(
                stringList(j.keywords, 5, 40).map(normalizeTag),
                mediaTags.map((t) => t.map(normalizeTag)),
              )
            : 0.5,
          shelfLife: momentum === "esfriando" ? Math.min(0.3, shelfLifeScore(c.deadline, now)) : shelfLifeScore(c.deadline, now),
          safety: clamp01(j.safety),
        };
        const score = trendScore(scores);
        return [
          {
            key: c.key.slice(0, 200),
            label: cut(noDashes(c.web && j.title?.trim() ? j.title : c.label), 120),
            kind: c.kind,
            evidence: c.evidence.slice(0, 5),
            scores,
            score,
            deadline: c.deadline,
            angle: cut(noDashes(j.angle), 300),
            rationale: cut(noDashes(j.rationale), 300),
            status: score > 0 ? ("ativa" as const) : ("descartada" as const),
            ...(momentum ? { momentum } : {}),
            why: pautaWhy(c, now),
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
      // Juiz, passo 3: 3 a 5 pautas da semana (variedade de tipo), cada uma com o porquê e a fonte.
      // Pauta prefere assunto com link da fonte; o prior fixo do nicho (sem pesquisa) só entra se faltar assunto.
      const pautas = new Set(
        pickPautas(
          active.map((a) => ({
            key: a.key,
            kind: a.kind,
            score: a.score + (a.evidence.some((e) => e.url) ? 0.1 : 0) - (a.key.startsWith("nicho:") ? 0.15 : 0),
            active: true,
          })),
        ),
      );
      const keep = [...active.map((a) => ({ ...a, pauta: pautas.has(a.key) })), ...dropped];
      if (pautas.size) await log(`Pautas da semana: ${active.filter((a) => pautas.has(a.key)).map((a) => a.label).join(" · ")}`);
      await ctx.runMutation(internal.trends.replace, { businessId, items: keep });
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `${keep.filter((k) => k.status === "ativa").length} tendências relevantes de ${rawCount} sinais · ${pautas.size} pautas da semana`,
      });
      return keep.length;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});
