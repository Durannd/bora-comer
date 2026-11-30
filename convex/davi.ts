// Davi · Diagnóstico: cruza métricas próprias com concorrentes e aponta gaps com evidência.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { geminiJson, hasGemini } from "./lib/gemini";
import { computeStats, type ReputationStats, type StatsWithRatings } from "./lib/stats";
import { isFoodNiche } from "./lib/niche";
import { cut } from "./lib/text";
import { shareLabel } from "./lib/learning";
import { allowedNumbers, guardInsights, type GuardInfo } from "./lib/guards";
import { profileTextOf } from "./lib/instagram";
import type { DossieResult } from "./dossie";
import type { Dossie } from "./lib/dossie";

type Insight = {
  kind: "gap" | "forca" | "oportunidade" | "ameaca";
  title: string;
  detail: string;
  severity: number;
  evidence: Id<"signals">[];
  metric?: string;
  guard?: GuardInfo;
};

const schema = {
  type: "OBJECT",
  required: ["insights"],
  properties: {
    insights: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["kind", "title", "detail", "severity", "evidence"],
        properties: {
          kind: { type: "STRING", enum: ["gap", "forca", "oportunidade", "ameaca"] },
          title: { type: "STRING" },
          detail: { type: "STRING" },
          severity: { type: "INTEGER" },
          evidence: { type: "ARRAY", items: { type: "INTEGER" } },
          metric: { type: "STRING" },
        },
      },
    },
  },
};

const THEME_LABEL: Record<string, string> = {
  entrega: "entrega",
  atendimento: "atendimento",
  sabor: "sabor",
  preco: "preço",
  porcao: "porção",
  ambiente: "ambiente",
  tempo_espera: "tempo de espera",
  cardapio: "cardápio/variedade",
  embalagem: "embalagem",
  cobranca: "cobrança",
  horario: "horário",
  geral: "geral",
  // N15: temas de serviços, loja e genéricos.
  resultado: "resultado",
  agendamento: "agendamento",
  higiene: "higiene",
  profissional: "profissional",
  produto: "produto",
  variedade: "variedade",
  troca: "troca/devolução",
  prazo: "prazo",
  qualidade: "qualidade",
};

/** Diagnóstico determinístico (fallback sem LLM, e base numérica para o LLM). */
/**
 * `ownRating`: a nota do próprio negócio no Google (a mesma das telas: oficial quando há leitura), para
 * comparar com a nota Google do concorrente. Sem ela, cai na média das guardadas (testes antigos).
 */
export function deterministicInsights(
  stats: ReputationStats,
  own: Doc<"signals">[],
  competitors: Doc<"competitors">[],
  ownRating: number | null = stats.averageRating,
): Insight[] {
  const out: Insight[] = [];
  for (const t of stats.themes.filter((t) => t.negative >= 2).slice(0, 3)) {
    out.push({
      kind: "gap",
      title: `Reclamações recorrentes de ${THEME_LABEL[t.theme] ?? t.theme}`,
      detail: `${t.negative} de ${t.total} menções sobre ${THEME_LABEL[t.theme] ?? t.theme} são negativas.`,
      severity: Math.min(5, 2 + t.negative),
      evidence: own
        .filter((s) => s.sentiment === "negativo" && s.themes?.includes(t.theme))
        .slice(0, 4)
        .map((s) => s._id),
      metric: `${Math.round(t.negativeShare * 100)}% das menções são reclamações`,
    });
  }
  const best = [...competitors].sort((a, b) => b.rating - a.rating)[0];
  const br = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (best && ownRating !== null && Math.round((best.rating - ownRating) * 10) > 0) {
    const gap = Math.round((best.rating - ownRating) * 10) / 10;
    out.push({
      kind: "ameaca",
      title: `${best.name} está ${br(gap)} ${gap < 2 ? "ponto" : "pontos"} acima na nota`,
      detail: `Diferenciais observados: ${best.strengths.join("; ")}.`,
      severity: 4,
      evidence: [],
      metric: `${br(best.rating)} contra ${br(ownRating)} no Google`,
    });
  }
  const praised = stats.themes.filter((t) => t.positive >= 3).sort((a, b) => b.positive - a.positive)[0];
  if (praised) {
    out.push({
      kind: "forca",
      title: `Clientes amam o ${THEME_LABEL[praised.theme] ?? praised.theme}`,
      detail: `${praised.positive} menções positivas. É o que o conteúdo deve mostrar.`,
      severity: 3,
      evidence: own
        .filter((s) => s.sentiment === "positivo" && s.themes?.includes(praised.theme))
        .slice(0, 4)
        .map((s) => s._id),
    });
  }
  if (stats.responseRate < 0.5) {
    out.push({
      kind: "oportunidade",
      title: "Responder às avaliações",
      detail: `Só ${Math.round(stats.responseRate * 100)}% das avaliações têm resposta. A Lia já deixou rascunhos prontos.`,
      severity: 3,
      evidence: [],
    });
  }
  return out;
}

