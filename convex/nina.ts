// Nina · Estúdio: transforma tendência ou insight em roteiro de Reel usando SÓ a mídia real do dono.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { geminiJson, hasGemini } from "./lib/gemini";
import { isFoodNiche } from "./lib/niche";
import { clichesIn, dishesWithoutMedia, inventedPromises } from "./lib/guards";
import { knowledgeBlock, learnings, liftLabel } from "./lib/learning";
import { planFormat, type FormatPlan } from "./lib/formatPlan";
import { goalFromText, playbookBlock, selectPrinciples, validPrincipleIds } from "./lib/playbook";
import { consumeBudget, libraryProblem, toUserError } from "./lib/protect";
import { tenantAction } from "./lib/tenancy";
import { libraryRows } from "./media";
import { bestSlot, weekdayLabel } from "./lib/schedule";
import { preferredHours } from "./lib/instagram";
import { ctaPhone, cut, scrubPlaceholderPhones, stringList } from "./lib/text";
import { diaryContextBlock, soldOutLast, soldOutMentions, usesDiary } from "./lib/diary";

type Script = {
  title: string;
  format: "reel" | "carrossel" | "foto";
  hook: string;
  takes: Array<{ media: number; start: number; end: number; overlay: string }>;
  caption: string;
  hashtags: string[];
  ctaChannel: string;
  ctaText: string;
  audioKind: "em_alta" | "original" | "royalty_free";
  audioName: string;
  rationale: string;
  principios?: string[];
};

const schema = {
  type: "OBJECT",
  required: [
    "title",
    "format",
    "hook",
    "takes",
    "caption",
    "hashtags",
    "ctaChannel",
    "ctaText",
    "audioKind",
    "audioName",
    "rationale",
    "principios",
  ],
  properties: {
    title: { type: "STRING" },
    format: { type: "STRING", enum: ["reel", "carrossel", "foto"] },
    hook: { type: "STRING" },
    takes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["media", "start", "end", "overlay"],
        properties: { media: { type: "INTEGER" }, start: { type: "NUMBER" }, end: { type: "NUMBER" }, overlay: { type: "STRING" } },
      },
    },
    caption: { type: "STRING" },
    hashtags: { type: "ARRAY", items: { type: "STRING" } },
    ctaChannel: { type: "STRING", enum: ["whatsapp", "ifood", "reserva", "visita"] },
    ctaText: { type: "STRING" },
    audioKind: { type: "STRING", enum: ["em_alta", "original", "royalty_free"] },
    audioName: { type: "STRING" },
    rationale: { type: "STRING" },
    principios: { type: "ARRAY", items: { type: "STRING" } },
  },
};

// O roteiro base aplica de fato estes princípios: um CTA só e, no Reel, gancho curto no 1º take e som original.
const FALLBACK_PRINCIPLES = { reel: ["gancho_1_5s", "asmr_som", "cta_unico"], outro: ["cta_unico"] };

/** Roteiro base quando a IA está indisponível: neutro, sem nenhuma promessa comercial. */
function fallbackScript(brief: string, media: Doc<"media">[], business: Doc<"businesses">, plan: FormatPlan): Script {
  const picks = media.slice(0, plan.format === "foto" ? 1 : plan.format === "reel" ? 6 : 5);
  const city = business.city.split(",")[0].toLowerCase().replace(/\s+/g, "");
  const niche = business.niche.split(" ")[0].toLowerCase();
  const format = plan.format;
  const food = isFoodNiche(business.niche);
  return {
    title: cut(brief.split("—")[0].trim(), 70),
    format,
    hook: "Feito aqui, agora 👀",
    takes: picks.map((m, i) => ({
      media: i,
      start: m.scenes?.[0]?.start ?? 0,
      end: m.kind === "video" ? (m.scenes?.[0]?.end ?? 3) : 2.5,
      overlay: i === 0 ? (food ? "Feito na hora" : "Feito com cuidado") : "",
    })),
    caption: `Do jeito de sempre, ${food ? "feito na hora" : "com o cuidado de sempre"} aqui no ${business.neighborhood}.\n\n${food ? "Peça" : "Chama"} pelo WhatsApp${ctaPhone(business.ctas.whatsapp) ? `: ${ctaPhone(business.ctas.whatsapp)}` : " do perfil"}`,
    hashtags: [`#${city}`, `#${niche}`, `#${business.neighborhood.toLowerCase().replace(/\s+/g, "")}`],
    ctaChannel: business.ctas.whatsapp ? "whatsapp" : business.ctas.ifood ? "ifood" : "visita",
    ctaText: business.ctas.whatsapp ? "Peça pelo WhatsApp" : "Vem pra cá",
    audioKind: "original",
    audioName: "Som original do ambiente",
    rationale: "⚠️ Roteiro base: a IA estava indisponível, revise o texto antes de aprovar.",
    principios: format === "reel" ? FALLBACK_PRINCIPLES.reel : FALLBACK_PRINCIPLES.outro,
  };
}

