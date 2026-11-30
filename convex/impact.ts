// "Trabalho poupado": estimativa transparente do que os agentes fizeram no lugar da pessoa que
// cuida sozinha do digital (o público da trilha Logística & automação). Minutos por tarefa são
// premissas declaradas na tela, não medição.
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { activeCompetitors } from "./lib/demoScope";
import { tenantQuery } from "./lib/tenancy";
import { needsYouSignal } from "./lib/triage";

export const MINUTES = {
  lerAvaliacao: 1,
  rascunharResposta: 4,
  roteirizarPost: 45,
  pesquisarConcorrente: 20,
  avaliarTendencia: 3,
  medirVisibilidade: 40,
  montarPlano: 30,
};

export async function workSavedData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const signals = await ctx.db
    .query("signals")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const competitors = activeCompetitors(
    await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect(),
  );
  const trends = await ctx.db
    .query("trends")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const visibility = await ctx.db
    .query("visibilityRuns")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const actions = await ctx.db
    .query("actions")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const own = signals.filter((s) => !s.competitorId);
  const items = [
    {
      label: "Avaliações e comentários lidos e classificados",
      count: own.filter((s) => s.analyzed).length,
      minutes: MINUTES.lerAvaliacao,
    },
    { label: "Respostas rascunhadas", count: own.filter((s) => s.replyDraft).length, minutes: MINUTES.rascunharResposta },
    {
      label: "Posts roteirizados com a sua mídia",
      count: posts.filter((p) => p.takes.length > 0).length,
      minutes: MINUTES.roteirizarPost,
    },
    { label: "Concorrentes acompanhados", count: competitors.length, minutes: MINUTES.pesquisarConcorrente },
    { label: "Tendências avaliadas", count: trends.length, minutes: MINUTES.avaliarTendencia },
    {
      label: "Medições de visibilidade em IA",
      count: visibility.filter((r) => r.status === "pronto").length,
      minutes: MINUTES.medirVisibilidade,
    },
    { label: "Planos da semana montados", count: actions.length ? 1 : 0, minutes: MINUTES.montarPlano },
  ];
  const totalMinutes = items.reduce((s, i) => s + i.count * i.minutes, 0);
  const sources = new Set(own.map((s) => s.source)).size;
  const approved = own.filter((s) => s.replyStatus === "aprovada").length;
  return {
    items,
    totalMinutes,
    sources,
    approvedReplies: approved,
    // M11: o mesmo número da Hoje/Escuta ("precisa de você"), não uma contagem própria.
    pendingReplies: own.filter(needsYouSignal).length,
  };
}

export const workSaved = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => workSavedData(ctx, businessId),
});
