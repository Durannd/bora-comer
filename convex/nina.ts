// Nina · Estúdio: transforma tendência ou insight em roteiro de Reel usando SÓ a mídia real do dono.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { dropUnproven, fixYears, safeHashtags, unprovenFacts } from "./lib/factGuard";
import { assuntosComProva, fichaTexto, OPINIAO, type Fato as FatoDaFicha } from "./lib/ficha";
import { conferirFatos } from "./lib/juizDeFatos";
import { textoDaFoto } from "./fatos";
import type { BusinessContext } from "./businesses";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { geminiJson, hasGemini } from "./lib/gemini";
import { isFoodNiche } from "./lib/niche";
import { clichesIn, dishesWithoutMedia, inventedPromises } from "./lib/guards";
import { buildRationale } from "./lib/postWarnings";
import { knowledgeBlock, liftLabel } from "./lib/learning";
import { summarizeLearnings } from "./lib/metricsSource";
import { OBJECTIVE_LABEL, planFormat, STRUCTURE, varyFormat, type FormatPlan } from "./lib/formatPlan";
import { goalFromText, playbookBlock, selectPrinciples, validPrincipleIds } from "./lib/playbook";
import { consumeBudget, libraryProblem, toUserError } from "./lib/protect";
import { usableMedia } from "./lib/gallery";
import { tenantAction, tenantQuery, visibleToViewer } from "./lib/tenancy";
import { libraryRows } from "./media";
import { bestSlot, nextWeekdayWindow, weekdayInText, weekdayLabel } from "./lib/schedule";
import { preferredHours, publishTextOf } from "./lib/instagram";
import { hasOwnHourData, slotLabel, suggestSlots } from "./lib/postingTimes";
import { fitsOpeningHours, openingHoursFromFacts } from "./lib/openingHours";
import { nextPacedTime, takenTimes } from "./lib/publishPace";
import { hasTheme, mentionsTheme, themeAskText, themeCore } from "./lib/theme";
import { combina, diaDaSemana, medirPost, proximoPasso } from "./lib/conteudo";
import { publicOffers } from "./lib/serviceRule";
import { noDashes } from "./lib/writingStyle";
import { ctaPhone, cut, cutWords, semAcentos, fixDanglingWhatsapp, scrubPlaceholderPhones, stringList, corta } from "./lib/text";
import { diaryContextBlock, soldOutLast, soldOutMentions, usesDiary } from "./lib/diary";
import { baseDoPost, blocoAvaliacoes } from "./lib/provaSocial";
import { capRatios, formatRatioText, pickFato, stripFactRefs, type Dossie, type Fato, type Formato, type Meta } from "./lib/dossie";
import { daysSinceUse, rankForRotation, withQueuedUse } from "./lib/rotation";
import { distinctVariant, enforceRotation, findRepeat, pickCandidates, recentTexts, recentUse, relatedFresh, rotationHints } from "./lib/mediaRotation";
import { postSourceValidator } from "./schema";
import type { DirecaoCriada } from "./direcao";
import { dossieFor, type DossieResult } from "./dossie";
import { PEDIDO_OF, recommendFormat } from "./lib/formatAdvice"; // S1
import { isExampleOrigin } from "./lib/copilot";
import type { Etapa } from "./lib/nurture";
import { contentKind, planCharacterScript, reelExtrasFor } from "./lib/reelCharacter";
import { isPoorPhoto, originForNina, photoChoiceNote, preferEnhanced } from "./lib/imageAi";
import { createAiImage } from "./imageAi";
import { estiloNoAssunto } from "./lib/direcao";
import { LOOKS, pickLook } from "./lib/looks";
import { applyCaptionRules, brandKitPrompt } from "./lib/brandKit";
import type { ReelExtras } from "./lib/render";
import { characterScriptValidator } from "./lib/reelValidators";
import {
  applyRewrite,
  blockReason,
  doubtNotes,
  guardProfileOf,
  itemDoubts,
  piecesWith,
  profileVersion,
  REWRITE_SCHEMA,
  REWRITE_SYSTEM,
  rewritePrompt,
  mergeFindings,
  offersPromptBlock,
  strictFindings,
  strictFindingsIn,
  stripBlocked,
  finalStrip,
  textKey,
  type GuardProfile,
  type Piece,
  type PromiseFinding,
} from "./lib/promiseGuard";
import { checkPromises } from "./posts";
import { unknownItemsWarning } from "./lib/menuGuard";
import { slotDayText, weekdayMismatch, weekdayWarning } from "./lib/weekdayText";

type Script = {
  title: string;
  format: "reel" | "carrossel" | "foto";
  hook: string;
  takes: Array<{ media: number; start: number; end: number; overlay: string }>;
  caption: string;
  /** A legenda chega frase a frase, cada uma com o fato em que se apoia ("convite" se não afirma nada). */
  legenda?: Array<{ texto?: string; base?: string }>;
  /** Assuntos do post; a hashtag quem monta é o código. */
  hashtags: string[];
  /** Palavras do gancho ou dos textos de tela que merecem cor na arte. */
  destaques?: string[];
  ctaChannel: string;
  ctaText: string;
  audioKind: "em_alta" | "original" | "royalty_free";
  audioName: string;
  rationale: string;
  principios?: string[];
  /** Índice do fato do dossiê que motivou formato/ângulo (a Nina não escreve número livre). */
  dadoIndice?: number;
  metaAfetada?: string;
  /** Pedido com tema (L01): a biblioteca tem mídia (ou item do cardápio) que sirva ao assunto? */
  temaAtendido?: boolean;
};

const METAS: Meta[] = ["alcance", "engajamento", "seguidores", "cliques_whatsapp", "visibilidade_ia", "reputacao", "frequencia"];
const ETAPA_FONTE: Record<Etapa, Fato["fonte"]> = {
  descoberta: "tendencias",
  educacao: "vera",
  prova_social: "avaliacoes",
  oferta: "links",
};
const ETAPA_BRIEF: Record<Etapa, string> = {
  descoberta: "Série da semana · para gente nova: conteúdo para chegar em quem ainda não segue (tendência ou bastidor real)",
  educacao: "Série da semana · explicar: explique o que faz o produto ser diferente (preparo, ingrediente, como pedir)",
  prova_social: "Série da semana · o que os clientes dizem: mostre o que os clientes elogiam nas avaliações reais (sem inventar depoimento)",
  oferta: "Série da semana · chamada para pedir: chamado direto para pedir pelo WhatsApp, com o carro-chefe da casa como motivo",
};

const schema = {
  type: "OBJECT",
  required: [
    "title",
    "format",
    "hook",
    "takes",
    "legenda",
    "hashtags",
    "ctaChannel",
    "ctaText",
    "audioKind",
    "audioName",
    "rationale",
    "principios",
    "dadoIndice",
    "metaAfetada",
  ],
  properties: {
    title: { type: "STRING" },
    format: { type: "STRING", enum: ["reel", "carrossel", "foto"] },
    hook: { type: "STRING" },
    takes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["media", "start", "end", "base", "overlay"],
        properties: { media: { type: "INTEGER" }, start: { type: "NUMBER" }, end: { type: "NUMBER" }, base: { type: "STRING" }, overlay: { type: "STRING" } },
      },
    },
    legenda: {
      type: "ARRAY",
      items: { type: "OBJECT", required: ["base", "texto"], properties: { base: { type: "STRING" }, texto: { type: "STRING" } } },
    },
    hashtags: { type: "ARRAY", items: { type: "STRING" } },
    destaques: { type: "ARRAY", items: { type: "STRING" } },
    ctaChannel: { type: "STRING", enum: ["whatsapp", "ifood", "reserva", "visita"] },
    ctaText: { type: "STRING" },
    audioKind: { type: "STRING", enum: ["em_alta", "original", "royalty_free"] },
    audioName: { type: "STRING" },
    rationale: { type: "STRING" },
    principios: { type: "ARRAY", items: { type: "STRING" } },
    dadoIndice: { type: "INTEGER" },
    metaAfetada: { type: "STRING", enum: METAS },
  },
};

// O roteiro base aplica de fato estes princípios: um CTA só e, no Reel, gancho curto no 1º take e som original.
const FALLBACK_PRINCIPLES = { reel: ["gancho_1_5s", "asmr_som", "cta_unico"], outro: ["cta_unico"] };

const FORMAT_NAME: Record<Formato, string> = { reel: "Reel", carrossel: "carrossel", foto: "foto" };

export type FormatChooser = "dono" | "contra_ataque" | "vera" | "nutricao";
const CHOOSER_LABEL: Record<FormatChooser, string> = {
  dono: "Formato pedido por você",
  contra_ataque: "Formato escolhido pelo contra-ataque (o que funciona para o concorrente)",
  vera: "Formato escolhido pela Vera (conteúdo-resposta)",
  nutricao: "Formato escolhido pela série de nutrição",
};

/**
 * Formato final: pedido explícito (contra-ataque, copiloto) > o que mais rende NESTA página (dossiê, 1,5x+)
 * > plano do funil. Sempre dentro do que a biblioteca permite (Reel 3+ mídias, carrossel 2+).
 */
export function applyFormatChoice(
  plan: FormatPlan,
  forced: Formato | undefined,
  best: NonNullable<Dossie["instagram"]>["melhorFormato"] | undefined,
  mediaCount: number,
  /** Quem escolheu o formato (L25): o dono, ou o fluxo que pediu o post (contra-ataque, Vera, série). */
  chooser: FormatChooser = "dono",
): FormatPlan {
  const fits = (f: Formato) => (f === "reel" ? mediaCount >= 3 : f === "carrossel" ? mediaCount >= 2 : mediaCount >= 1);
  // O motivo do funil ("Objetivo: vender hoje → carrossel: …") contradiz o formato pedido: não vai junto.
  if (forced && forced !== plan.format && fits(forced))
    return {
      ...plan,
      format: forced,
      structure: STRUCTURE[forced],
      reason: `${CHOOSER_LABEL[chooser]}: ${FORMAT_NAME[forced]} (para ${OBJECTIVE_LABEL[plan.objective]}, o plano sugeria ${FORMAT_NAME[plan.format]}).`,
    };
  if (!forced && best && best.ratio >= 1.5 && best.format !== plan.format && fits(best.format))
    return {
      ...plan,
      format: best.format,
      structure: STRUCTURE[best.format],
      trialReel: best.format === "reel" && plan.trialReel,
      reason: `Dado da sua página: ${FORMAT_NAME[best.format]} tem ${formatRatioText(best.ratio)} o ${best.metric} de ${FORMAT_NAME[best.vs]}, então vai ${FORMAT_NAME[best.format]}.`,
    };
  return plan;
}

