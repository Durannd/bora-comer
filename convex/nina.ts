// Nina · Estúdio: transforma tendência ou insight em roteiro de Reel usando SÓ a mídia real do dono.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { action, internalAction } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { geminiJson, hasGemini } from "./lib/gemini";
import { bestSlot } from "./lib/schedule";
import { cut, stringList } from "./lib/text";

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
};

const schema = {
  type: "OBJECT",
  required: ["title", "format", "hook", "takes", "caption", "hashtags", "ctaChannel", "ctaText", "audioKind", "audioName", "rationale"],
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
  },
};

function fallbackScript(brief: string, media: Doc<"media">[]): Script {
  const picks = media.slice(0, 4);
  return {
    title: cut(brief, 70),
    format: picks.some((m) => m.kind === "video") ? "reel" : picks.length > 1 ? "carrossel" : "foto",
    hook: "Olha o que sai da nossa chapa 👀",
    takes: picks.map((m, i) => ({
      media: i,
      start: m.scenes?.[0]?.start ?? 0,
      end: m.kind === "video" ? (m.scenes?.[0]?.end ?? 3) : 2.5,
      overlay: i === 0 ? "Olha isso" : i === picks.length - 1 ? "Peça pelo WhatsApp" : "",
    })),
    caption: `${brief}. Feito aqui, do jeito de sempre. Peça direto pelo WhatsApp e ganhe a batata 😉`,
    hashtags: ["#curitiba", "#hamburgueria", "#smashburger"],
    ctaChannel: "whatsapp",
    ctaText: "Peça pelo WhatsApp",
    audioKind: "original",
    audioName: "Som original da chapa",
    rationale: "Roteiro padrão (sem LLM).",
  };
}