export const generate = internalAction({
  args: {
    businessId: v.id("businesses"),
    trendId: v.optional(v.id("trends")),
    insightId: v.optional(v.id("insights")),
    // Assunto pedido pelo dono no copiloto ("noite de tecnologia no salão"): vira o brief do roteiro.
    brief: v.optional(v.string()),
    // Quem pediu (copiloto, botão "Criar post", ciclo): define o diário de hoje que entra no roteiro.
    userId: v.optional(v.id("users")),
  },
  handler: async (ctx, { businessId, trendId, insightId, brief: request, userId }): Promise<Id<"posts">> => {
    // Biblioteca vazia: avisa antes de abrir uma execução (o escritório não mostra a Nina "falhando").
    const problem = libraryProblem(await ctx.runQuery(internal.nina.libraryCounts, { businessId, userId }));
    if (problem) throw new ConvexError(problem);
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "nina",
      task: "Roteirizando conteúdo com a mídia real do dono",
    });
    try {
      const { business, trends, insights, competitors, knowledge, posts }: BusinessContext = await ctx.runQuery(
        internal.businesses.context,
        {
          businessId,
        },
      );
      const recent: Doc<"posts">[] = await ctx.runQuery(internal.reports.recentPosts, { businessId });
      const occupied = recent.filter((p) => p.status === "aprovacao" || p.status === "agendado").map((p) => p.scheduledFor);
      const trend = trendId ? trends.find((t) => t._id === trendId) : undefined;
      const insight = insightId ? insights.find((i) => i._id === insightId) : undefined;
      // Diário do dia: o que tem/acabou hoje, eventos e clima (só o que quem pediu pode ver).
      const diary = await ctx.runQuery(internal.diary.forEngine, { businessId, userId });
      const acabou = diary.tags.acabou;
      // Biblioteca por visitante: a mídia compartilhada + a do convidado que pediu (também quando a
      // geração roda agendada, sem identidade: copiloto e ciclo).
      const media: Doc<"media">[] = await ctx.runQuery(internal.media.libraryFor, {
        businessId,
        ...(diary.guestUserId ? { userId: diary.guestUserId } : {}),
      });
      const mediaText = (m: Doc<"media">) => `${m.description ?? ""} ${(m.tags ?? []).join(" ")} ${(m.dishes ?? []).join(" ")}`;
      const library = soldOutLast(
        media.filter((m) => m.status === "pronto").sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0)),
        acabou,
        mediaText,
      ).slice(0, 24);
      if (!library.length) throw new ConvexError(libraryProblem({ total: media.length, ready: 0 })!);
      const highlight = diary.tags.disponivel[0];
      const asked = request?.replace(/\s+/g, " ").trim().slice(0, 200) || undefined;
      const brief = trend
        ? `${trend.label} — ${trend.angle}${asked ? ` (pedido do dono: ${asked})` : ""}`
        : insight
          ? `${insight.title} — ${insight.detail}${asked ? ` (pedido do dono: ${asked})` : ""}`
          : asked
            ? asked
            : highlight
              ? `Destaque do dia: ${highlight} (o dono anotou no diário que tem hoje)`
              : `Post de destaque do ${isFoodNiche(business.niche) ? "prato" : "produto ou serviço"} mais elogiado`;
      // O escritório virtual é do negócio todo: na demo, nada do diário (nem o brief tirado dele) vai para o log.
      const privateRun = Boolean(diary.guestUserId) && diary.count > 0;
      if (diary.count)
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: privateRun ? `Diário de hoje: ${diary.count} anotação(ões) de quem pediu` : `Diário de hoje: ${cut(diary.summary, 140)}`,
        });
      await ctx.runMutation(internal.runs.log, {
        runId,
        line:
          privateRun && brief.startsWith("Destaque do dia")
            ? "Brief: destaque do dia (diário)"
            : diary.guestUserId && asked
              ? "Brief: pedido de quem conversou com o copiloto"
              : `Brief: ${cut(brief, 140)}`,
      });
      await ctx.runMutation(internal.runs.log, { runId, line: `${library.length} mídias disponíveis` });

      // Analytics real do Instagram (quando houver): os horários que mais engajaram no perfil têm prioridade.
      const social = await ctx.runQuery(internal.instagram.latestInternal, { businessId });
      const slot = bestSlot(Date.now(), trend?.deadline, occupied, preferredHours(social?.byHour), isFoodNiche(business.niche));
      // Formato decidido ANTES da IA (funil por objetivo + mix da semana + o que a biblioteca permite).
      const weekAgo = Date.now() - 7 * 86400000;
      const plan = planFormat({
        origin: trend ? "tendencia" : insight ? "insight" : highlight && !asked ? "diario" : "manual",
        insightKind: insight?.kind,
        businessGoal: goalFromText(business.goal),
        followers: social?.followers || undefined,
        media: library.map((m) => ({ kind: m.kind === "video" ? "video" : "image", own: Boolean(m.storageId) && !m.publicPath })),
        weekFormats: recent.filter((p) => p.createdAt >= weekAgo && p.status !== "rejeitado").map((p) => p.format),
      });
      await ctx.runMutation(internal.runs.log, { runId, line: `Formato: ${plan.reason}` });
      // Playbook: só os princípios que casam com o formato escolhido, o objetivo e a origem do post.
      const playbook = selectPrinciples({
        format: plan.format,
        niche: business.niche,
        goal: goalFromText(business.goal, insight?.kind),
        trendKind: trend?.kind,
        insightKind: insight?.kind,
        max: 5,
      });
      await ctx.runMutation(internal.runs.log, { runId, line: `Playbook: ${playbook.map((p) => p.nome).join(", ")}` });
      const gaps = insights.filter((i) => i.kind === "gap" || i.kind === "ameaca").map((i) => i.title);
      let script: Script | undefined;
      const food = isFoodNiche(business.niche);
      if (hasGemini()) {
        try {
          script = await geminiJson<Script>({
            system: `Você é Nina, social media sênior do ${business.name} (${business.niche}, ${business.neighborhood}, ${business.city}). Público: ${business.audience}. Tom: ${business.tone}. Objetivo: ${business.goal}. CTAs disponíveis: ${JSON.stringify(business.ctas)}.
REGRAS ANTI-SLOP: monte o conteúdo SOMENTE com as mídias da biblioteca (referencie pelo índice "media"); nunca proponha imagem ou vídeo gerado por IA; NUNCA prometa desconto, cupom, brinde, frete grátis ou prazo que não esteja no objetivo/CTAs do negócio; nada de "link na bio" se o CTA for WhatsApp (use o número); nada de clichês ("venha conferir", "não perca"). O gancho precisa funcionar nos 3 primeiros segundos e conversar com o público local.
FORMATO OBRIGATÓRIO: ${plan.format} (objetivo: ${plan.objective}). ${plan.structure}
Takes: use mídias DIFERENTES; o primeiro é o mais impactante visualmente; para vídeos use start/end dentro das cenas com maior score; para fotos use start=0 e end entre 2 e 3.5. overlay: texto curto na tela (até 6 palavras, pode ser vazio). caption: até 400 caracteres, com quebra de linha, termina com o CTA. hashtags: 3 a 6, locais e de nicho. CTA: priorize WhatsApp quando o objetivo for pedido direto${food ? "; iFood se for conveniência; reserva/visita para salão" : "; visita (ou reserva/agendamento) para ir até a loja"}. audioKind: "em_alta" só se a tendência for de áudio/meme; senão "original" (${food ? "som da chapa/salão" : "som real da loja ou do trabalho"}) ou "royalty_free"; audioName descreve o áudio. rationale: 1 frase ligando o post à tendência/insight, aos dados e ao princípio principal. principios: ids do PLAYBOOK que o roteiro realmente aplica (1 a 4).
O post vai ao ar numa ${weekdayLabel(slot)} — não use "sextou"/"fim de semana" se não for o dia certo. NÃO prometa nada que hoje é reclamação dos clientes (pontos fracos atuais: ${gaps.join("; ") || "nenhum"}); ex.: se entrega é problema, não fale em rapidez. O texto na tela de cada take precisa corresponder ao que aparece naquela mídia (use descrição/tags/itens; ${food ? "não chame churrasqueira de chapa nem costela de smash" : "não chame um produto ou serviço pelo nome de outro"}). Regionalismo no máximo uma vez por legenda.
${(() => {
  const ls = learnings(
    posts
      .filter((p) => p.metrics)
      .map((p) => ({
        id: p._id,
        format: p.format,
        audioKind: p.audio.kind,
        origin: p.origin,
        ctaChannel: p.cta.channel,
        hook: p.hook,
        scheduledFor: p.scheduledFor,
        takes: p.takes.length,
        principles: p.principles,
        metrics: p.metrics!,
      })),
  );
  return ls.length
    ? `O QUE JÁ FUNCIONOU NESTE PERFIL (use para decidir formato, áudio, gancho e horário):\n${ls.map((l) => `- ${l.text} (${liftLabel(l.lift)})`).join("\n")}\n`
    : "";
})()}${playbookBlock(playbook)}
${knowledgeBlock(knowledge)}
${diaryContextBlock(diary.tags, business.niche)}
Referência de concorrentes (para se diferenciar, não copiar): ${competitors.map((c) => `${c.name}: ${c.topFormats.join(", ")}`).join(" | ")}.`,
            parts: [
              {
                text: JSON.stringify({
                  brief,
                  origem: trend
                    ? {
                        tipo: "tendência",
                        fontes: trend.evidence.map((e) => `${e.source}: ${e.detail}`),
                        prazo: new Date(trend.deadline).toISOString(),
                      }
                    : insight
                      ? { tipo: "insight", metrica: insight.metric }
                      : asked
                        ? {
                            tipo: "pedido do dono",
                            regra: "o roteiro é sobre o que o dono pediu; escolha as mídias que combinam com o pedido",
                          }
                        : { tipo: "manual" },
                  biblioteca: library.map((m, i) => ({
                    media: i,
                    tipo: m.kind,
                    descricao: m.description,
                    tags: m.tags,
                    pratos: m.dishes,
                    qualidade: m.quality,
                    cenas: m.scenes,
                  })),
                }),
              },
            ],
            schema: { ...schema, properties: { ...schema.properties, format: { type: "STRING", enum: [plan.format] } } },
            temperature: 0.6,
          });
        } catch (error) {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: `LLM indisponível (${(error as Error).message.slice(0, 120)}) — usando modo determinístico`,
          });
        }
      }
      if (!script) script = fallbackScript(brief, library, business, plan);
      script.format = plan.format;

      // Validação: só mídias reais da biblioteca, cortes dentro da duração.
      const takes = script.takes
        .filter((t) => library[t.media])
        .slice(0, 8)
        .map((t) => {
          const m = library[t.media];
          const start = m.kind === "video" ? Math.max(0, t.start) : 0;
          let end = m.kind === "video" ? Math.max(start + 0.8, t.end) : Math.min(4, Math.max(1.2, t.end - t.start || 2.5));
          if (m.kind === "video" && m.durationSec) end = Math.min(end, m.durationSec);
          const safeStart = Math.min(start, Math.max(0, end - 0.8));
          return { mediaId: m._id, start: safeStart, end, overlay: cut(t.overlay, 60) };
        });
      if (!takes.length) throw new ConvexError("O roteiro não usou nenhuma mídia válida da biblioteca. Tente de novo.");

      // Trava anti-promessa: oferta/prazo citado na legenda precisa existir no perfil do negócio.
      const profileText = `${business.goal} ${JSON.stringify(business.ctas)} ${knowledge
        .filter((k) => k.kind === "oferta")
        .map((k) => k.text)
        .join(" ")}`;
      const promises = inventedPromises(`${script.caption} ${script.hook} ${script.takes.map((t) => t.overlay).join(" ")}`, profileText);
      // Consistência: destaque (prato, produto ou serviço) citado precisa aparecer em alguma mídia usada; clichês denunciam voz fraca.
      const usedMedia = takes.map((t) => library.find((m) => m._id === t.mediaId)).filter((m): m is Doc<"media"> => Boolean(m));
      const fullText = `${script.caption} ${script.hook} ${script.takes.map((t) => t.overlay).join(" ")}`;
      const missingDishes = dishesWithoutMedia(
        fullText,
        business.menuHighlights,
        usedMedia.map((m) => `${m.description ?? ""} ${(m.tags ?? []).join(" ")} ${(m.dishes ?? []).join(" ")}`),
      );
      const cliches = clichesIn(fullText);
      // Trava do diário: nunca promover o que o dono disse que acabou hoje.
      const soldOut = soldOutMentions(fullText, acabou);
      const warnings = [
        soldOut.length ? `fala de ${soldOut.join(", ")}, que o diário de hoje diz que acabou` : "",
        promises.length ? `cita ${promises.map((p) => `"${p}"`).join(", ")}, que não está nas ofertas cadastradas pelo dono` : "",
        missingDishes.length ? `fala de ${missingDishes.join(", ")}, mas nenhuma imagem usada mostra isso` : "",
        cliches.length ? `usa clichê (${cliches.join(", ")})` : "",
      ].filter(Boolean);
      const usedDiary = diary.count > 0 && (brief.startsWith("Destaque do dia") || usesDiary(fullText, diary.tags));
      const base = usedDiary ? `📓 Baseado no diário de hoje. ${script.rationale}` : script.rationale;
      const rationale = warnings.length ? `⚠️ Revise: o texto ${warnings.join("; ")}. ${base}` : base;
      if (warnings.length)
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: privateRun ? `Trava: ${warnings.length} ajuste(s) no texto` : `Trava: ${warnings.join("; ")}`,
        });

      const postId = await ctx.runMutation(internal.posts.insert, {
        businessId,
        origin: trend ? "tendencia" : insight ? "insight" : "manual",
        trendId: trend?._id,
        insightId: insight?._id,
        title: cut(script.title, 90),
        format: script.format,
        hook: cut(script.hook, 140),
        takes,
        caption: scrubPlaceholderPhones(cut(script.caption, 900)),
        hashtags: stringList(script.hashtags, 6, 40).map((h) => (h.startsWith("#") ? h : `#${h}`)),
        cta: { channel: script.ctaChannel, text: cut(script.ctaText, 80) },
        audio: { kind: script.audioKind, name: cut(script.audioName, 100) },
        scheduledFor: slot,
        deadline: trend?.deadline,
        rationale: cut(rationale, 400),
        principles: validPrincipleIds(script.principios, 4),
        formatPlan: { objective: plan.objective, reason: plan.reason, suggestions: plan.suggestions, trialReel: plan.trialReel },
        ...(diary.guestUserId ? { createdByUserId: diary.guestUserId } : {}),
      });
      if (usedDiary) await ctx.runMutation(internal.nina.markUsedDiary, { postId });
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `Roteiro "${cut(script.title, 60)}" na fila de aprovação`,
      });
      return postId;
    } catch (error) {
      const detail = error instanceof ConvexError ? String(error.data) : (error as Error).message;
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail });
      throw toUserError(error, "A Nina não conseguiu montar o roteiro agora. Tente de novo em instantes.");
    }
  },
});