/**
 * F5: título ou gancho quase iguais aos de um post recente → a Nina reescreve uma vez (só os repetidos);
 * se ainda repetir (ou sem IA), variação determinística com o texto da 1ª cena, o assunto ou o dia.
 */
async function avoidRepeatedTexts(
  script: { title: string; hook: string },
  previous: { titles: string[]; hooks: string[] },
  opts: { extras: string[]; log: (line: string) => Promise<unknown> },
): Promise<void> {
  const titleRep = findRepeat(script.title, previous.titles);
  const hookRep = findRepeat(script.hook, previous.hooks);
  if (!titleRep && !hookRep) return;
  if (hasGemini()) {
    try {
      const out = await geminiJson<{ title?: string; hook?: string }>({
        system:
          "Você reescreve o título e o gancho de um post de Instagram que ficaram iguais aos de posts anteriores do mesmo perfil. Mantenha o assunto, o tom e o tamanho; mude a ideia da frase (não basta trocar uma palavra ou a pontuação). Sem travessão. Não invente oferta, preço, desconto ou prazo.",
        parts: [
          {
            text: JSON.stringify({
              titulo: script.title,
              gancho: script.hook,
              reescrever: [titleRep ? "titulo" : "", hookRep ? "gancho" : ""].filter(Boolean),
              titulosJaUsados: previous.titles,
              ganchosJaUsados: previous.hooks,
            }),
          },
        ],
        schema: { type: "OBJECT", properties: { title: { type: "STRING" }, hook: { type: "STRING" } }, required: ["title", "hook"] },
        temperature: 0.9,
        retries: 1,
      });
      if (titleRep && out.title?.trim()) script.title = cut(noDashes(out.title), 90);
      if (hookRep && out.hook?.trim()) script.hook = cut(noDashes(out.hook), 140);
    } catch {
      // segue para a variação determinística
    }
  }
  const title = distinctVariant(script.title, previous.titles, opts.extras, 90);
  const hook = distinctVariant(script.hook, previous.hooks, opts.extras, 140);
  const fixed = title !== script.title || hook !== script.hook;
  script.title = noDashes(title);
  script.hook = noDashes(hook);
  await opts.log(
    `Repetição: ${[titleRep ? `título parecido com "${cut(titleRep, 50)}"` : "", hookRep ? `gancho parecido com "${cut(hookRep, 50)}"` : ""].filter(Boolean).join(" e ")}; ${fixed ? "variei" : "reescrevi"}`,
  );
}