export const generate = internalAction({
  args: { businessId: v.id("businesses"), trendId: v.optional(v.id("trends")), insightId: v.optional(v.id("insights")) },
  handler: async (ctx, { businessId, trendId, insightId }): Promise<Id<"posts">> => {
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "nina",
      task: "Roteirizando conteúdo com a mídia real do dono",
    });
    try {
      const { business, trends, insights, media, competitors }: BusinessContext = await ctx.runQuery(internal.businesses.context, {
        businessId,
      });
      const trend = trendId ? trends.find((t) => t._id === trendId) : undefined;
      const insight = insightId ? insights.find((i) => i._id === insightId) : undefined;
      const library = media
        .filter((m) => m.status === "pronto")
        .sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0))
        .slice(0, 24);
      if (!library.length) throw new Error("A biblioteca está vazia. Suba fotos e vídeos reais do restaurante no Estúdio.");
      const brief = trend
        ? `${trend.label} — ${trend.angle}`
        : insight
          ? `${insight.title} — ${insight.detail}`
          : "Post de destaque do prato mais elogiado";
      await ctx.runMutation(internal.runs.log, { runId, line: `Brief: ${cut(brief, 140)}` });
      await ctx.runMutation(internal.runs.log, { runId, line: `${library.length} mídias disponíveis` });

      let script: Script | undefined;
      if (hasGemini()) {
        try {
          script = await geminiJson<Script>({
            system: `Você é Nina, social media sênior do ${business.name} (${business.niche}, ${business.neighborhood}, ${business.city}). Público: ${business.audience}. Tom: ${business.tone}. Objetivo: ${business.goal}. CTAs disponíveis: ${JSON.stringify(business.ctas)}.
REGRAS ANTI-SLOP: monte o conteúdo SOMENTE com as mídias da biblioteca (referencie pelo índice "media"); nunca proponha imagem ou vídeo gerado por IA; NUNCA prometa desconto, cupom, brinde, frete grátis ou prazo que não esteja no objetivo/CTAs do negócio; nada de "link na bio" se o CTA for WhatsApp (use o número); nada de clichês ("venha conferir", "não perca"). O gancho precisa funcionar nos 3 primeiros segundos e conversar com o público local.
Reel: 3 a 6 takes usando pelo menos 3 mídias DIFERENTES quando a biblioteca tiver, total entre 7 e 20 segundos; o primeiro take é o mais impactante visualmente; para vídeos use start/end dentro das cenas com maior score; para fotos use start=0 e end entre 1.5 e 3. overlay: texto curto na tela (até 6 palavras, pode ser vazio). Carrossel: 3 a 6 fotos. caption: até 400 caracteres, com quebra de linha, termina com o CTA. hashtags: 3 a 6, locais e de nicho. CTA: priorize WhatsApp quando o objetivo for pedido direto; iFood se for conveniência; reserva/visita para salão. audioKind: "em_alta" só se a tendência for de áudio/meme; senão "original" (som da chapa/salão) ou "royalty_free"; audioName descreve o áudio. rationale: 1 frase ligando o post à tendência/insight e aos dados.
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
            schema,
            temperature: 0.6,
          });
        } catch (error) {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: `LLM indisponível (${(error as Error).message.slice(0, 120)}) — usando modo determinístico`,
          });
        }
      }
      if (!script) script = fallbackScript(brief, library);

      // Validação: só mídias reais da biblioteca, cortes dentro da duração.
      const takes = script.takes
        .filter((t) => library[t.media])
        .slice(0, 8)
        .map((t) => {
          const m = library[t.media];
          const start = m.kind === "video" ? Math.max(0, t.start) : 0;
          let end = m.kind === "video" ? Math.max(start + 0.8, t.end) : Math.min(4, Math.max(1.2, t.end - t.start || 2.5));
          if (m.kind === "video" && m.durationSec) end = Math.min(end, m.durationSec);
          return { mediaId: m._id, start, end, overlay: cut(t.overlay, 60) };
        });
      if (!takes.length) throw new Error("O roteiro não usou nenhuma mídia válida da biblioteca.");

      // Trava anti-promessa: oferta citada na legenda precisa existir no perfil do negócio.
      const offerWords = /(desconto|cupom|brinde|gr[aá]tis|frete gr|\d+\s?% ?off|promo[cç][aã]o)/i;
      const profileText = `${business.goal} ${JSON.stringify(business.ctas)}`;
      const offerMatch = script.caption.match(offerWords);
      const rationale =
        offerMatch && !offerWords.test(profileText)
          ? `⚠️ Revise: a legenda cita "${offerMatch[0]}", que não está no perfil do negócio. ${script.rationale}`
          : script.rationale;
      if (rationale !== script.rationale)
        await ctx.runMutation(internal.runs.log, { runId, line: `Trava: oferta "${offerMatch![0]}" sinalizada para revisão` });

      const now = Date.now();
      const postId = await ctx.runMutation(internal.posts.insert, {
        businessId,
        origin: trend ? "tendencia" : insight ? "insight" : "manual",
        trendId,
        insightId,
        title: cut(script.title, 90),
        format: script.format,
        hook: cut(script.hook, 140),
        takes,
        caption: cut(script.caption, 900),
        hashtags: stringList(script.hashtags, 6, 40).map((h) => (h.startsWith("#") ? h : `#${h}`)),
        cta: { channel: script.ctaChannel, text: cut(script.ctaText, 80) },
        audio: { kind: script.audioKind, name: cut(script.audioName, 100) },
        scheduledFor: bestSlot(now, trend?.deadline),
        deadline: trend?.deadline,
        rationale: cut(rationale, 400),
      });
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `Roteiro "${cut(script.title, 60)}" na fila de aprovação`,
      });
      return postId;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});

/** Botão "Criar post" na UI. */
export const createPost = action({
  args: { businessId: v.id("businesses"), trendId: v.optional(v.id("trends")), insightId: v.optional(v.id("insights")) },
  handler: async (ctx, args): Promise<Id<"posts">> => ctx.runAction(internal.nina.generate, args),
});