export const libraryCounts = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.optional(v.id("users")) },
  handler: async (ctx, { businessId, userId }) => {
    // Mesma regra da biblioteca na tela: visitante da demo só conta a própria mídia + a da equipe.
    const rows = await libraryRows(ctx, businessId, userId);
    return { total: rows.length, ready: rows.filter((m) => m.status === "pronto").length };
  },
});

/** Botão "Criar post" na UI. */
export const createPost = tenantAction({
  perm: "conteudo_criar",
  args: { trendId: v.optional(v.id("trends")), insightId: v.optional(v.id("insights")) },
  handler: async (ctx, args): Promise<Id<"posts">> => {
    // Guarda de id cruzado: tendência/insight precisam ser do mesmo negócio.
    if (args.trendId) await ctx.runQuery(internal.tenancy.assertOwned, { businessId: args.businessId, table: "trends", id: args.trendId });
    if (args.insightId)
      await ctx.runQuery(internal.tenancy.assertOwned, { businessId: args.businessId, table: "insights", id: args.insightId });
    // Confere a biblioteca ANTES de cobrar o orçamento: biblioteca vazia não gasta nada.
    const problem = libraryProblem(
      await ctx.runQuery(internal.nina.libraryCounts, { businessId: args.businessId, userId: ctx.tenant.userId }),
    );
    if (problem) throw new ConvexError(problem);
    await ctx.runMutation(internal.nina.chargeBudget, { businessId: args.businessId });
    try {
      return await ctx.runAction(internal.nina.generate, { ...args, userId: ctx.tenant.userId });
    } catch (error) {
      throw toUserError(error, "A Nina não conseguiu montar o roteiro agora. Tente de novo em instantes.");
    }
  },
});

/** Marca "baseado no diário de hoje" (campo `usedDiary` do post; o Estúdio mostra o selo). */
export const markUsedDiary = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    if (await ctx.db.get(postId)) await ctx.db.patch(postId, { usedDiary: true });
  },
});

export const chargeBudget = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => consumeBudget(ctx, businessId, 2),
});