/** Roteiro base quando a IA está indisponível: neutro, sem nenhuma promessa comercial. */
function fallbackTitle(brief: string): string {
  const t = brief
    .split("—")[0]
    .replace(/\s\((?:formato pedido|objetivo|usar as|com gente)[\s\S]*$/, "")
    .trim();
  return t || brief.trim();
}

function fallbackScript(brief: string, media: Doc<"media">[], business: Doc<"businesses">, plan: FormatPlan): Script {
  const picks = media.slice(0, plan.format === "foto" ? 1 : plan.format === "reel" ? 6 : 5);
  const city = business.city.split(",")[0].toLowerCase().replace(/\s+/g, "");
  const niche = business.niche.split(" ")[0].toLowerCase();
  const format = plan.format;
  const food = isFoodNiche(business.niche);
  return {
    // QA-A: as notas do pedido (copilot.briefWithExtras) não entram no título ("smash (formato pedido: reel)").
    title: cut(fallbackTitle(brief), 70),
    format,
    hook: cut(picks[0]?.dishes?.[0] ?? business.name, 60),
    takes: picks.map((m, i) => ({
      media: i,
      start: m.scenes?.[0]?.start ?? 0,
      end: m.kind === "video" ? (m.scenes?.[0]?.end ?? 3) : 2.5,
      overlay: "",
    })),
    caption: `Estamos aqui no ${business.neighborhood}.\n\n${food ? "Peça" : "Chama"} pelo WhatsApp${ctaPhone(business.ctas.whatsapp) ? `: ${ctaPhone(business.ctas.whatsapp)}` : " do perfil"}`,
    hashtags: [`#${city}`, `#${niche}`, `#${business.neighborhood.toLowerCase().replace(/\s+/g, "")}`],
    ctaChannel: business.ctas.whatsapp ? "whatsapp" : business.ctas.ifood ? "ifood" : "visita",
    // M5: "Peça" só para comida (a legenda logo acima já tinha esse gate).
    ctaText: business.ctas.whatsapp ? (food ? "Peça pelo WhatsApp" : "Chama no WhatsApp") : "Vem pra cá",
    audioKind: "original",
    audioName: "Som original do ambiente",
    rationale: "⚠️ Post simples: não consegui caprichar no texto agora. Revise antes de aprovar.",
    principios: format === "reel" ? FALLBACK_PRINCIPLES.reel : FALLBACK_PRINCIPLES.outro,
  };
}

export const avaliacoesPorId = internalQuery({
  args: { businessId: v.id("businesses"), ids: v.array(v.id("signals")) },
  handler: async (ctx, { businessId, ids }) => {
    const rows = await Promise.all(ids.slice(0, 3).map((id) => ctx.db.get(id)));
    return rows.filter((r): r is Doc<"signals"> => r !== null && r.businessId === businessId && !r.competitorId);
  },
});

export const generate = internalAction({
  args: {
    businessId: v.id("businesses"),
    trendId: v.optional(v.id("trends")),
    insightId: v.optional(v.id("insights")),
    // Assunto pedido pelo dono no copiloto ("noite de tecnologia no salão"): vira o brief do roteiro.
    brief: v.optional(v.string()),
    // Quem pediu (copiloto, botão "Criar post", ciclo): define o diário de hoje que entra no roteiro.
    userId: v.optional(v.id("users")),
    // Pedido dirigido (contra-ataque, conteúdo-resposta da Vera, série de nutrição, copiloto):
    format: v.optional(v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto"))),
    mediaIds: v.optional(v.array(v.id("media"))),
    /** Avaliações que o dono viu no cartão: o post é sobre elas. */
    avaliacaoIds: v.optional(v.array(v.id("signals"))),
    objetivo: v.optional(v.string()),
    source: v.optional(postSourceValidator),
    // F13: o dono pediu o personagem do Estúdio (renderizado pela plataforma, nunca vem de foto): Reel
    // obrigatório e o roteiro dele entra mesmo onde a Nina o deixaria de fora. `characterId`: o citado.
    withCharacter: v.optional(v.boolean()),
    characterId: v.optional(v.id("characters")),
    /** Rotina automática: sem a IA, falha (e tenta depois) em vez de gravar o roteiro base. */
    needsAi: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    { needsAi, businessId, trendId, insightId, brief: request, userId, format: askedFormat, mediaIds, avaliacaoIds, objetivo, source, withCharacter, characterId },
  ): Promise<Id<"posts">> => {
    const format = withCharacter ? "reel" : askedFormat;
    // Biblioteca vazia: avisa antes de abrir uma execução (o escritório não mostra a Nina "falhando").
    const problem = libraryProblem(await ctx.runQuery(internal.nina.libraryCounts, { businessId, userId }));
    if (problem) throw new ConvexError(problem);
    const { semVaga, semReel, semPersonagem } = await ctx.runQuery(internal.acesso.paraCriar, { businessId, reel: format === "reel" });
    if (semVaga) throw new ConvexError(semVaga);
    if (withCharacter && semPersonagem) throw new ConvexError(semPersonagem);
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "nina",
      task: "Escrevendo um post com as suas fotos e vídeos",
    });
    try {
      const { business, trends, insights, competitors, knowledge, posts }: BusinessContext = await ctx.runQuery(
        internal.businesses.context,
        {
          businessId,
        },
      );
      const recent: Doc<"posts">[] = await ctx.runQuery(internal.reports.recentPosts, { businessId });
      // F13: nome do negócio e dos personagens não são assunto ("Reel com o personagem 4 apresentando o Bora Comer").
      const characterNames = semPersonagem ? [] : (await ctx.runQuery(internal.characters.namesFor, { businessId })).map((c) => c.name);
      const notTheme = [business.name, ...characterNames];
      // F5: horário ocupado = agendados, publicados e os sugeridos na fila (dos últimos 40, não só 8).
      const occupied = takenTimes(posts, "", { queue: true });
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
      // Rodízio: score = qualidade − uso/recência (foto que já cansou desce); depois o que acabou hoje vai pro fim.
      const now = Date.now();
      // Posts ainda na fila contam no rodízio (sem isso, 5 gerações seguidas repetiam a mesma foto).
      // I2: a versão melhorada por IA entra no lugar da original; arte de fundo só escolhida a dedo.
      const ready = withQueuedUse(
        preferEnhanced(media.filter(usableMedia), mediaIds ?? []),
        recent,
      );
      // Mídias escolhidas a dedo (copiloto/botão): só as que esta biblioteca já permite (nunca id cru de outro negócio).
      const chosen = mediaIds?.length ? ready.filter((m) => mediaIds.includes(m._id)) : [];
      // F5: rodízio de verdade. Uso recente (últimos 10 posts / 7 dias, inclusive os na fila) por foto ORIGINAL
      // (a versão melhorada é a mesma foto); mídia de 2+ posts recentes sai das candidatas, menos as do tema
      // pedido (o assunto manda) e os vídeos (o trecho varia). A capa é conferida depois do roteiro.
      const rootById = new Map<string, string>(
        media.map((m) => [m._id, m.derivation === "melhorada_ia" && m.sourceMediaId ? m.sourceMediaId : m._id]),
      );
      const rootOf = (id: string) => rootById.get(id) ?? id;
      const use = recentUse(posts, now, rootOf);
      const themeHint = request?.trim() ? themeCore(corta(request.replace(/\s+/g, " ").trim(), 200)) : undefined;
      const themeReal = Boolean(themeHint) && hasTheme(themeHint!, notTheme);
      const isTheme = (m: Doc<"media">) => themeReal && mentionsTheme(mediaText(m), themeHint!, notTheme);
      const library = (
        chosen.length ? chosen : soldOutLast(pickCandidates(rankForRotation(ready, now), use, now, { isTheme, rootOf }), acabou, mediaText)
      ).slice(0, 24);
      const previous = recentTexts(posts);
      if (!library.length) throw new ConvexError(libraryProblem({ total: media.length, ready: 0 })!);
      // Dossiê: o que cada agente mediu, em fatos citáveis (a Nina escolhe formato/ângulo citando um deles).
      const dossie: DossieResult = await ctx.runQuery(internal.dossie.get, { businessId });
      const rival = source?.kind === "contra_ataque" ? dossie.concorrentes.find((c) => c.id === source.competitorId) : undefined;
      const highlight = diary.tags.disponivel[0];
      const asked = request?.replace(/\s+/g, " ").trim().slice(0, 200) || undefined;
      // O que o resultado de cada post da página pede para este. Só escolhe o assunto quando ninguém escolheu.
      const analise = dossie.instagram?.analise;
      const passo = analise
        ? proximoPasso({
            analise,
            recentes: posts
              .filter((p) => p.status !== "rejeitado")
              .map((p) => ({ texto: `${p.title} ${p.hook} ${p.caption}`, gancho: p.hook, format: p.format })),
            livre: !source && !trendId && !insightId && !chosen.length && !avaliacaoIds?.length && !themeReal && (Boolean(asked) || !highlight),
            serve: (assunto) => !soldOutMentions(assunto, acabou).length && library.some((m) => mentionsTheme(mediaText(m), assunto)),
          })
        : undefined;
      const sugerido = passo?.assunto;
      if (sugerido) {
        const mostra = (m: Doc<"media">) => Number(mentionsTheme(mediaText(m), sugerido.nome));
        library.sort((a, b) => mostra(b) - mostra(a));
      }
      const directed = rival
        ? `Contra-ataque a ${rival.name}: eles se destacam com ${rival.formatos[0] ?? rival.forcas[0] ?? "conteúdo frequente"}${rival.pontoFraco ? `; ponto fraco deles: ${rival.pontoFraco}` : ""}. Mostre o que ${business.name} faz melhor, sem citar o concorrente pelo nome`
        : source?.kind === "vera"
          ? `Conteúdo-resposta (FAQ): responda com clareza "${cut(source.question, 160)}" (${isFoodNiche(business.niche) ? "prato, bairro e como pedir" : "produto ou serviço, bairro e como falar com você"}), para a casa virar a resposta`
          : source?.kind === "nutricao"
            ? ETAPA_BRIEF[source.etapa]
            : undefined;
      const brief = directed
        ? `${directed}${asked ? ` (pedido do dono: ${asked})` : ""}`
        : trend
          ? `${trend.label}: ${trend.angle}${asked ? ` (pedido do dono: ${asked})` : ""}`
          : insight
            ? `${insight.title}: ${insight.detail}${asked ? ` (pedido do dono: ${asked})` : ""}`
              : sugerido
              ? `${sugerido.nome[0].toUpperCase()}${sugerido.nome.slice(1)}${asked ? ` (pedido do dono: ${asked})` : ""}`
            : asked
              ? asked
              : highlight
                ? `Destaque do dia: ${highlight} (o dono anotou no diário que tem hoje)`
                : `Post de destaque do ${isFoodNiche(business.niche) ? "prato" : "produto ou serviço"} que aparece nas mídias`;
      // F2a (L01): o tema pedido manda. Sem mídia nem item do cardápio que sirva, a Nina pergunta em vez de
      // trocar o assunto em silêncio ("pão de queijo" virava "Terça do Smash").
      const avaliacoes: Doc<"signals">[] = avaliacaoIds?.length ? await ctx.runQuery(internal.nina.avaliacoesPorId, { businessId, ids: avaliacaoIds }) : [];
      const themeAsked = asked && !avaliacoes.length && hasTheme(asked, notTheme) && !directed && !trend && !insight && !chosen.length ? themeCore(asked) : undefined;
      const preferFonte: Fato["fonte"] | undefined = rival
        ? "concorrentes"
        : source?.kind === "vera"
          ? "vera"
          : source?.kind === "nutricao"
            ? ETAPA_FONTE[source.etapa]
            : trend
              ? "tendencias"
              : insight || avaliacoes.length
                ? "avaliacoes"
                : undefined;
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
              ? "Brief: pedido de quem conversou com o Assistente"
              : `Brief: ${cut(brief, 140)}`,
      });
      const used = library.filter((m) => (m.usageCount ?? 0) > 0).length;
      await ctx.runMutation(internal.runs.log, {
        runId,
        line: `${library.length} mídias disponíveis${chosen.length ? " (escolhidas)" : used ? ` · ${used} já usadas descem no rodízio` : ""}`,
      });
      if (dossie.fatos.length)
        await ctx.runMutation(internal.runs.log, { runId, line: `Dossiê: ${dossie.fatos.length} fatos (${cut(dossie.fatos[0].texto, 100)})` });
      if (sugerido) await ctx.runMutation(internal.runs.log, { runId, line: `Assunto escolhido pelos números da página: ${cut(sugerido.dado, 140)}` });

      // Analytics real do Instagram (quando houver): os horários que mais engajaram no perfil têm prioridade.
      const social = await ctx.runQuery(internal.instagram.latestInternal, { businessId });
      // Sem volume próprio suficiente, vale a tabela de horários do nicho (convex/lib/postingTimes).
      const horaBoa = analise?.achados.find((a) => a.dimensao === "periodo")?.hora;
      const ownHours = horaBoa === undefined ? preferredHours(social?.byHour) : [horaBoa];
      // F2a (L03): horário de funcionamento (Fatos da casa); nenhuma sugestão com a casa fechada.
      const hours = openingHoursFromFacts(knowledge.filter((k) => k.kind === "fato").map((k) => k.text));
      const ownData = horaBoa !== undefined || hasOwnHourData(ownHours, social?.mediaAnalyzed);
      const slotNow = Date.now();
      // O dia que rende mais, se for logo, com a casa aberta e ainda sem post (senão tudo sairia no mesmo dia).
      const diaQueRende = analise?.achados.find((a) => a.dimensao === "dia");
      const janela = diaQueRende ? nextWeekdayWindow(slotNow, diaDaSemana(diaQueRende.valor)) : null;
      const diaBom =
        janela &&
        janela.start > slotNow &&
        janela.end - slotNow < 72 * 3600000 &&
        !occupied.some((o) => o >= janela.start && o <= janela.end) &&
        fitsOpeningHours(janela.start + (horaBoa ?? 18) * 3600000, hours)
          ? janela
          : null;
      // QA N-10: o dono pediu "pra sexta"? O post sai na sexta (o horário bom dentro do dia).
      const askedDay = trend ? null : weekdayInText(asked ?? "");
      const dayWin = askedDay !== null ? nextWeekdayWindow(slotNow, askedDay) : trend ? null : diaBom;
      const fromTime = dayWin && dayWin.start - 3600000 > slotNow ? dayWin.start - 3600000 : slotNow;
      const until = trend?.deadline ?? dayWin?.end;
      const nicheSlot = ownData
        ? undefined
        : suggestSlots(business.niche, fromTime, { count: 1, occupied, minGapMs: 20 * 3600000, deadline: until, horizonDays: 13, hours })[0];
      const rawSlot = nicheSlot?.at ?? bestSlot(fromTime, until, occupied, ownHours, isFoodNiche(business.niche), hours);
      // F5: nunca no mesmo horário de outro post e no máximo 3 por dia (o teto conta só o que já está marcado).
      const slot = nextPacedTime(rawSlot, occupied, {
        committed: takenTimes(posts, "").concat(posts.filter((p) => p.status === "agendado").map((p) => p.scheduledFor)),
        isOpen: (t) => fitsOpeningHours(t, hours),
      });
      const slotReason = slot !== rawSlot ? "próximo horário livre, com 3 h entre os posts" : nicheSlot?.reason ?? (ownData ? "público mais ativo na sua página" : "prazo curto ou agenda cheia: primeiro horário livre");
      await ctx.runMutation(internal.runs.log, { runId, line: `Horário: ${slotLabel(slot, slotNow)}, ${slotReason}` });
      // Formato decidido ANTES da IA (funil por objetivo + mix da semana + o que a biblioteca permite).
      const weekAgo = Date.now() - 7 * 86400000;
      const funnel = planFormat({
        origin: trend ? "tendencia" : insight ? "insight" : highlight && !asked ? "diario" : "manual",
        insightKind: insight?.kind,
        businessGoal: goalFromText(business.goal),
        followers: social?.followers || undefined,
        media: library.map((m) => ({ kind: m.kind === "video" ? "video" : "image", own: Boolean(m.storageId) && !m.publicPath })),
        weekFormats: recent.filter((p) => p.createdAt >= weekAgo && p.status !== "rejeitado").map((p) => p.format),
      });
      const chooser: FormatChooser =
        source?.kind === "contra_ataque" ? "contra_ataque" : source?.kind === "vera" ? "vera" : source?.kind === "nutricao" ? "nutricao" : "dono";
      const escolhido = applyFormatChoice(funnel, format, passo?.repetirFormato === false ? undefined : dossie.instagram?.melhorFormato, library.length, chooser);
      const livre = !format && analise ? varyFormat(escolhido, passo?.formatoCansado, analise.formatos, library.length) : escolhido;
      // Os vídeos do mês acabaram e ninguém pediu um: o post sai em carrossel ou foto.
      const plan = semReel && livre.format === "reel" ? applyFormatChoice(funnel, library.length > 1 ? "carrossel" : "foto", undefined, library.length, chooser) : livre;
      await ctx.runMutation(internal.runs.log, { runId, line: `Formato: ${plan.reason}` });
      if (withCharacter && plan.format !== "reel")
        await ctx.runMutation(internal.runs.log, { runId, line: "Personagem pedido, mas o Reel precisa de 3 mídias na biblioteca: este post sai sem ele" });
      // Playbook: só os princípios que casam com o formato escolhido, o objetivo e a origem do post.
      const temAvaliacao = avaliacoes.length > 0 || dossie.benchmarks.nota !== null;
      const playbook = selectPrinciples({
        format: plan.format,
        niche: business.niche,
        goal: goalFromText(business.goal, insight?.kind),
        trendKind: trend?.kind,
        insightKind: insight?.kind,
        semAvaliacao: !temAvaliacao,
        max: 5,
      });
      await ctx.runMutation(internal.runs.log, { runId, line: `Playbook: ${playbook.map((p) => p.nome).join(", ")}` });
      const gaps = insights.filter((i) => i.kind === "gap" || i.kind === "ameaca").map((i) => i.title);
      // O que o dono contou na conversa e como ele reage aos posts (vazio na demo).
      const learned: string = await ctx.runQuery(internal.brandTalk.forPost, { businessId });
      // A ficha: tudo que este post pode afirmar, numerado. O dossiê e o playbook só ajudam a decidir.
      const daCasa: FatoDaFicha[] = await ctx.runQuery(internal.fatos.daCasa, { businessId });
      const extras = [
        asked ? { texto: `Assunto pedido: ${asked}${!temAvaliacao && OPINIAO.test(asked) ? " (não há avaliação na ficha: fale só do produto ou serviço, sem dizer o que os clientes acham)" : ""}`, fonte: "pedido" as const } : null,
        ...diary.tags.disponivel.map((d) => ({ texto: `Tem hoje: ${d}`, fonte: "dono" as const })),
        ...avaliacoes.map((a) => ({ texto: `Avaliação de ${a.rating} de 5: "${corta(a.text, 240)}"`, fonte: "cliente" as const })),
        dossie.benchmarks.nota !== null ? { texto: `Nota média nas avaliações: ${String(dossie.benchmarks.nota).replace(".", ",")} de 5`, fonte: "cliente" as const } : null,
      ].filter((x) => x !== null);
      const ficha: FatoDaFicha[] = [...daCasa, ...extras.map((f, i) => ({ ...f, id: `F${daCasa.length + i + 1}` }))];
      let script: Script | undefined;
      const food = isFoodNiche(business.niche);
      if (hasGemini()) {
        try {
          const gerar = () => geminiJson<Script>({
            system: `Você é Nina, social media sênior do ${business.name} (${business.niche}, ${business.neighborhood}, ${business.city}). Público: ${business.audience}. Tom: ${business.tone}. Objetivo: ${business.goal}.${objetivo ? ` Objetivo DESTE post: ${cut(objetivo, 300)}.` : ""} CTAs disponíveis: ${JSON.stringify(business.ctas)}.
${brandKitPrompt(business.brandKit) ? `${brandKitPrompt(business.brandKit)}\nA legenda segue a voz e as regras da identidade (as regras de Faça valem mais que o formato padrão: se uma pede como a legenda termina, ela termina exatamente assim, depois do CTA); nos takes, prefira as mídias que combinam com o estilo de foto da casa.\n` : ""}${learned}REGRAS ANTI-SLOP: monte o conteúdo SOMENTE com as mídias da biblioteca (referencie pelo índice "media"); nunca proponha imagem ou vídeo gerado por IA; NUNCA prometa desconto, cupom, brinde, "ganhe", frete grátis, "sem taxa"/"sem comissão" ou prazo que não esteja nas OFERTAS VIGENTES abaixo; nada de "link na bio" se o CTA for WhatsApp (use o número); nada de clichês ("venha conferir", "não perca"). O gancho precisa funcionar nos 3 primeiros segundos e conversar com o público local. Mídia com "problemas" técnicos (borrada, escura, baixa_resolucao, torta, estourada) só entra se for a única que mostra o assunto; havendo outra boa do mesmo assunto, use a boa. Mídia com "origem" de arte de fundo nunca é prova do produto.
${withCharacter ? `PERSONAGEM DA MARCA: o dono pediu o personagem do Estúdio neste Reel. Ele é desenhado e animado pela plataforma por cima do vídeo (abre e chama para a ação); NUNCA procure foto dele na biblioteca, não descreva o personagem nas cenas e o tema não depende dele. Monte as cenas com as mídias reais da casa.${themeAsked ? "" : " Sem assunto específico: escolha o melhor ângulo pelo dossiê e pela biblioteca."}
` : ""}${themeAsked ? `TEMA PEDIDO PELO DONO (manda): "${cut(themeAsked, 120)}". Dia, horário ou ocasião ("pra sexta à noite") dizem quando postar, não são o assunto. Título, gancho e legenda são sobre esse assunto, com essas palavras; NUNCA troque por outro prato, produto ou oferta. temaAtendido: true se alguma mídia da biblioteca (descrição, tags ou itens) ou item do cardápio serve a esse assunto; false se não há nada que mostre isso (o sistema pergunta ao dono se ele quer mandar uma foto ou trocar de tema).
` : ""}${avaliacoes.length ? blocoAvaliacoes(avaliacoes) : ""}FORMATO OBRIGATÓRIO: ${plan.format} (objetivo: ${plan.objective}). ${plan.structure}
Takes: use mídias DIFERENTES; o primeiro é o mais impactante visualmente; para vídeos use start/end dentro das cenas com maior score; para fotos use start=0 e end entre 2 e 3.5. overlay: texto curto na tela (até 6 palavras, pode ser vazio). legenda: de 2 a 5 itens, até 400 caracteres no total; cada item é um parágrafo curto e o último é o CTA. hashtags: de 2 a 4 assuntos do post, em palavras simples que já aparecem no texto ou na FICHA (ex.: "pizza de calabresa"), sem #, sem ano e sem elogio; o sistema monta as hashtags e põe o lugar. destaques: até 4 trechos de 1 a 3 palavras, copiados do gancho ou dos overlays, que merecem outra cor na arte (preço, número, produto). CTA: priorize WhatsApp quando o objetivo for pedido direto${food ? "; iFood se for conveniência; reserva/visita para salão" : "; visita (ou reserva/agendamento) para ir até a loja"}. audioKind: "em_alta" só se a tendência for de áudio/meme; senão "original" (${food ? "som da chapa/salão" : "som real da loja ou do trabalho"}) ou "royalty_free"; audioName descreve o áudio. rationale: 1 frase ligando o post à tendência/insight, aos dados e ao princípio principal. principios: ids do PLAYBOOK que o roteiro realmente aplica (1 a 4).
dadoIndice: o número [n] do FATO do dossiê que mais justifica o formato e o ângulo (ex.: "carrossel tem 2x o alcance de Reel na sua página", "a IA não cita seu delivery"); o rationale precisa citar esse fato com as palavras dele e dizer por que o post ataca esse gap; metaAfetada: a meta que o post quer mexer. Sem fatos, dadoIndice = -1.
RODÍZIO (o público já viu as mesmas fotos demais): prefira as mídias com "usadaNosUltimosPosts" 0 e "usos" baixo que servem ao brief; mídia com "capaRecente" NUNCA é o 1º take; vídeo com "trechosJaUsados" usa outro trecho (outra cena). A mídia do assunto pedido pode voltar, mas com outra cena ou outra foto do mesmo assunto. Não repita a mesma mídia em dois takes.
${previous.titles.length ? `NÃO REPITA TÍTULO NEM GANCHO: estes já saíram ou estão na fila; o título e o gancho deste post precisam ser diferentes deles (nem a mesma frase com outra pontuação, nem trocando uma palavra):\nTítulos: ${previous.titles.map((t) => `"${cut(t, 80)}"`).join("; ")}\nGanchos: ${previous.hooks.map((t) => `"${cut(t, 90)}"`).join("; ")}` : ""}
${offersPromptBlock(guardProfileOf(business, knowledge))}
SÓ PARA DECIDIR, NUNCA PARA ESCREVER: o dossiê, as referências e o playbook abaixo ajudam a escolher formato e ângulo. Nada deles pode aparecer no título, no gancho, na tela, na legenda ou no CTA.
DOSSIÊ DO NEGÓCIO (dados reais de Instagram, IA, concorrentes, avaliações, tendências e cliques):
${dossie.texto || "sem dados ainda"}
${passo?.notas.length ? `O QUE OS NÚMEROS DESTA PÁGINA PEDEM NESTE POST (o pedido do dono e a FICHA mandam se disserem outra coisa):\n${passo.notas.map((n) => `- ${n}`).join("\n")}\n` : ""}O post vai ao ar ${slotDayText(slot)}. Não use "sextou"/"fim de semana" se não for o dia certo, e não cite outro dia da semana como se fosse hoje ("Domingou", "Sábado pede…"): se o post sair em outro dia, o texto fica errado. NÃO prometa nada que hoje é reclamação dos clientes (pontos fracos atuais: ${gaps.join("; ") || "nenhum"}); ex.: se entrega é problema, não fale em rapidez. O texto na tela de cada take precisa corresponder ao que aparece naquela mídia (use descrição/tags/itens; ${food ? "não chame churrasqueira de chapa nem costela de smash" : "não chame um produto ou serviço pelo nome de outro"}). Regionalismo no máximo uma vez por legenda.
A FICHA DE FATOS, no fim do pedido, é a ÚNICA fonte do que o post pode afirmar.
SÓ O QUE APARECE (QA-T5): prato, ingrediente ou detalhe do cardápio/base de conhecimento (tipo de pão, molho, acompanhamento) só entra no gancho, na legenda ou no texto da tela se a descrição, as tags ou os itens de alguma mídia USADA nos takes mostrarem aquilo; o que o dono escreveu no brief${learned ? " ou contou da marca" : ""} pode ser citado. Nada de "pão brioche da casa" se nenhuma foto do post mostra o pão.
${(() => {
  // Real e simulado nunca se misturam; conclusão do histórico simulado vai rotulada.
  const { items: ls, itemsSource } = summarizeLearnings(
    posts
      .filter((p) => p.metrics && (business.isDemo || p.metrics.source === "instagram"))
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
    // Post nosso já publicado de verdade no Instagram: o histórico simulado da demo não entra mais.
    { accountReal: posts.some((p) => !!p.igBasic || p.metrics?.source === "instagram") },
  );
  // Com o resultado post a post no dossiê, a média por formato daqui só repetiria (ou contradiria) aquela conta.
  return ls.length && !(analise?.basta && itemsSource === "instagram")
    ? `${itemsSource === "simulado" ? "TENDÊNCIAS DO HISTÓRICO SIMULADO DA DEMO (não são dados reais; use só como palpite e nunca cite os números)" : "O QUE JÁ FUNCIONOU NESTE PERFIL (dados reais do Instagram; use para decidir formato, áudio, gancho e horário)"}:\n${ls.map((l) => `- ${l.text} (${liftLabel(l.lift)})`).join("\n")}\n`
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
                        : rival
                          ? { tipo: "contra-ataque", forcasDeles: rival.forcas, formatosDeles: rival.formatos, pontoFracoDeles: rival.pontoFraco }
                          : source
                            ? { tipo: source.kind }
                            : { tipo: "manual" },
                  biblioteca: library.map((m, i) => ({
                    media: i,
                    tipo: m.kind,
                    descricao: m.description,
                    tags: m.tags,
                    pratos: m.dishes,
                    qualidade: m.quality,
                    ...(m.qualityIssues?.length ? { problemas: m.qualityIssues } : {}),
                    ...(originForNina(m) ? { origem: originForNina(m) } : {}),
                    ...(m.rosto ? { gente: true } : {}),
                    usos: m.usageCount ?? 0,
                    usadaHaDias: daysSinceUse(m, now),
                    ...rotationHints(m, use, rootOf),
                    cenas: m.scenes,
                  })),
                }),
              },
              // Por último, perto de onde a IA começa a escrever.
              {
                text: `FICHA DE FATOS (a ÚNICA fonte do que o post pode afirmar sobre a casa, o produto, o atendimento e os clientes):
${fichaTexto(ficha)}
Cada mídia da biblioteca também é um fato, com id M mais o número dela (M0, M1…), mas só prova o que se vê: nunca material, qualidade, frescor, modo de fazer ou opinião. Em "base" (de cada texto de tela e de cada item da legenda), escreva ANTES do texto o id do fato em que ele se apoia, ou "convite" quando o texto só convida, pergunta ou cria clima. Sem fato, não afirme: escreva um convite. COMO PRENDER SEM INVENTAR: fale da cena que a foto mostra, do momento em que a pessoa vai usar ou comer, do dia do post, ou faça uma pergunta que ela responde na cabeça. Não escreva "Temos X" nem repita a mesma frase em dois lugares do post. Título, gancho e CTA seguem a mesma regra. Adjetivo de qualidade (fresquinho, caprichado, exclusivo, impecável, prático, renovado) também é afirmação: só entra se estiver na ficha. Texto simples e verdadeiro vale mais que texto chamativo: cada frase é conferida e a que não tiver prova é cortada. Pouca informação na ficha pede post curto, não post inventado.`,
              },
            ],
            schema: {
              ...schema,
              required: themeAsked ? [...schema.required, "temaAtendido"] : schema.required,
              properties: {
                ...schema.properties,
                format: { type: "STRING", enum: [plan.format] },
                ...(themeAsked ? { temaAtendido: { type: "BOOLEAN" } } : {}),
              },
            },
            temperature: 0.6,
          });
          script = await gerar();
          // De vez em quando o modelo escreve sem nenhum acento; sai feio e não dá para consertar palavra a palavra.
          if (semAcentos(`${script.hook} ${script.caption ?? ""} ${(script.legenda ?? []).map((l) => l.texto).join(" ")}`)) script = await gerar();
        } catch (error) {
          if (needsAi) throw error;
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: "A IA não respondeu agora; segui com o modo básico (sem IA)",
          });
        }
      }
      // A legenda chega em frases com a base declarada; base que não existe nem entra na conferência.
      const semRotulo = (t: string) => t.replace(/^\s*\[?(?:convite|[FM]\d{1,2})\]?\s*[:.]\s*/i, "");
      if (script) {
        script.title = semRotulo(script.title);
        script.hook = semRotulo(script.hook);
        for (const t of script.takes) t.overlay = semRotulo(t.overlay ?? "");
      }
      if (script?.legenda) {
        const ids = new Set([...ficha.map((f) => f.id), ...library.map((_, i) => `M${i}`), "convite"]);
        const base = (b?: string) => (b ?? "").replace(/[[\]\s]/g, "").split(/[,;]/)[0];
        const itens = script.legenda.filter((l) => l.texto?.trim());
        const validos = itens.filter((l) => ids.has(base(l.base)));
        script.caption = (validos.length ? validos : itens).map((l) => semRotulo(l.texto!).trim()).join("\n\n");
      }
      if (script && themeAsked) {
        const said = `${script.title} ${script.hook} ${script.caption} ${(script.takes ?? []).map((t) => t.overlay).join(" ")}`;
        // QA-S S-12: "smash duplo pra sexta a noite": o dia é quando postar, não o assunto; se há mídia do
        // assunto na biblioteca, o "não atendi" do modelo não vale.
        const hasMedia = library.some((m) => mentionsTheme(mediaText(m), themeAsked, notTheme));
        if ((script.temaAtendido === false && !hasMedia) || !mentionsTheme(said, themeAsked, notTheme)) {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: script.temaAtendido === false ? "Tema pedido sem mídia na biblioteca: pergunto ao dono" : `Roteiro fugiu do tema ("${cut(script.title, 60)}"): pergunto ao dono`,
          });
          throw new ConvexError(themeAskText(themeAsked, business.niche));
        }
      }
      if (!script && needsAi) throw new ConvexError("Não consegui montar o post agora. Tente de novo em instantes.");
      if (!script) script = fallbackScript(brief, library, business, plan);
      script.format = plan.format;
      // O dado que motivou: sempre um fato do dossiê (índice validado), nunca número livre do modelo.
      // Fato sobre um assunto, dia ou jeito que este post não tem não serve de motivo.
      const capa = library[script.takes[0]?.media];
      const assuntosDaPagina = dossie.fatos.flatMap((f) => (f.sobre?.dimensao === "assunto" ? [f.sobre.valor] : []));
      const deste = medirPost(
        { id: "", at: slot, format: script.format, reacoes: 0, legenda: script.caption, gancho: script.hook, titulo: script.title, ...(capa?.rosto === undefined ? {} : { gente: capa.rosto !== null }) },
        [...assuntosDaPagina, ...(sugerido ? [sugerido.nome] : [])],
      );
      const fato: Fato | null =
        sugerido && combina({ dimensao: "assunto", valor: sugerido.nome }, deste)
          ? { texto: sugerido.dado, meta: "engajamento", fonte: "instagram" }
          : pickFato(dossie, script.dadoIndice, preferFonte, deste);
      const metaAfetada = METAS.includes(script.metaAfetada as Meta) ? script.metaAfetada! : (fato?.meta ?? "engajamento");
      // O índice do fato é interno: "O dado [5] mostra que…" e "[0, 1]" não vão para o dono.
      const porque = capRatios(stripFactRefs(script.rationale, dossie.fatos));
      script.rationale = porque;
      if (avaliacoes.length) script.rationale = `${baseDoPost(avaliacoes, 48)}. ${porque}`;
      // O dado vem na frente (depois só dos prefixos de aviso/diário): o corte de 400 caracteres come o fim, não ele.
      if (!avaliacoes.length && fato && !porque.toLowerCase().includes(corta(fato.texto, 24).toLowerCase()))
        script.rationale = porque.startsWith("⚠️") ? `${porque} Dado: ${fato.texto}.` : `Dado: ${fato.texto}. ${porque}`;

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
          return { mediaId: m._id, start: safeStart, end, overlay: cut(noDashes(t.overlay), 60) };
        });
      if (!takes.length) throw new ConvexError("Não achei foto ou vídeo que sirva para este post. Tente de novo ou mande uma foto.");
      // F5: trava da capa (nunca a mesma 1ª cena de um post próximo) e trecho novo de vídeo já usado.
      // Mídia escolhida a dedo pelo dono fica como ele pediu.
      if (!chosen.length) {
        const inTakes = new Set(takes.map((t) => rootOf(t.mediaId)));
        const free = library.filter((m) => !inTakes.has(rootOf(m._id)) && !use.covers.has(rootOf(m._id)));
        const fresh = themeAsked
          ? free.find((m) => mentionsTheme(mediaText(m), themeAsked, notTheme))
          : relatedFresh(
              free,
              takes.flatMap((t) => library.filter((m) => m._id === t.mediaId).map(mediaText)),
              mediaText,
            );
        const rotated = enforceRotation(takes, use, (id) => library.find((m) => m._id === id), { rootOf, fresh });
        takes.splice(0, takes.length, ...rotated.takes.slice(0, 8));
        const why = {
          ok: "",
          reordenada: "a capa tinha aparecido em post recente; outra cena do roteiro abre o post",
          capa_nova: "a capa tinha aparecido em post recente; entrou uma mídia nova na abertura",
          trecho_novo: "a capa é a única mídia do assunto; usei outro trecho do vídeo",
          mantida: "a capa é a única mídia do assunto pedido; mantive",
        }[rotated.fix];
        if (why) await ctx.runMutation(internal.runs.log, { runId, line: `Rodízio: ${why}` });
      }

      // Trava anti-promessa: oferta/prazo citado na legenda precisa existir no perfil do negócio.
      const profileText = `${business.goal} ${JSON.stringify(business.ctas)} ${publicOffers(knowledge)
        .map((k) => k.text)
        .join(" ")}`;
      // QA-F1: a MESMA trava da publicação (regra → cadastro/canal → juiz), sobre o texto como vai ser gravado.
      // Promessa inventada: a Nina reescreve a frase (uma tentativa) antes de pôr na fila — o dono não recebe
      // um post que vai ser bloqueado. O veredito fica no cache e a publicação reaproveita.
      // M4: texto que vai a público sem travessão (legenda, gancho, título, chamada).
      script.title = noDashes(script.title);
      script.ctaText = noDashes(script.ctaText);
      // T8: número de exemplo trocado não deixa a chamada sem verbo ("📲 no nosso WhatsApp do perfil").
      script.caption = fixDanglingWhatsapp(scrubPlaceholderPhones(cut(noDashes(script.caption), 900)), script.ctaText, business.ctas.whatsapp);
      // S-26: regra de legenda da Identidade da Casa ("terminar com Bora?") garantida mesmo se a IA esquecer.
      script.caption = applyCaptionRules(script.caption, business.brandKit);
      script.hook = cut(noDashes(script.hook), 140);
      // F5: título e gancho nunca iguais aos dos últimos posts (antes do trava de promessa, que confere o novo).
      await avoidRepeatedTexts(script, previous, {
        extras: [
          takes.map((t) => t.overlay).find((o) => o.trim()) ?? "",
          ...(library.find((m) => m._id === takes[0]?.mediaId)?.dishes ?? []),
          `edição de ${weekdayLabel(slot)}`,
        ],
        log: (line) => ctx.runMutation(internal.runs.log, { runId, line }),
      });
      const dadosDaCasa = [business.name, business.niche, business.goal, ...business.menuHighlights, ...knowledge.map((k) => k.text), asked ?? "", ...takes.flatMap((t) => library.filter((m) => m._id === t.mediaId).map(mediaText))];
      // Ano vencido ("Natal 2025" em dezembro de 2026) sai do texto antes de qualquer outra conferência.
      const semAno = (t: string) => fixYears(t, slot, dadosDaCasa.join("\n"));
      script.title = semAno(script.title);
      script.hook = semAno(script.hook);
      script.caption = semAno(script.caption);
      script.ctaText = semAno(script.ctaText);
      for (const t of takes) t.overlay = semAno(t.overlay);
      // Conferência pela ficha: só valem os fatos da casa e as fotos que ficaram no post.
      const provas: FatoDaFicha[] = [
        ...ficha,
        ...takes.flatMap((t) => {
          const i = library.findIndex((m) => m._id === t.mediaId);
          return i < 0 ? [] : [{ id: `M${i}`, texto: textoDaFoto(library[i]), fonte: "foto" as const }];
        }),
      ];
      const aprovadas = new Set<string>();
      const nomeDoAssunto = takes.flatMap((t) => library.find((m) => m._id === t.mediaId)?.dishes ?? [])[0] ?? business.menuHighlights[0] ?? business.name;
      const conferir = async (reescrever: boolean) => {
        const saida = await conferirFatos([{ id: "titulo", text: script.title }, ...piecesOfDraft(script.caption, script.hook, takes), { id: "cta", text: script.ctaText }], provas, { postAt: slot, aprovadas, reescrever });
        if (!saida.corrigidas.length) return false;
        const de = (id: string) => saida.pecas.find((p) => p.id === id)?.text.trim() ?? "";
        takes.forEach((t, i) => (t.overlay = cut(de(`corte${i}`), 60)));
        script.ctaText = cut(de("cta"), 80) || (script.ctaChannel === "whatsapp" ? "Chama no WhatsApp" : script.ctaChannel === "ifood" ? "Peça no iFood" : "Vem pra cá");
        script.hook = cut(de("gancho"), 140) || takes.map((t) => t.overlay).find((o) => o.trim()) || nomeDoAssunto;
        script.title = cut(de("titulo"), 90) || nomeDoAssunto;
        script.caption = cut(de("legenda"), 900) || `${nomeDoAssunto}.`;
        // O corte pode levar a chamada junto: a legenda sempre termina dizendo como falar com a casa.
        if (!/whats|ifood|chama|pe[çc]a|agend|reserv|encomend|vem\b|venha|passa/i.test(script.caption.split("\n").at(-1) ?? "")) script.caption += `\n\n${script.ctaText}`;
        await ctx.runMutation(internal.runs.log, { runId, line: `Ficha: ${saida.porIa ? "corrigi" : "cortei"} o que não tinha prova (${cut(saida.corrigidas.join("; "), 200)})` });
        return true;
      };
      await conferir(true);
      const hashtags = safeHashtags(
        assuntosComProva(stringList(script.hashtags, 6, 40), [script.title, script.hook, script.caption], provas).map((a) => a.toLowerCase()),
        { at: slot, city: business.city, neighborhood: business.neighborhood, niche: business.niche, known: dadosDaCasa },
      );
      const guardProfile = guardProfileOf(business, knowledge);
      const gated = () => publishTextOf({ caption: script.caption, hook: script.hook, hashtags, takes });
      // F2a (L04): além da trava da publicação, a régua estrita da tela (só as ofertas cadastradas; o objetivo
      // "sem comissão" não libera "sem taxa"), sobre o texto que o card mostra (legenda, gancho e CTA).
      const shown = () => [
        ...piecesOfDraft(script.caption, script.hook, takes),
        { id: "cta", text: script.ctaText },
      ];
      const applyShown = (pieces: Piece[]) => {
        applyDraftPieces(pieces, script, takes);
        script.ctaText = cut(pieces.find((p) => p.id === "cta")?.text ?? script.ctaText, 80);
      };
      let check = await checkPromises(ctx, businessId, gated(), guardProfile);
      let pending = mergeFindings(check.blocked, strictFindingsIn(shown(), guardProfile));
      if (pending.length) {
        const before = [...new Set(pending.map((f) => f.label))];
        const originals = shown();
        applyShown(await rewritePieces(shown(), pending, guardProfile));
        // T8 (L04): a 1ª reescrita ainda deixou promessa na régua da tela? Mais uma, mais rígida (palavras
        // proibidas nomeadas). O que sobrar sai no corte determinístico, com substituto seguro por peça:
        // o post nunca é gravado com o aviso que a própria Nina provocou.
        const left = strictFindingsIn(shown(), guardProfile);
        if (left.length) applyShown(await rewritePieces(shown(), left, guardProfile, true));
        // Substituto do gancho: o 1º texto de corte ou o tema, se estiverem limpos; senão o do roteiro base.
        const clean = (t: string) => Boolean(t.trim()) && !strictFindings(t, guardProfile).length;
        const hookAlt = [takes.map((t) => t.overlay).find((o) => o.trim()) ?? "", fallbackTitle(brief)].find(clean) ?? nomeDoAssunto;
        applyShown(
          finalStrip(
            shown(),
            guardProfile,
            {
              gancho: hookAlt,
              legenda: business.neighborhood.trim() ? `Estamos aqui no ${business.neighborhood}.` : `${nomeDoAssunto}.`,
              cta: script.ctaChannel === "whatsapp" ? "Chama no WhatsApp" : script.ctaChannel === "ifood" ? "Peça no iFood" : "Vem pra cá",
            },
            originals,
          ),
        );
        check = await checkPromises(ctx, businessId, gated(), guardProfile);
        pending = mergeFindings(check.blocked, strictFindingsIn(shown(), guardProfile));
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: `Trava: reescrevi a frase com ${before.join(", ")}${pending.length ? " (ainda precisa de revisão)" : ""}`,
        });
      }
      // Material, nota ou elogio de cliente que não está em nenhum dado do negócio sai do texto.
      const facts = {
        texts: [
          ...takes.flatMap((t) => library.filter((m) => m._id === t.mediaId).map(mediaText)),
          business.name,
          business.niche,
          ...business.menuHighlights,
          ...(business.profilePending?.menu ?? []),
          ...(business.profilePending?.differentials ?? []),
          ...knowledge.map((k) => k.text),
          learned,
          asked ?? "",
        ],
        hasReviews: avaliacoes.length > 0 || dossie.benchmarks.nota !== null,
        nota: dossie.benchmarks.nota,
      };
      const tirarSemProva = async () => {
        const invented = [...new Set([...shown().map((p) => p.text), script.title].flatMap((t) => unprovenFacts(t, facts)))];
        if (invented.length) {
          for (const t of takes) t.overlay = dropUnproven(t.overlay, facts);
          script.hook = dropUnproven(script.hook, facts) || takes.map((t) => t.overlay).find((o) => o.trim()) || nomeDoAssunto;
          script.caption = dropUnproven(script.caption, facts) || `${nomeDoAssunto}.\n\n${script.ctaText}`;
          script.title = unprovenFacts(script.title, facts).length ? script.hook : script.title;
          await ctx.runMutation(internal.runs.log, { runId, line: `Trava: tirei o que não tem prova (${invented.join(", ")})` });
          check = await checkPromises(ctx, businessId, gated(), guardProfile);
        }
      };
      await tirarSemProva();
      // QA2 P-02/P-07: item fora do cardápio ("Burger de Angus") e dia da semana trocado ("Domingou" numa
      // segunda): uma reescrita; o que sobrar vai para o "Revise".
      const takeMedia = takes.map((t) => library.find((m) => m._id === t.mediaId));
      const itemCatalog = [...takeMedia.flatMap((m) => [...(m?.dishes ?? []), m?.description ?? ""]), asked ?? ""];
      const contentIssues = () => {
        const text = shown().map((p) => p.text).join("\n");
        const day = weekdayMismatch(text, slot);
        return {
          items: itemDoubts(text, guardProfile, itemCatalog),
          day,
          dayFindings: day
            ? shown().flatMap((p) => p.text.split(/(?<=[.!?…])\s+|\n+/).filter((x) => weekdayMismatch(x, slot)))
                .map((sentence): PromiseFinding => ({ label: weekdayWarning(day), sentence, hard: false, verdict: "duvidosa", why: "", source: "regra" }))
            : [],
        };
      };
      const issues = contentIssues();
      if (issues.items.length || issues.dayFindings.length) {
        applyShown(await rewritePieces(shown(), [...issues.items, ...issues.dayFindings], guardProfile));
        // A reescrita não pode trazer promessa de volta.
        if (strictFindingsIn(shown(), guardProfile).length) applyShown(finalStrip(shown(), guardProfile));
        check = await checkPromises(ctx, businessId, gated(), guardProfile);
        // Nem afirmação sem prova.
        await tirarSemProva();
      }
      // As reescritas acima mexeram no texto: só as frases novas são conferidas, e agora é corte.
      if (await conferir(false)) check = await checkPromises(ctx, businessId, gated(), guardProfile);
      const after = contentIssues();
      const unknownItems = [...new Set(after.items.map((f) => f.label.replace(/^item fora do cardápio \((.*)\)$/, "$1")))];
      if (issues.items.length || issues.dayFindings.length)
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: `Trava: reescrevi ${[issues.items.length ? "item fora do cardápio" : "", issues.dayFindings.length ? "dia da semana" : ""].filter(Boolean).join(" e ")}${unknownItems.length || after.day ? " (ainda precisa de revisão)" : ""}`,
        });
      const promises = [...new Set(pending.map((f) => f.label))];
      // Item fora do cardápio já vai no aviso próprio (com o catálogo das fotos), não no "confira".
      const doubts = doubtNotes(check.doubts.filter((d) => !d.label.startsWith("item fora do cardápio")));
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
        unknownItemsWarning(unknownItems),
        after.day ? weekdayWarning(after.day) : "",
        doubts.length ? `confira ${doubts.join("; ")}` : "",
        missingDishes.length ? `fala de ${missingDishes.join(", ")}, mas nenhuma imagem usada mostra isso` : "",
        cliches.length ? `usa clichê (${cliches.join(", ")})` : "",
      ].filter(Boolean);
      const usedDiary = diary.count > 0 && (brief.startsWith("Destaque do dia") || usesDiary(fullText, diary.tags));
      const base = usedDiary ? `📓 Baseado no diário de hoje. ${script.rationale}` : script.rationale;
      const built = buildRationale(warnings, base);
      // QA-C2 (A1/G1): foto fraca no post → a Nina ajusta luz e cor AGORA (nos pixels, sem IA, sem custo) e só
      // depois escreve no "por quê" o que aconteceu de fato. Não deu: o "por quê" ensina a melhorar na mão.
      const originals = takes.map((t) => library.find((m) => m._id === t.mediaId));
      const poor = originals.findIndex((m) => m !== undefined && isPoorPhoto(m));
      let fixed = false;
      if (poor >= 0) {
        try {
          const out = await createAiImage(ctx, { businessId, userId: diary.guestUserId ?? userId ?? null, mode: "melhorar", mediaId: takes[poor].mediaId });
          takes[poor] = { ...takes[poor], mediaId: out.mediaId };
          fixed = true;
        } catch (error) {
          console.warn("nina.ajusteFoto", (error as Error).message);
          await ctx.runMutation(internal.runs.log, { runId, line: `Foto: não consegui ajustar a luz da cena ${poor + 1}; avisei no porquê` });
        }
      }
      const photo = photoChoiceNote(originals, fixed);
      const rationale = photo.note ? `${cutWords(noDashes(built), 398 - photo.note.length)} ${photo.note}` : built;
      if (warnings.length)
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: privateRun ? `Trava: ${warnings.length} ajuste(s) no texto` : `Trava: ${warnings.join("; ")}`,
        });

      // E2: estilo visual pelo objetivo, nicho e conteúdo (oferta → comanda, bastidor → colagem…), com o motivo.
      const lookPick = pickLook({
        objective: plan.objective,
        kind: contentKind({
          trend: Boolean(trend),
          sourceKind: source?.kind,
          etapa: source?.kind === "nutricao" ? source.etapa : undefined,
          text: `${brief} ${script.hook} ${takes.map((t) => t.overlay).join(" ")}`,
          mediaText: usedMedia.map(mediaText).join(" "),
        }),
        etapa: source?.kind === "nutricao" ? source.etapa : undefined,
        niche: business.niche,
        format: script.format,
        text: `${script.hook} ${takes.map((t) => t.overlay).join(" ")} ${script.ctaText}`,
        seed: `${script.title}:${slot}`,
      });
      // Carrossel e foto saem "Sob medida" (lib/arte): falta só a medida das fotos antigas, feita uma vez.
      const autoral = script.format !== "reel";
      const semMedida = takes.map((t) => library.find((m) => m._id === t.mediaId)).filter((m): m is Doc<"media"> => Boolean(m && m.kind === "image" && !m.foco));
      if (semMedida.length) await ctx.runAction(internal.media.medir, { mediaIds: semMedida.map((m) => m._id) });
      // QA2 P-08: as reescritas acima podem deixar a chamada sem verbo de novo.
      script.caption = fixDanglingWhatsapp(script.caption, script.ctaText, business.ctas.whatsapp);
      const postId = await ctx.runMutation(internal.posts.insert, {
        look: { ...(autoral ? { id: "autoral" as const, reason: "" } : lookPick), by: "nina", at: Date.now(), brand: corta(business.name, 60) },
        ...(autoral && Array.isArray(script.destaques) ? { destaques: script.destaques.filter((d) => typeof d === "string").slice(0, 6) } : {}),
        businessId,
        origin: trend ? "tendencia" : insight ? "insight" : "manual",
        trendId: trend?._id,
        insightId: insight?._id,
        title: cutWords(script.title, 90),
        format: script.format,
        hook: cutWords(script.hook, 140),
        takes,
        caption: script.caption,
        hashtags,
        cta: { channel: script.ctaChannel, text: cut(script.ctaText, 80) },
        audio: { kind: script.audioKind, name: cut(script.audioName, 100) },
        scheduledFor: slot,
        deadline: trend?.deadline,
        rationale: cutWords(noDashes(rationale), 400),
        principles: validPrincipleIds(script.principios, 4),
        formatPlan: { objective: plan.objective, reason: plan.reason, suggestions: plan.suggestions, trialReel: plan.trialReel },
        ...(diary.guestUserId ? { createdByUserId: diary.guestUserId } : {}),
      });
      if (usedDiary) await ctx.runMutation(internal.nina.markUsedDiary, { postId });
      await ctx.runMutation(internal.runs.log, { runId, line: autoral ? "Estilo: Sob medida" : `Estilo: ${LOOKS[lookPick.id].label}: ${cut(lookPick.reason, 120)}` });
      if (doubts.length) await ctx.runMutation(internal.posts.setPromiseReview, { postId, textKey: textKey(gated()), notes: doubts });
      await ctx.runMutation(internal.nina.annotate, {
        postId,
        rationaleData: { dado: cut(fato?.texto ?? "", 200), porque: cut(porque, 300), metaAfetada },
        ...(source ? { sourceRef: source } : {}),
      });
      if (script.format === "reel") {
        // Personagem da marca (quando houver): falas curtas por aparição + motivo. Nunca derruba o post.
        try {
          const characterScript = semPersonagem ? null : await planCharacterScript(ctx, {
            businessId,
            business,
            format: script.format,
            kind: contentKind({
              trend: Boolean(trend),
              sourceKind: source?.kind,
              etapa: source?.kind === "nutricao" ? source.etapa : undefined,
              text: `${brief} ${script.hook} ${takes.map((t) => t.overlay).join(" ")}`,
              mediaText: usedMedia.map(mediaText).join(" "),
            }),
            hook: script.hook,
            cta: { channel: script.ctaChannel, text: script.ctaText },
            overlays: takes.map((t) => t.overlay),
            takeSeconds: takes.map((t) => Math.max(0.8, t.end - t.start)),
            caption: script.caption,
            media: takes.map((t) => library.find((m) => m._id === t.mediaId)?.description ?? ""),
            rejected: (text) => inventedPromises(text, profileText).length > 0 || clichesIn(text).length > 0 || soldOutMentions(text, acabou).length > 0,
            useLlm: hasGemini(),
            ...(withCharacter ? { forced: true } : {}),
            ...(characterId ? { characterId } : {}),
          });
          if (characterScript) {
            await ctx.runMutation(internal.nina.setCharacterScript, { postId, characterScript });
            await ctx.runMutation(internal.runs.log, {
              runId,
              line: `Personagem: ${characterScript.lines.length ? `${characterScript.lines.length} fala(s)` : "fora deste post"}: ${cut(characterScript.reason, 120)}`,
            });
          }
        } catch (error) {
          await ctx.runMutation(internal.runs.log, { runId, line: `Personagem ficou de fora (${corta((error as Error).message, 100)})` });
        }
        // Direção de arte: antes da música, que casa a duração das cenas com a batida. Nunca derruba o post.
        try {
          const feita: DirecaoCriada | null = await ctx.runAction(internal.direcao.criar, { postId, ...(estiloNoAssunto(asked) ? { pedido: asked } : {}) });
          if (feita) await ctx.runMutation(internal.runs.log, { runId, line: `Direção de arte: ${cut(feita.motivo, 140)}` });
        } catch (error) {
          await ctx.runMutation(internal.runs.log, { runId, line: `Direção de arte: ficou o desenho simples (${corta((error as Error).message, 80)})` });
        }
        // Música do Instagram (Audio API): depois do personagem (a fala decide volume e cortes), fora do caminho
        // do roteiro. Sem o Instagram conectado, a action não faz nada e o Reel sai com o som original.
        await ctx.scheduler.runAfter(0, internal.music.pickForPost, { postId });
      }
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
    return { total: rows.length, ready: rows.filter(usableMedia).length };
  },
});

/** Botão "Criar post" na UI. */
export const createPost = tenantAction({
  perm: "conteudo_criar",
  // S1: formato escolhido no Estúdio (pedido manual): vai direto à Nina.
  args: {
    trendId: v.optional(v.id("trends")),
    insightId: v.optional(v.id("insights")),
    format: v.optional(v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto"))),
    // L07: "Sobre o quê?" do Novo post (opcional): vira o brief do roteiro, como o pedido pelo copiloto.
    brief: v.optional(v.string()),
  },
  handler: async (ctx, rawArgs): Promise<Id<"posts">> => {
    const brief = rawArgs.brief?.trim().slice(0, 200);
    const args = { ...rawArgs, brief: brief || undefined };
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

/**
 * S1: dica de formato no Estúdio (pedido manual à Nina). Mesma regra do copiloto (recommendFormat):
 * só há `alternativa` com dado numérico forte a favor de outro formato que a biblioteca permite.
 */
export const formatAdvice = tenantQuery({
  perm: "conteudo_criar",
  args: { format: v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto")) },
  handler: async (ctx, { businessId, format }) => {
    const ready = (await libraryRows(ctx, businessId, ctx.tenant.userId)).filter(usableMedia);
    const lib = { images: ready.filter((m) => m.kind !== "video").length, videos: ready.filter((m) => m.kind === "video").length };
    const competitors = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .take(50);
    const exemplos = new Set(competitors.filter((c) => isExampleOrigin(c.origin)).map((c) => c._id as string));
    const rec = recommendFormat(await dossieFor(ctx, businessId), { formato: PEDIDO_OF[format] }, lib, exemplos);
    return { recomendado: rec.recomendado, motivos: rec.motivos, alternativa: Boolean(rec.alternativaAoPedido) };
  },
});

/** Marca "baseado no diário de hoje" (campo `usedDiary` do post; o Estúdio mostra o selo). */
export const markUsedDiary = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    if (await ctx.db.get(postId)) await ctx.db.patch(postId, { usedDiary: true });
  },
});

/** Motivo estruturado + origem dirigida (posts.insert não conhece estes campos: grava logo depois). */
export const annotate = internalMutation({
  args: {
    postId: v.id("posts"),
    rationaleData: v.object({ dado: v.string(), porque: v.string(), metaAfetada: v.string() }),
    sourceRef: v.optional(postSourceValidator),
  },
  handler: async (ctx, { postId, rationaleData, sourceRef }) => {
    const post = await ctx.db.get(postId);
    if (!post) return;
    let ref = sourceRef;
    if (ref?.kind === "contra_ataque") {
      const c = await ctx.db.get(ref.competitorId);
      if (!c || c.businessId !== post.businessId) ref = undefined;
    }
    await ctx.db.patch(postId, { rationaleData, ...(ref ? { sourceRef: ref } : {}) });
  },
});

/** Extras do Reel para o preview/MP4 no navegador: marca, QR do CTA e personagem (falas com áudio em URL). */
export const reelExtras = tenantQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { businessId, postId }): Promise<ReelExtras> => {
    const post = await ctx.db.get(postId);
    if (!post || post.businessId !== businessId) return {};
    // Post de convidado na demo compartilhada: só quem criou vê o roteiro (mesma regra da lista de posts).
    if (!visibleToViewer(post.createdByUserId, ctx.tenant.userId)) return {};
    return reelExtrasFor(ctx, post);
  },
});

/** Roteiro do personagem no Reel (falas, áudio e motivo). Só antes de publicar. */
export const setCharacterScript = internalMutation({
  args: { postId: v.id("posts"), characterScript: characterScriptValidator },
  handler: async (ctx, { postId, characterScript }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status === "publicado" || post.status === "publicando") return;
    // O vídeo pronto tem a voz antiga dentro: sai com ela se não for refeito.
    const refazer = post.render.status === "pronto" && post.status !== "agendado";
    await ctx.db.patch(postId, { characterScript, ...(refazer ? { render: { status: "preview" as const } } : {}) });
  },
});

export const chargeBudget = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => consumeBudget(ctx, businessId, 2),
});

// ---------------------------------------------------------------------------------------------
// QA-F1 · Reescrita da promessa inventada (na geração e no botão "Pedir à Nina para reescrever").
// ---------------------------------------------------------------------------------------------

/** Uma tentativa: o Gemini reescreve só as peças com a frase bloqueada; sem modelo (ou resposta ruim), corta a frase. */
async function rewritePieces(pieces: Piece[], blocked: PromiseFinding[], profile: GuardProfile, retry = false): Promise<Piece[]> {
  const touched = piecesWith(pieces, blocked);
  if (!touched.length) return pieces;
  let fixed: Piece[] | null = null;
  if (hasGemini())
    try {
      fixed = applyRewrite(
        touched,
        await geminiJson<unknown>({
          system: REWRITE_SYSTEM,
          parts: [{ text: rewritePrompt(touched, blocked, profile, retry) }],
          schema: REWRITE_SCHEMA as unknown as Record<string, unknown>,
          temperature: 0.3,
          maxOutputTokens: 1500,
          timeoutMs: 30000,
          retries: 0,
        }),
      );
    } catch {
      fixed = null;
    }
  const out = new Map((fixed ?? stripBlocked(touched, blocked)).map((p) => [p.id, p.text]));
  return pieces.map((p) => ({ id: p.id, text: out.get(p.id) ?? p.text }));
}

type DraftTake = { overlay: string };
const layerText = (l: object): string | undefined => ("text" in l && typeof l.text === "string" ? l.text : undefined);
const piecesOfDraft = (caption: string, hook: string, takes: DraftTake[]): Piece[] => [
  { id: "legenda", text: caption },
  { id: "gancho", text: hook },
  ...takes.map((t, i) => ({ id: `corte${i}`, text: t.overlay })),
];
function applyDraftPieces(pieces: Piece[], script: { caption: string; hook: string }, takes: DraftTake[]): void {
  const get = (id: string) => pieces.find((p) => p.id === id)?.text;
  // T8 (L04): peça vazia NÃO volta ao original (o original é o que tinha a promessa); o substituto seguro
  // vem de finalStrip.
  script.caption = cut(get("legenda") ?? script.caption, 900);
  script.hook = cut(get("gancho") ?? script.hook, 140);
  takes.forEach((t, i) => {
    t.overlay = cut(get(`corte${i}`) ?? t.overlay, 60);
  });
}

/** Post já na fila: peças dos slides (quando houver) ou do gancho/cortes, como a publicação lê. */
function piecesOfPost(post: Doc<"posts">): Piece[] {
  const base: Piece[] = [{ id: "legenda", text: post.caption }];
  if (post.slides?.length)
    return [
      ...base,
      ...post.slides.flatMap((s, i) => s.layers.flatMap((l, j) => {
        const text = layerText(l);
        return text === undefined ? [] : [{ id: `slide${i}_${j}`, text }];
      })),
    ];
  return [...base, ...piecesOfDraft("", post.hook, post.takes).slice(1)];
}

export const applyRewriteToPost = internalMutation({
  args: {
    postId: v.id("posts"),
    pieces: v.array(v.object({ id: v.string(), text: v.string() })),
    stillBlocked: v.optional(
      v.object({ reason: v.string(), terms: v.array(v.object({ label: v.string(), sentence: v.string() })), textKey: v.string(), profileKey: v.string() }),
    ),
  },
  handler: async (ctx, { postId, pieces, stillBlocked }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status !== "aprovacao") return;
    const get = (id: string) => pieces.find((p) => p.id === id)?.text;
    const slides = post.slides?.map((s, i) => ({
      ...s,
      layers: s.layers.map((l, j) => (layerText(l) === undefined ? l : ({ ...l, text: get(`slide${i}_${j}`) || layerText(l) }) as typeof l)),
    }));
    await ctx.db.patch(postId, {
      title: cut(get("titulo") || post.title, 90),
      caption: cut(get("legenda") || post.caption, 2200),
      hook: cut(get("gancho") || post.hook, 140),
      takes: post.takes.map((t, i) => ({ ...t, overlay: cut(get(`corte${i}`) ?? t.overlay, 60) })),
      ...(slides ? { slides } : {}),
      // Imagens dos slides foram geradas com o texto antigo: precisam ser refeitas na aprovação.
      ...(slides && post.slideImages?.length ? { slideImages: undefined } : {}),
      // O vídeo pronto também tem o texto antigo na tela: volta a ser gerado antes de publicar.
      ...(post.format === "reel" && pieces.some((p) => p.id === "gancho" || p.id.startsWith("corte"))
        ? { render: { status: "preview" as const }, ...(post.characterScript ? { narrationStale: true } : {}) }
        : {}),
      publishBlock: stillBlocked ? { reason: stillBlocked.reason, at: Date.now(), kind: "promessa" as const, terms: stillBlocked.terms, textKey: stillBlocked.textKey, profileKey: stillBlocked.profileKey } : undefined,
    });
  },
});

/**
 * Botão "Pedir à Nina para reescrever": tira a promessa inventada do post bloqueado (uma tentativa),
 * confere de novo e manda a prévia nova só para quem pediu.
 */
export const rewriteBlocked = internalAction({
  args: {
    postId: v.id("posts"),
    notify: v.optional(
      v.object({
        userId: v.id("users"),
        provider: v.optional(v.union(v.literal("whatsapp"), v.literal("telegram"))),
        address: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { postId, notify }): Promise<void> => {
    const post = await ctx.runQuery(internal.posts.getInternal, { postId });
    if (!post || post.status !== "aprovacao") return;
    const { business, knowledge } = await ctx.runQuery(internal.posts.publishContext, { businessId: post.businessId });
    const profile = guardProfileOf(business, knowledge);
    const doc = post as unknown as Doc<"posts">;
    const before = await checkPromises(ctx, post.businessId, publishTextOf(doc), profile);
    const blocked: PromiseFinding[] = before.blocked.length
      ? before.blocked
      : (post.publishBlock?.terms ?? []).map((t) => ({ ...t, hard: true, verdict: "inventada" as const, why: "", source: "regra" as const }));
    const pieces = (await rewritePieces(piecesOfPost(doc), blocked, profile)).map((p) =>
      p.id === "legenda" ? { ...p, text: fixDanglingWhatsapp(p.text, post.cta.text, business.ctas.whatsapp) } : p,
    );
    const get = (id: string) => pieces.find((p) => p.id === id)?.text;
    const draft = {
      ...doc,
      caption: get("legenda") || doc.caption,
      hook: get("gancho") || doc.hook,
      takes: doc.takes.map((t, i) => ({ ...t, overlay: get(`corte${i}`) ?? t.overlay })),
      slides: doc.slides?.map((s, i) => ({
        ...s,
        layers: s.layers.map((l, j) => (layerText(l) === undefined ? l : ({ ...l, text: get(`slide${i}_${j}`) || layerText(l) }) as typeof l)),
      })),
    };
    const after = await checkPromises(ctx, post.businessId, publishTextOf(draft), profile);
    await ctx.runMutation(internal.nina.applyRewriteToPost, {
      postId,
      pieces,
      ...(after.blocked.length
        ? {
            stillBlocked: {
              reason: blockReason(after.blocked),
              terms: after.blocked.map((f) => ({ label: f.label, sentence: corta(f.sentence, 300) })),
              textKey: textKey(publishTextOf(draft)),
              profileKey: profileVersion(profile),
            },
          }
        : {}),
    });
    if (!after.blocked.length)
      await ctx.runMutation(internal.posts.setPromiseReview, { postId, textKey: textKey(publishTextOf(draft)), notes: doubtNotes(after.doubts) });
    if (!notify) return;
    const changed = pieces.filter((p, i) => p.text !== piecesOfPost(doc)[i]?.text).map((p) => p.text);
    const text = !business.isDemo
      ? after.blocked.length
        ? `Ainda sobrou ${after.blocked.map((f) => `“${f.label}”`).join(", ")} no texto. Me diga aqui como você quer que fique.`
        : "Tirei isso do texto. Olha como ficou."
      : after.blocked.length
      ? `✍️ Tentei reescrever *“${post.title}”*, mas ainda sobrou ${after.blocked.map((f) => `“${f.label}”`).join(", ")}. Edite em Posts ou cadastre a oferta.`
      : `✍️ A Nina reescreveu *“${post.title}”* sem a promessa${changed[0] ? `: “${cut(changed[0], 160)}”` : ""}. Veja a prévia e aprove de novo.`;
    if (notify.provider && notify.address) {
      // T9: reescrito: o aviso vai dentro da prévia nova (uma mensagem); sem prévia, sai sozinho.
      const res = after.blocked.length
        ? null
        : await ctx
            .runAction(internal.messaging.sendPostPreview, {
              businessId: post.businessId,
              userId: notify.userId,
              postId,
              provider: notify.provider,
              to: notify.address,
              lead: text,
            })
            .catch(() => null);
      if (!res?.leadSent) await ctx.runAction(internal.messaging.sendNotice, { provider: notify.provider, to: notify.address, text, businessId: post.businessId });
    } else await ctx.runMutation(internal.messaging.postNotice, { businessId: post.businessId, userId: notify.userId, text, channel: "web" });
  },
});