/** Insights que só o dossiê enxerga: lacuna nas respostas de IA e formato que rende mais na página. */
export function dossieInsights(d: Pick<Dossie, "visibilidade" | "instagram" | "fatos">): Insight[] {
  const out: Insight[] = [];
  const q = d.visibilidade?.perguntasSemMarca[0];
  if (q)
    out.push({
      kind: "oportunidade",
      title: "A IA não cita a casa numa pergunta que o cliente faz",
      detail: `Quando perguntam "${q.question}", as IAs indicam ${q.quemAparece.slice(0, 2).join(", ") || "outros lugares"}. Um post que responde essa pergunta (e entra nas perguntas frequentes da sua página) ajuda a mudar isso.`,
      severity: 3,
      evidence: [],
    });
  const best = d.instagram?.melhorFormato;
  const fato = d.fatos.find((f) => f.fonte === "instagram" && f.meta === best?.metric);
  if (best && fato)
    out.push({
      kind: "forca",
      title: `${best.format === "reel" ? "Reel" : best.format === "carrossel" ? "Carrossel" : "Foto"} é o que mais rende na sua página`,
      detail: `${fato.texto[0].toUpperCase()}${fato.texto.slice(1)}. Vale priorizar esse formato nos próximos posts.`,
      severity: 2,
      evidence: [],
      metric: `${String(best.ratio).replace(".", ",")}x`,
    });
  return out;
}

export const run = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => {
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "davi",
      task: "Procurando pontos a melhorar e comparando com os concorrentes",
    });
    try {
      const { business, competitors, signals, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, {
        businessId,
      });
      const own = signals.filter((s) => !s.competitorId && s.analyzed);
      const stats = computeStats(signals);
      // A9: a nota que as telas mostram (oficial do canal quando há leitura), não a média das guardadas.
      const rated: StatsWithRatings = await ctx.runQuery(internal.signals.statsFor, { businessId });
      const ownGoogle = rated.bySource.find((b) => b.source === "google")?.rating ?? null;
      const shown = rated.headline?.rating ?? null;
      await ctx.runMutation(internal.runs.log, {
        runId,
        line: `Nota ${shown === null ? "—" : shown.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} · ${stats.total} avaliações e comentários lidos`,
      });
      // Dossiê: Instagram por formato, perguntas em que a IA não cita a casa, benchmarks e cliques /r/.
      const dossie: DossieResult = await ctx.runQuery(internal.dossie.get, { businessId });
      const deterministic = [...deterministicInsights(stats, own, competitors, ownGoogle), ...dossieInsights(dossie)];
      let items: Insight[] = deterministic;
      // Trava: mesma fonte de ofertas da Nina e da publicação; números permitidos = os que o código calculou.
      const guardCtx = {
        profileText: profileTextOf(business, knowledge),
        competitorNames: competitors.map((c) => c.name),
        allowed: allowedNumbers(stats, [
          ...deterministic.flatMap((d) => [d.title, d.detail, d.metric]),
          ...competitors.flatMap((c) => [...c.strengths, c.notes, ...c.topFormats]),
          ...dossie.fatos.map((f) => f.texto),
        ]),
        deterministic,
      };

      if (hasGemini() && own.length) {
        try {
          const recent = own.sort((a, b) => b.date - a.date).slice(0, 60);
          const out = await geminiJson<{
            insights: Array<{
              kind: Insight["kind"];
              title: string;
              detail: string;
              severity: number;
              evidence: number[];
              metric?: string;
            }>;
          }>({
            system: `Você é Davi, analista de dados do ${business.name} (${business.niche}, ${business.neighborhood}, ${business.city}). Objetivo do dono: "${business.goal}". Gere de 4 a 7 insights ACIONÁVEIS: gaps (o que está custando nota/pedidos), forças (o que os clientes amam e deve virar conteúdo), oportunidades (o que concorrentes fazem e nós não) e ameaças. Use os números das métricas fornecidas (não recalcule nem invente) e cite evidências pelo índice do sinal. title: até 70 caracteres, direto. detail: até 2 frases com o porquê e o impacto. severity de 1 a 5. metric: um número curto que comprove ESTE insight, do mesmo assunto do title (ex.: ${isFoodNiche(business.niche) ? '"6 de 9 pedidos de delivery"' : '"6 de 9 avaliações sobre atendimento"'}); nunca use o número de outro tema, e se não houver número do assunto, deixe metric vazio. Compare explicitamente com concorrentes quando houver dado. Escreva em português simples para o dono: use as porcentagens já prontas (campo "reclamacoes"/"elogios" de cada tema) exatamente como vieram; nunca use jargão como "share", "share negativo", "lift" ou "ratio" (diga "das menções são reclamações", "acima/abaixo da média"). Tom: descreva o que os clientes disseram, sempre com contagem ("4 de 9 avaliações citam…"); não julgue pessoas (nada de "péssimo", "descaso", "atendimento inexistente", "culpa da ${isFoodNiche(business.niche) ? "cozinha" : "equipe"}") e não afirme causa sem dado. Não sugira desconto, cupom ou brinde.`,
            parts: [
              {
                text: JSON.stringify({
                  metricas: {
                    ...stats,
                    // Razões já em texto: o modelo não recalcula porcentagem (evita "reduziram 66%" errado).
                    themes: stats.themes.map((t) => ({
                      tema: t.theme,
                      mencoes: t.total,
                      reclamacoes: `${t.negative} de ${t.total} (${shareLabel(t.negativeShare, "das menções")})`,
                      elogios: `${t.positive} de ${t.total}`,
                    })),
                    responseRate: shareLabel(stats.responseRate, "das avaliações com resposta aprovada"),
                  },
                  concorrentes: competitors.map((c) => ({
                    nome: c.name,
                    bairro: c.neighborhood,
                    nota: c.rating || null,
                    avaliacoes: c.reviewCount || null,
                    postsPorSemana: c.postsPerWeek || null,
                    formatos: c.topFormats,
                    diferenciais: c.strengths,
                    notas: c.notes,
                  })),
                  // Fatos já calculados (Instagram, IA, benchmarks, cliques): use-os como vieram.
                  dossie: dossie.texto,
                  sinais: recent.map((s, i) => ({
                    i,
                    fonte: s.source,
                    nota: s.rating ?? null,
                    sentimento: s.sentiment,
                    temas: s.themes,
                    texto: cut(s.text, 300),
                  })),
                }),
              },
            ],
            schema,
            temperature: 0.2,
          });
          const llm = out.insights.slice(0, 7).map((i) => ({
            kind: i.kind,
            title: cut(i.title, 90),
            detail: cut(i.detail, 400),
            severity: Math.min(5, Math.max(1, Math.round(i.severity))),
            evidence: i.evidence
              .filter((n) => recent[n])
              .slice(0, 5)
              .map((n) => recent[n]._id),
            metric: cut(i.metric, 60) || undefined,
          }));
          if (llm.length >= 3) {
            const guarded = guardInsights<Insight>(llm, guardCtx);
            // Os do dossiê (IA/Instagram) entram sempre: o modelo costuma olhar só para as avaliações.
            items = [...guarded.items, ...dossieInsights(dossie)].slice(0, 9);
            if (guarded.adjusted) {
              await ctx.runMutation(internal.runs.log, {
                runId,
                line: `Trava: ${guarded.adjusted} ${guarded.adjusted === 1 ? "trecho ajustado" : "trechos ajustados"} (promessa, tom ou número sem fonte)`,
              });
            }
          }
        } catch {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: "A IA não respondeu agora; segui com o modo básico (sem IA)",
          });
        }
      }
      await ctx.runMutation(internal.insights.replace, { businessId, items });
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: `${items.length} insights com evidência` });
      return items.length;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});
