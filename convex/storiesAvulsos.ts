// Story avulso: o dono pede ("posta um story da promoção de hoje"), o Ravi monta a arte, mostra quando sai e por quê, e
// só publica com o OK. Aqui ficam o pedido, a montagem e a decisão; a publicação é a de convex/stories, a mesma do
// story que acompanha um post. Conversa, Telegram e a tela Posts passam pelas mesmas funções.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { diaryFor } from "./diary";
import { textoDaFoto } from "./fatos";
import { corDoPost } from "./lib/arteDoPost";
import { brandKitPrompt, reelBrandOf } from "./lib/brandKit";
import { mergeTags, soldOutLast } from "./lib/diary";
import { focoDaDemo, sementeDe } from "./lib/direcao";
import type { Fato } from "./lib/ficha";
import { usableMedia } from "./lib/gallery";
import { geminiJson, hasGemini } from "./lib/gemini";
import { preferEnhanced } from "./lib/imageAi";
import { conferirFatos } from "./lib/juizDeFatos";
import { semStoryNoMes } from "./lib/limites";
import { pickCandidates, recentUse } from "./lib/mediaRotation";
import { TEXTO_OFENSIVO, textoOfensivo } from "./lib/ofensa";
import { can } from "./lib/permissions";
import { finalStrip, guardProfileOf, offersPromptBlock, strictFindingsIn, type GuardProfile } from "./lib/promiseGuard";
import { consumeBudget } from "./lib/protect";
import { rankForRotation, withQueuedUse } from "./lib/rotation";
import { formatWhenBr, MAX_AHEAD_MS, parseWhenPtBr } from "./lib/schedule";
import { comporStory, FOTO_ID, tamanhoDaImagem } from "./lib/storyArte";
import { decideStory, STORY_VIDEO_S, videoProblem } from "./lib/stories";
import {
  APOIO_MAX,
  faltaDizerPromocao,
  FRASE_MAX,
  limparTexto,
  okDoStory,
  PERGUNTA_PROMOCAO,
  PROMETE_O_QUE_NAO_TEM,
  devolveAcentos,
  soRepete,
  quandoDaPrevia,
  querVideo,
  STORIES_POR_DIA_DEMO,
  STORY_PALAVRA,
  TEXTO_SCHEMA,
  textoPedido,
  textoSystem,
  type RespostaTexto,
} from "./lib/storyPedido";
import { publicOffers } from "./lib/serviceRule";
import { wrapUntrusted } from "./lib/copilot";
import { docMutation, docQuery, guestOwnerOf, membershipOf, tenantMutation, tenantQuery, visibleToViewer, type Tenant } from "./lib/tenancy";
import { hasTheme, mentionsTheme, themeCore } from "./lib/theme";
import { stillValid } from "./lib/validity";
import { libraryRows, publicMediaUrl } from "./media";
import { checkPromises, needsHandoff, serverRenderConfigured } from "./posts";
import { arteDoPost, avisar, avulsoContext, prazoDoStory, renderArte, videoSeconds } from "./stories";

type Story = Doc<"stories">;
type Ctx = Pick<QueryCtx, "db">;
const MIN = 60000;
/** A montagem leva menos de dois minutos; passou disto, morreu no meio. */
const PRESO_MS = 8 * MIN;
const MAX_MUDANCAS = 20;
const MAX_MONTANDO = 3;
/** Custo no orçamento diário, igual ao de um rascunho de post. */
const CUSTO = 2;
/** Enquanto a montagem não dá um nome. */
const SEM_TITULO = "Seu story";

const ABERTOS: Story["etapa"][] = ["montando", "aprovacao", "aprovado"];

// ---------- pedido ----------

export type Pedido = {
  pedido: string;
  frase?: string;
  apoio?: string;
  semTexto?: boolean;
  mediaId?: Id<"media">;
  postId?: Id<"posts">;
  /** 0 = assim que aprovar. */
  quando?: number;
};
type Origem = { threadId?: Id<"chatThreads">; channel?: Story["channel"] };

/** Por que este pedido não dá para atender agora, em palavras de dono. null = pode montar. */
export async function problemaDoPedido(ctx: Ctx, tenant: Tenant, p: Pedido): Promise<string | null> {
  const { business, businessId, userId } = tenant;
  const semVaga = await semStoryNoMes(ctx, business, { criar: true });
  if (semVaga) return semVaga;
  if (p.postId) {
    const post = await ctx.db.get(p.postId);
    if (!post || post.businessId !== businessId || !visibleToViewer(post.createdByUserId, userId)) return "Não achei esse post.";
    if (post.status !== "publicado") return `O post “${post.title}” ainda não saiu. Depois que ele estiver no seu perfil, eu faço o story dele.`;
    const s = post.story?.status;
    if (s === "esperando" || s === "publicando") return `O story do post “${post.title}” já está marcado.`;
    if (s === "publicado" && Date.now() - (post.story?.publishedAt ?? 0) < 24 * 60 * MIN) return `O story do post “${post.title}” já está no ar.`;
    return null;
  }
  const midia = p.mediaId ? await problemaDaMidia(ctx, tenant, p.mediaId) : null;
  if (midia) return midia;
  if (!p.frase && !p.semTexto) {
    const knowledge = await ctx.db.query("knowledge").withIndex("by_business", (q) => q.eq("businessId", businessId)).take(200);
    if (faltaDizerPromocao(p.pedido, publicOffers(knowledge.filter((k) => stillValid(k.text))).map((k) => k.text))) return PERGUNTA_PROMOCAO;
  }
  return null;
}

async function problemaDaMidia(ctx: Ctx, tenant: Tenant, mediaId: Id<"media">): Promise<string | null> {
  const m = await ctx.db.get(mediaId);
  if (!m || m.businessId !== tenant.businessId || !visibleToViewer(m.uploaderUserId, tenant.userId)) return "Não achei essa foto na sua galeria.";
  return m.kind === "video" ? problemaDoVideo(m.durationSec) : null;
}

/** Vídeo vai inteiro ou não vai: nunca cortado sem o dono saber. */
function problemaDoVideo(segundos: number | undefined): string | null {
  const p = videoProblem(segundos);
  return p ? `${p.charAt(0).toUpperCase()}${p.slice(1)}. Eu não corto vídeo sozinho: mande um de ${STORY_VIDEO_S.min} a ${STORY_VIDEO_S.max} segundos, ou peça um Reel com ele, que aceita vídeo maior.` : null;
}

/** Cria o story e começa a montar. Quem chama já conferiu a capacidade `conteudo_criar`. */
export async function pedirStory(ctx: MutationCtx, tenant: Tenant, p: Pedido, origem: Origem = {}): Promise<Id<"stories">> {
  const problema = await problemaDoPedido(ctx, tenant, p);
  if (problema) throw new ConvexError(problema);
  if (!serverRenderConfigured()) throw new ConvexError("Não consigo montar a arte do story agora. Tente de novo mais tarde.");
  const { businessId, userId } = tenant;
  const abertos = await ctx.db.query("stories").withIndex("by_business", (q) => q.eq("businessId", businessId)).order("desc").take(30);
  if (abertos.filter((s) => s.etapa === "montando").length >= MAX_MONTANDO) throw new ConvexError("Já estou montando outros stories. Espere um minuto e peça de novo.");
  await consumeBudget(ctx, businessId, CUSTO);
  const frase = p.frase ? fraseDoDono(p.frase, FRASE_MAX) : undefined;
  const apoio = p.apoio ? fraseDoDono(p.apoio, APOIO_MAX) : undefined;
  const now = Date.now();
  const post = p.postId ? await ctx.db.get(p.postId) : null;
  const storyId = await ctx.db.insert("stories", {
    businessId,
    askedBy: userId,
    createdByUserId: guestOwnerOf(tenant),
    etapa: "montando",
    pedido: corta(p.pedido.replace(/\s+/g, " ").trim(), 400),
    titulo: post?.title ?? SEM_TITULO,
    ...(frase ? { frase, fraseDoDono: true } : {}),
    ...(apoio ? { apoio } : {}),
    ...(p.semTexto ? { semTexto: true } : {}),
    ...(p.mediaId ? { mediaId: p.mediaId, mediaEscolhida: true } : {}),
    ...(p.postId ? { postId: p.postId } : {}),
    ...(p.quando !== undefined ? { quando: p.quando } : {}),
    versao: 1,
    ...origem,
    createdAt: now,
    updatedAt: now,
  });
  await montarDepois(ctx, storyId, 1);
  return storyId;
}

async function montarDepois(ctx: MutationCtx, storyId: Id<"stories">, versao: number) {
  await ctx.scheduler.runAfter(0, internal.storiesAvulsos.montar, { storyId, versao });
  await ctx.scheduler.runAfter(PRESO_MS, internal.storiesAvulsos.falhou, { storyId, versao });
}

function fraseDoDono(texto: string, max: number): string {
  if (texto.trim().length > max) throw new ConvexError(`O texto ficou comprido para um story. Use até ${max} letras.`);
  const limpo = limparTexto(texto, max);
  if (!limpo) throw new ConvexError("Escreva o texto com palavras: emoji sozinho não aparece na arte.");
  return limpo;
}

// ---------- montagem ----------

type Contexto = {
  story: Story;
  business: Doc<"businesses">;
  profile: GuardProfile;
  recentes: Array<{ composicao?: string; frase?: string; mediaId?: Id<"media"> }>;
  post: Doc<"posts"> | null;
  coverUrl: string | null;
  posts: Doc<"posts">[];
  galeria: Doc<"media">[];
  /** O que o dono escreveu vale como oferta dele (nunca na demo, que qualquer visitante usa). */
  palavraVale: boolean;
  /** O que o dono disse hoje que acabou: a foto vai para o fim da fila. */
  acabou: string[];
};

export const contexto = internalQuery({
  args: { storyId: v.id("stories"), versao: v.number() },
  handler: async (ctx, { storyId, versao }): Promise<Contexto | null> => {
    const story = await ctx.db.get(storyId);
    if (!story || story.etapa !== "montando" || story.versao !== versao) return null;
    const business = await ctx.db.get(story.businessId);
    if (!business) return null;
    const businessId = business._id;
    const knowledge = await ctx.db.query("knowledge").withIndex("by_business", (q) => q.eq("businessId", businessId)).take(200);
    const ultimos = await ctx.db.query("stories").withIndex("by_business", (q) => q.eq("businessId", businessId)).order("desc").take(16);
    const posts = await ctx.db.query("posts").withIndex("by_business", (q) => q.eq("businessId", businessId)).order("desc").take(40);
    const post = story.postId ? await ctx.db.get(story.postId) : null;
    const membro = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", story.askedBy))
      .unique();
    return {
      story,
      business,
      profile: guardProfileOf(business, knowledge),
      recentes: ultimos
        .filter((s) => s._id !== storyId && s.etapa !== "cancelado" && s.createdAt > Date.now() - 14 * 86400000)
        .map((s) => ({ composicao: s.arte?.composicao, frase: s.frase, mediaId: s.mediaId })),
      post,
      coverUrl: post?.slideImages?.[0] ? await ctx.storage.getUrl(post.slideImages[0]) : null,
      posts,
      galeria: await libraryRows(ctx, businessId, story.createdByUserId ?? story.askedBy),
      acabou: mergeTags(await diaryFor(ctx, businessId, { userId: story.askedBy, role: membro?.role ?? null })).acabou,
      palavraVale: !business.isDemo && (membro?.role === "dono" || membro?.role === "equipe"),
    };
  },
});

export const enderecoDaMidia = internalQuery({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }): Promise<{ media: Doc<"media">; url: string | null } | null> => {
    const media = await ctx.db.get(mediaId);
    return media && { media, url: await urlDaMidia(ctx, media) };
  },
});

const urlDaMidia = async (ctx: Pick<QueryCtx, "storage">, m: Doc<"media">) => (m.storageId ? ctx.storage.getUrl(m.storageId) : m.publicPath ? publicMediaUrl(m.publicPath) : null);

type Montado = { titulo?: string; frase?: string; apoio?: string; mediaId?: Id<"media">; video?: { segundos?: number }; arte?: { composicao: string; semente: number }; nota?: string; imagem?: Blob };

export const montar = internalAction({
  args: { storyId: v.id("stories"), versao: v.number(), tentativa: v.optional(v.number()) },
  handler: async (ctx, { storyId, versao, tentativa = 1 }): Promise<void> => {
    const d: Contexto | null = await ctx.runQuery(internal.storiesAvulsos.contexto, { storyId, versao });
    if (!d) return;
    try {
      const { imagem, ...pronto } = d.post ? await doPost(ctx, d, d.post) : await avulso(ctx, d);
      const image = imagem ? await ctx.storage.store(imagem) : undefined;
      await ctx.runMutation(internal.storiesAvulsos.pronto, { storyId, versao, ...pronto, ...(image ? { image } : {}) });
    } catch (error) {
      if (error instanceof ConvexError) return void (await ctx.runMutation(internal.storiesAvulsos.falhou, { storyId, versao, motivo: String(error.data) }));
      console.error("storiesAvulsos.montar", corta((error as Error).message, 300));
      if (tentativa < 2) return void (await ctx.scheduler.runAfter(10_000, internal.storiesAvulsos.montar, { storyId, versao, tentativa: tentativa + 1 }));
      await ctx.runMutation(internal.storiesAvulsos.falhou, { storyId, versao });
    }
  },
});

/** Story de um post que já saiu: a mesma arte do story que acompanha o post, ou o próprio vídeo do Reel. */
async function doPost(ctx: ActionCtx, d: Contexto, post: Doc<"posts">): Promise<Montado> {
  if (post.format === "reel") {
    const url = post.render.status === "pronto" ? post.render.url : undefined;
    if (!url) throw new ConvexError("Não achei o vídeo desse post. Quer que eu faça um story com uma foto?");
    const segundos = await videoSeconds(url).catch(() => undefined);
    const problema = videoProblem(segundos);
    if (problema) throw new ConvexError(`Não dá para pôr esse Reel no story: ${problema}. Posso fazer um story com uma foto do mesmo assunto. Quer?`);
    return { video: segundos === undefined ? {} : { segundos }, nota: "O vídeo vai inteiro, sem a música do Instagram." };
  }
  const imagem = await arteDoPost(ctx, post, d.business.name, d.coverUrl);
  if (!imagem) throw new ConvexError("Não achei a imagem desse post. Me diga o assunto que eu monto um story novo.");
  return { imagem };
}

async function avulso(ctx: ActionCtx, d: Contexto): Promise<Montado> {
  const { story, business } = d;
  const escolhida = story.mediaId && story.mediaEscolhida ? await esperarFoto(ctx, story.mediaId) : null;
  if (escolhida?.media.kind === "video" || (!escolhida && querVideo(story.pedido))) return video(ctx, d, escolhida);

  const { foto, frase, apoio, titulo, nota } = await fotoETexto(ctx, d, escolhida?.media ?? null);
  if (business.isDemo && (await textoOfensivo([frase, apoio].filter(Boolean).join(". ")))) throw new ConvexError(TEXTO_OFENSIVO);
  // Texto digitado por quem não fala pelo negócio (visitante da demo, convidado): a mesma trava de promessa dos posts.
  if (!d.palavraVale && story.fraseDoDono) {
    const { blocked } = await checkPromises(ctx, business._id, [frase, apoio].filter(Boolean).join(". "), d.profile);
    if (blocked[0]) throw new ConvexError(`Não posso escrever “${blocked[0].label}” no story, porque isso não está nas ofertas cadastradas do negócio. Tente outro texto.`);
  }
  const alvo = escolhida ?? (await ctx.runQuery(internal.storiesAvulsos.enderecoDaMidia, { mediaId: foto._id }));
  if (!alvo?.url) throw new ConvexError("Não consegui abrir essa foto. Mande de novo ou escolha outra.");
  // A medida (onde está o assunto, os rostos, as cores) existe nas fotos novas; as antigas são medidas agora, uma vez.
  if (!alvo.media.foco || alvo.media.rosto === undefined) await ctx.runAction(internal.media.medir, { mediaIds: [foto._id] }).catch(() => undefined);
  const medida = (await ctx.runQuery(internal.storiesAvulsos.enderecoDaMidia, { mediaId: foto._id }))?.media ?? alvo.media;
  const tamanho = (await lerTamanho(alvo.url)) ?? { w: 4, h: 5 };
  const marca = reelBrandOf(business.brandKit);
  const semente = story.arte?.semente ?? sementeDe(`${story._id}:${story.versao}`);
  const foco = medida.foco ?? focoDaDemo(medida.publicPath);
  const { slide, composicao } = comporStory({
    frase,
    ...(apoio ? { apoio } : {}),
    foto: { ...tamanho, ...(foco ? { foco } : {}), ...(medida.rosto ? { rosto: medida.rosto } : {}) },
    nicho: business.niche,
    cor: corDoPost(business.brandKit, marca.brandColor, medida.cores ?? []),
    fonteCasa: marca.brandFonts?.heading,
    semente,
    recentes: d.recentes.flatMap((r) => r.composicao ?? []),
    manter: story.arte?.composicao,
  });
  const imagem = await renderArte(slide, { [FOTO_ID]: { url: alvo.url, kind: "image" } });
  return { titulo, frase, apoio, mediaId: foto._id, arte: { composicao, semente }, ...(nota ? { nota } : {}), imagem };
}

/** Foto que acabou de chegar ainda está sendo olhada: espera um pouco, para o texto falar do que ela mostra. */
async function esperarFoto(ctx: ActionCtx, mediaId: Id<"media">): Promise<{ media: Doc<"media">; url: string | null }> {
  for (let i = 0; ; i++) {
    const m: { media: Doc<"media">; url: string | null } | null = await ctx.runQuery(internal.storiesAvulsos.enderecoDaMidia, { mediaId });
    if (!m) throw new ConvexError("Essa foto não está mais na sua galeria. Escolha outra.");
    if (i >= 10 || !["pendente", "analisando"].includes(m.media.status)) return m;
    await new Promise((r) => setTimeout(r, 4000));
  }
}

async function video(ctx: ActionCtx, d: Contexto, escolhido: { media: Doc<"media">; url: string | null } | null): Promise<Montado> {
  const { story } = d;
  let alvo = escolhido?.media.kind === "video" ? escolhido : null;
  if (!alvo) {
    const usados = new Set(d.recentes.flatMap((r) => r.mediaId ?? []));
    const tema = assunto(d);
    const servem = rankForRotation(d.galeria.filter(usableMedia), Date.now())
      .filter((m) => m.kind === "video" && !videoProblem(m.durationSec) && !story.mediaVistas?.includes(m._id))
      .filter((m) => !tema || mentionsTheme(textoDaFoto(m), tema, [d.business.name]))
      .sort((a, b) => Number(usados.has(a._id)) - Number(usados.has(b._id)));
    if (!servem[0]) throw new ConvexError(`Não achei ${tema ? "um vídeo desse assunto" : "um vídeo"} de ${STORY_VIDEO_S.min} a ${STORY_VIDEO_S.max} segundos na sua galeria. Me mande um, ou eu monto o story com uma foto.`);
    alvo = await ctx.runQuery(internal.storiesAvulsos.enderecoDaMidia, { mediaId: servem[0]._id });
  }
  if (!alvo?.url) throw new ConvexError("Não consegui abrir esse vídeo. Mande de novo.");
  if (/webm/i.test(alvo.media.contentType)) throw new ConvexError("O Instagram não aceita esse tipo de vídeo no story. Mande o vídeo em MP4, como o celular grava.");
  const segundos = (await videoSeconds(alvo.url).catch(() => undefined)) ?? alvo.media.durationSec;
  const problema = problemaDoVideo(segundos);
  if (problema) throw new ConvexError(problema);
  const nome = alvo.media.dishes?.[0];
  return {
    mediaId: alvo.media._id,
    titulo: nome ? `Vídeo: ${nome}` : "Vídeo para o story",
    video: segundos === undefined ? {} : { segundos },
    nota: story.frase ? "O vídeo vai inteiro, do jeito que está. Em vídeo eu ainda não escrevo por cima." : "O vídeo vai inteiro, do jeito que está, sem nada escrito.",
  };
}

/** O assunto do pedido, quando há um ("story do smash"); "posta um story" não tem. */
function assunto(d: Contexto): string | null {
  const tema = themeCore(d.story.pedido.replace(/\b(?:e|i)?stor(?:y|ie|i|ye)s?\b/gi, " "));
  return hasTheme(tema, [d.business.name]) ? tema : null;
}

async function fotoETexto(ctx: ActionCtx, d: Contexto, escolhida: Doc<"media"> | null): Promise<{ foto: Doc<"media">; frase: string; apoio?: string; titulo: string; nota?: string }> {
  const { story, business } = d;
  const fotos = escolhida ? [escolhida] : candidatas(d);
  if (!fotos.length)
    throw new ConvexError(
      story.mediaVistas?.length ? SEM_OUTRA : "Ainda não tenho uma foto sua para usar. Me mande uma foto que eu monto o story.",
    );
  const daFoto = (m: Doc<"media">) => m.dishes?.[0] ?? "";
  const nomeado = (m: Doc<"media">) => story.titulo !== SEM_TITULO ? story.titulo : daFoto(m) || SEM_TITULO;
  // Texto do dono, ou foto sem nada escrito, com a foto já escolhida: não há o que pedir à IA.
  if (escolhida && (story.semTexto || story.fraseDoDono))
    return { foto: escolhida, frase: story.semTexto ? "" : (story.frase ?? ""), ...(story.apoio && !story.semTexto ? { apoio: story.apoio } : {}), titulo: story.frase?.slice(0, 60) ?? nomeado(escolhida) };

  const pedidoDoDono = [story.pedido, story.mudanca].filter(Boolean).join(". ");
  const fatos: Fato[] = [
    ...((await ctx.runQuery(internal.fatos.daCasa, { businessId: business._id, ...(escolhida ? { mediaIds: [escolhida._id] } : {}) })) as Fato[]),
    { id: "P1", texto: `O dono pediu: ${pedidoDoDono}`, fonte: d.palavraVale ? "dono" : "pedido" },
  ];
  const tema = escolhida ? null : assunto(d);
  let r: RespostaTexto | null = null;
  if (hasGemini()) {
    const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    r = await geminiJson<RespostaTexto>({
      system: textoSystem(business, `${brandKitPrompt(business.brandKit)}\n${offersPromptBlock(d.profile)}`),
      parts: [
        {
          text: textoPedido({
            pedido: story.pedido,
            ...(story.mudanca ? { mudanca: story.mudanca, atual: { frase: story.frase, apoio: story.apoio } } : {}),
            ...(story.fraseDoDono && story.frase ? { fraseFixa: story.frase } : {}),
            fatos,
            fotos: fotos.map((m) => (m.status === "pronto" ? textoDaFoto(m) : "foto que o dono acabou de mandar")),
            usadas: d.recentes.flatMap((x) => x.frase ?? []).slice(0, 8),
            agora,
          }),
        },
      ],
      schema: TEXTO_SCHEMA,
      temperature: 0.7,
      maxOutputTokens: 600,
      timeoutMs: 30_000,
      retries: 1,
      label: "story",
    }).catch((error: unknown) => {
      console.warn("storiesAvulsos.texto", corta((error as Error).message, 160));
      return null;
    });
  }
  const n = Number(r?.foto);
  // Assunto que nenhuma foto mostra: pede a foto certa em vez de ilustrar com outra coisa.
  if (!escolhida && (r ? n === -1 : tema && !fotos.some((m) => mentionsTheme(textoDaFoto(m), tema, [business.name]))))
    throw new ConvexError(story.mediaVistas?.length ? SEM_OUTRA : "Não achei na sua galeria uma foto que mostre isso. Me mande uma foto que eu monto o story, ou me diga outro assunto.");
  const foto = fotos[Number.isInteger(n) && n >= 0 && n < fotos.length ? n : 0];
  const titulo = limparTexto(r?.titulo, 60) || nomeado(foto);
  if (story.semTexto) return { foto, frase: "", titulo };
  if (story.fraseDoDono && story.frase) return { foto, frase: story.frase, ...(story.apoio ? { apoio: story.apoio } : {}), titulo };

  // Reserva que não afirma nada: o nome do que aparece na foto.
  const reserva = limparTexto(daFoto(foto), FRASE_MAX).replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  const fonte = [pedidoDoDono, business.tone, ...fatos.map((f) => f.texto)].join("\n");
  let frase = devolveAcentos(limparTexto(r?.frase, FRASE_MAX), fonte);
  let apoio = devolveAcentos(limparTexto(r?.apoio, APOIO_MAX), fonte);
  if (PROMETE_O_QUE_NAO_TEM.test(frase)) frase = "";
  if (PROMETE_O_QUE_NAO_TEM.test(apoio)) apoio = "";
  let pecas = [
    { id: "frase", text: frase },
    { id: "apoio", text: apoio },
  ].filter((p) => p.text);
  const provas: Fato[] = [...fatos, { id: "M1", texto: textoDaFoto(foto), fonte: "foto" }];
  const proposta = frase;
  // O que só repete o dono não passa pela opinião da IA: ela às vezes derrubava a própria promoção que ele pediu.
  const doDono = (t: string) => d.palavraVale && soRepete(t, pedidoDoDono);
  const aConferir = pecas.filter((p) => !doDono(p.text));
  if (aConferir.length) {
    const ok = new Map((await conferirFatos(aConferir, provas)).pecas.map((p) => [p.id, p]));
    pecas = pecas.flatMap((p) => (doDono(p.text) ? [p] : (ok.get(p.id) ?? [])));
  }
  // Promessa: só as ofertas cadastradas, mais o que o próprio dono escreveu no pedido.
  const profile: GuardProfile = d.palavraVale ? { ...d.profile, offers: [...d.profile.offers, pedidoDoDono] } : d.profile;
  pecas = finalStrip(pecas, profile, { frase: reserva });
  const check = await checkPromises(ctx, business._id, pecas.map((p) => p.text).join(". "), profile);
  if (check.blocked.length) pecas = pecas.filter((p) => doDono(p.text) || !check.blocked.some((b) => b.sentence.includes(p.text) || p.text.includes(b.sentence.replace(/\.$/, ""))));
  const de = (id: string, max: number) => limparTexto(pecas.find((p) => p.id === id)?.text, max);
  frase = de("frase", FRASE_MAX);
  apoio = de("apoio", APOIO_MAX);
  const caiu = Boolean(proposta) && !frase;
  if (!frase) [frase, apoio] = apoio && !reserva ? [apoio, ""] : [reserva, apoio];
  // O pedido trazia uma condição que não está cadastrada (visitante, ou quem não fala pelo negócio): diz que ficou fora.
  const fora = d.palavraVale ? [] : strictFindingsIn([{ id: "pedido", text: pedidoDoDono }], d.profile);
  return {
    foto,
    frase,
    ...(apoio && apoio !== frase ? { apoio } : {}),
    titulo,
    ...(fora.length
      ? { nota: `Deixei de fora “${fora[0].label}”, que não está nas ofertas cadastradas.` }
      : caiu
        ? { nota: `Tirei “${proposta}”, porque não achei isso nos dados do negócio. Se estiver certo, toque em Quero mudar e escreva o texto.` }
        : {}),
  };
}

/** Fotos prontas na ordem do rodízio dos posts; as do assunto, quando há; as que já foram story há pouco, por último. */
function candidatas(d: Contexto): Doc<"media">[] {
  const { story } = d;
  const now = Date.now();
  const raiz = new Map<string, string>(d.galeria.map((m) => [m._id, m.derivation === "melhorada_ia" && m.sourceMediaId ? m.sourceMediaId : m._id]));
  const rootOf = (id: string) => raiz.get(id) ?? id;
  const tema = assunto(d);
  const doTema = (m: Doc<"media">) => Boolean(tema) && mentionsTheme(textoDaFoto(m), tema!, [d.business.name]);
  const vistas = new Set((story.mediaVistas ?? []).map(rootOf));
  const prontas = withQueuedUse(preferEnhanced(d.galeria.filter(usableMedia)), d.posts).filter((m) => m.kind === "image" && m.derivation !== "arte_ia" && !vistas.has(rootOf(m._id)));
  const ordem = pickCandidates(rankForRotation(prontas, now), recentUse(d.posts, now, rootOf), now, { isTheme: doTema, rootOf });
  const usadas = new Set(d.recentes.flatMap((r) => (r.mediaId ? [rootOf(r.mediaId)] : [])));
  const porUso = [...ordem].sort((a, b) => Number(usadas.has(rootOf(a._id))) - Number(usadas.has(rootOf(b._id))));
  const certas = porUso.filter(doTema);
  return soldOutLast(certas.length ? certas : porUso, d.acabou, textoDaFoto).slice(0, 12);
}

const SEM_OUTRA = "Não tenho outra foto boa para esse assunto. Me mande uma que eu troco.";

async function lerTamanho(url: string): Promise<{ w: number; h: number } | undefined> {
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-262143" }, signal: AbortSignal.timeout(15000) });
    if (!res.ok || !res.body) return undefined;
    // Servidor que ignora o intervalo mandaria o arquivo inteiro: lê só o começo.
    const reader = res.body.getReader();
    const partes: Uint8Array[] = [];
    let total = 0;
    while (total < 262144) {
      const { value, done } = await reader.read();
      if (done) break;
      partes.push(value);
      total += value.length;
    }
    await reader.cancel().catch(() => undefined);
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const p of partes) {
      bytes.set(p, at);
      at += p.length;
    }
    return tamanhoDaImagem(bytes);
  } catch {
    return undefined;
  }
}

/** A arte ficou pronta: guarda, calcula a hora sugerida e mostra a prévia a quem pediu. */
export const pronto = internalMutation({
  args: {
    storyId: v.id("stories"),
    versao: v.number(),
    titulo: v.optional(v.string()),
    frase: v.optional(v.string()),
    apoio: v.optional(v.string()),
    mediaId: v.optional(v.id("media")),
    video: v.optional(v.object({ segundos: v.optional(v.number()) })),
    arte: v.optional(v.object({ composicao: v.string(), semente: v.number() })),
    nota: v.optional(v.string()),
    image: v.optional(v.id("_storage")),
  },
  handler: async (ctx, { storyId, versao, image, ...novo }) => {
    const s = await ctx.db.get(storyId);
    if (!s || s.etapa !== "montando" || s.versao !== versao) {
      if (image) await ctx.storage.delete(image).catch(() => undefined);
      return;
    }
    if (s.image) await ctx.storage.delete(s.image).catch(() => undefined);
    await ctx.db.patch(storyId, {
      etapa: "aprovacao",
      titulo: novo.titulo ?? s.titulo,
      frase: novo.frase,
      apoio: novo.apoio,
      mediaId: novo.mediaId ?? s.mediaId,
      video: novo.video,
      arte: novo.arte,
      nota: novo.nota,
      image,
      mudanca: undefined,
      antes: undefined,
      erro: undefined,
      updatedAt: Date.now(),
    });
    await mostrar(ctx, storyId, versao === 1 ? "Fiz o story" : "Mudei o story");
  },
});

/** Grava a hora sugerida e manda a prévia, com os botões desta versão, para a conversa de onde veio o pedido. */
async function mostrar(ctx: MutationCtx, storyId: Id<"stories">, abre: string): Promise<void> {
  const s = (await ctx.db.get(storyId))!;
  const business = (await ctx.db.get(s.businessId))!;
  const now = Date.now();
  const proposta = decideStory({ ...(await avulsoContext(ctx, s, business)), now });
  await ctx.db.patch(storyId, { proposta });
  const quando = quandoDaPrevia({ quando: s.quando, proposta }, now, await needsHandoff(ctx, business));
  if (s.threadId) await avisar(ctx, s, [`${abre}: **“${s.titulo}”**.`, s.nota, quando].filter(Boolean).join(" "), { versao: s.versao });
}

export const falhou = internalMutation({
  args: { storyId: v.id("stories"), versao: v.number(), motivo: v.optional(v.string()) },
  handler: async (ctx, { storyId, versao, motivo }) => {
    const s = await ctx.db.get(storyId);
    if (!s || s.etapa !== "montando" || s.versao !== versao) return;
    const erro = motivo ?? "Não consegui montar o story agora. Peça de novo daqui a pouco.";
    // Mudança que não deu certo não apaga a arte que já estava boa: ela volta a esperar o OK, numa versão nova.
    if (s.image || s.video) {
      const { frase, apoio, semTexto, fraseDoDono, mediaId, mediaEscolhida, postId, arte } = s.antes ?? s;
      await ctx.db.patch(storyId, { frase, apoio, semTexto, fraseDoDono, mediaId, mediaEscolhida, postId, arte, antes: undefined, etapa: "aprovacao", mudanca: undefined, erro: undefined, versao: versao + 1, nota: undefined, updatedAt: Date.now() });
      if (s.threadId) await mostrar(ctx, storyId, `${erro} O story de antes continua aqui`);
      else await ctx.db.patch(storyId, { nota: erro });
      return;
    }
    await ctx.db.patch(storyId, { etapa: "falhou", erro, updatedAt: Date.now() });
    if (s.threadId) await avisar(ctx, s, erro);
  },
});

// ---------- decisão do dono ----------

const MUDOU = "Esse story mudou depois da prévia que você viu. Olhe como ficou agora antes de dar o OK.";

/** Onde o story está, para responder um botão antigo ou repetido. */
export function estadoDoStory(s: Story, now = Date.now()): string {
  const nome = s.titulo === SEM_TITULO ? "O story" : `O story “${s.titulo}”`;
  switch (s.etapa) {
    case "montando":
      return `${nome} ainda está sendo montado.`;
    case "aprovacao":
      return `${nome} está esperando o seu OK.`;
    case "aprovado": {
      const p = s.story;
      if (p?.status === "publicado") return `${nome} já saiu.`;
      if (p?.status === "publicando" || (p?.at ?? 0) <= now) return `${nome} já está saindo.`;
      return `${nome} já está marcado para ${formatWhenBr(p!.at!)}.`;
    }
    case "entregue":
      return `${nome} já está pronto para você postar.`;
    case "cancelado":
      return `${nome} foi cancelado.`;
    case "falhou":
      return `${nome} não saiu: ${s.erro ?? "deu um problema"}`.replace(/([^.!?])$/, "$1.");
  }
}

/**
 * O OK do dono. `versao` é a da prévia que ele viu. `quando`: 0 = agora; sem ela, a hora mostrada na prévia.
 * Já marcado e ainda não saiu: troca só a hora. Devolve o que dizer a ele.
 */
export async function aprovarStory(ctx: MutationCtx, tenant: Tenant, s: Story, o: { versao?: number; quando?: number }): Promise<string> {
  const { business } = tenant;
  const now = Date.now();
  const marcado = s.etapa === "aprovado" && s.story?.status === "esperando" && !s.story.creationId;
  if (!(s.etapa === "aprovacao" || (marcado && o.quando !== undefined))) return estadoDoStory(s, now);
  if (o.versao !== undefined && o.versao !== s.versao) throw new ConvexError(MUDOU);
  if (!marcado) {
    const semVaga = (await semStoryNoMes(ctx, business)) ?? (await semVagaNaDemo(ctx, business, now));
    if (semVaga) throw new ConvexError(semVaga);
    if (await needsHandoff(ctx, business)) {
      await ctx.db.patch(s._id, { etapa: "entregue", approvedAt: now, updatedAt: now });
      return `O story “${s.titulo}” está pronto: guarde ${s.video ? "o vídeo" : "a imagem"} e poste nos seus stories.`;
    }
  }
  const { at, motivo } = await horaDe(ctx, s, business, o.quando ?? s.quando, now);
  const prazo = prazoDoStory(s, s.approvedAt ?? now);
  if (prazo !== null && at > prazo) throw new ConvexError("O texto deste story fala de hoje ou de um prazo que acaba antes dessa hora. Escolha outra hora ou mude o texto.");
  await ctx.db.patch(s._id, { etapa: "aprovado", approvedAt: s.approvedAt ?? now, quando: undefined, erro: undefined, story: { status: "esperando", at, motivo, tries: 0 }, updatedAt: now });
  await ctx.scheduler.runAt(at, internal.stories.publish, { postId: s._id, at });
  return at - now < MIN ? `O story “${s.titulo}” está saindo agora. Eu aviso quando estiver no ar.` : `O story “${s.titulo}” vai sair ${formatWhenBr(at)}. Eu aviso quando estiver no ar.`;
}

async function horaDe(ctx: Ctx, s: Story, business: Doc<"businesses">, pedida: number | undefined, now: number): Promise<{ at: number; motivo: string }> {
  if (pedida !== undefined) {
    if (pedida > now + MAX_AHEAD_MS) throw new ConvexError("Dá para marcar até 60 dias à frente. Escolha uma data mais perto.");
    // Hora que passou enquanto a pessoa olhava a prévia: sai já. Bem para trás é engano.
    if (pedida !== 0 && pedida < now - 60 * MIN) throw new ConvexError("Esse horário já passou. Escolha outro.");
    return { at: Math.max(now, pedida), motivo: "foi a hora que você escolheu" };
  }
  const p = s.proposta;
  if (p?.quando === "depois" && p.at && p.at > now) return { at: p.at, motivo: p.motivo };
  const d = decideStory({ ...(await avulsoContext(ctx, s, business)), now });
  if (d.quando === "nao") throw new ConvexError(`Não achei uma boa hora sozinho: ${d.motivo}. Escolha publicar agora ou diga outro horário.`);
  return d;
}

/** A conta da demo é aberta a qualquer visitante: poucos stories por dia, de todos somados. */
async function semVagaNaDemo(ctx: Ctx, business: Doc<"businesses">, now: number): Promise<string | null> {
  if (!business.isDemo) return null;
  const hoje = await ctx.db
    .query("stories")
    .withIndex("by_business_approved", (q) => q.eq("businessId", business._id).gt("approvedAt", now - 24 * 60 * MIN))
    .take(STORIES_POR_DIA_DEMO);
  return hoje.length >= STORIES_POR_DIA_DEMO ? "Por hoje já saíram muitos stories nesta conta de exemplo. Tente de novo amanhã." : null;
}

export type Mudanca = { instrucao?: string; frase?: string; apoio?: string; semTexto?: boolean; mediaId?: Id<"media">; outraFoto?: boolean; outroJeito?: boolean; quando?: number };

/** "Quero mudar": texto, foto, jeito ou hora. Mudou o que aparece, precisa de OK de novo. */
export async function mudarStory(ctx: MutationCtx, tenant: Tenant, s: Story, m: Mudanca, versao?: number): Promise<string> {
  const now = Date.now();
  if (versao !== undefined && versao !== s.versao) throw new ConvexError(MUDOU);
  const saiu = s.etapa === "aprovado" && s.story?.status !== "esperando";
  if (saiu || s.story?.creationId || s.etapa === "montando" || s.etapa === "cancelado") throw new ConvexError(estadoDoStory(s, now));
  const arte = m.instrucao || m.frase !== undefined || m.apoio !== undefined || m.semTexto !== undefined || m.mediaId || m.outraFoto || m.outroJeito;
  if (!arte) {
    // Não saiu, mas a arte está boa: volta a esperar o OK, para tentar de novo.
    if (s.etapa === "falhou" && (s.image || s.video)) {
      await ctx.db.patch(s._id, { etapa: "aprovacao", versao: s.versao + 1, story: undefined, erro: undefined, quando: m.quando, updatedAt: now });
      await mostrar(ctx, s._id, "O story voltou");
      return "O story voltou a esperar o seu OK.";
    }
    if (m.quando === undefined) throw new ConvexError("Me diga o que mudar: o texto, a foto ou a hora.");
    if (s.etapa === "aprovado") return aprovarStory(ctx, tenant, s, { quando: m.quando });
    if (s.etapa !== "aprovacao") throw new ConvexError(estadoDoStory(s, now));
    // Confere agora, para não deixar a pessoa aprovar uma hora que não serve.
    await horaDe(ctx, s, tenant.business, m.quando, now);
    await ctx.db.patch(s._id, { quando: m.quando, versao: s.versao + 1, updatedAt: now });
    await mostrar(ctx, s._id, "Troquei a hora do story");
    return "Mudei a hora. Falta o seu OK.";
  }
  if (s.postId && !m.mediaId) throw new ConvexError("Este story é o próprio post, do jeito que ele saiu. Se quiser outro texto ou outra foto, eu faço um story novo: é só pedir.");
  if (s.versao >= MAX_MUDANCAS) throw new ConvexError("Já mudamos muito este story. Peça um novo, que sai melhor.");
  if (m.mediaId) {
    const problema = await problemaDaMidia(ctx, tenant, m.mediaId);
    if (problema) throw new ConvexError(problema);
  }
  await consumeBudget(ctx, s.businessId, CUSTO);
  const semTexto = m.semTexto ?? (m.frase ? false : s.semTexto);
  const frase = m.frase !== undefined ? fraseDoDono(m.frase, FRASE_MAX) : s.frase;
  const apoio = m.apoio === undefined ? s.apoio : m.apoio.trim() ? fraseDoDono(m.apoio, APOIO_MAX) : undefined;
  const mexeNoTexto = m.frase !== undefined || m.apoio !== undefined;
  await ctx.db.patch(s._id, {
    etapa: "montando",
    versao: s.versao + 1,
    approvedAt: undefined,
    story: undefined,
    semTexto: semTexto || undefined,
    frase,
    apoio,
    // A foto muda, o texto fica: ele já foi escrito e conferido. Só o pedido livre reescreve.
    fraseDoDono: mexeNoTexto || (!m.instrucao && Boolean(frase)) || undefined,
    mudanca: m.instrucao?.slice(0, 300),
    antes: { frase: s.frase, apoio: s.apoio, semTexto: s.semTexto, fraseDoDono: s.fraseDoDono, mediaId: s.mediaId, mediaEscolhida: s.mediaEscolhida, postId: s.postId, arte: s.arte },
    ...(m.mediaId ? { mediaId: m.mediaId, mediaEscolhida: true, postId: undefined } : m.outraFoto ? { mediaId: undefined, mediaEscolhida: undefined } : s.mediaId ? { mediaEscolhida: true } : {}),
    mediaVistas: [...new Set([...(s.mediaVistas ?? []), ...(s.mediaId && m.outraFoto ? [s.mediaId] : [])])].slice(-12),
    arte: m.outroJeito || !s.arte ? undefined : s.arte,
    ...(m.quando !== undefined ? { quando: m.quando } : {}),
    nota: undefined,
    updatedAt: now,
  });
  await montarDepois(ctx, s._id, s.versao + 1);
  return "Estou refazendo o story. Mostro aqui quando ficar pronto, em um ou dois minutos.";
}

export async function cancelarStory(ctx: MutationCtx, s: Story): Promise<string> {
  const p = s.story;
  if (p?.status === "publicado") throw new ConvexError("Esse story já saiu. Para apagar, use o app do Instagram.");
  if (p?.status === "publicando" || p?.creationId) throw new ConvexError("Esse story já está saindo agora.");
  if (s.etapa === "cancelado") return estadoDoStory(s);
  if (s.image) await ctx.storage.delete(s.image).catch(() => undefined);
  await ctx.db.patch(s._id, { etapa: "cancelado", approvedAt: undefined, story: undefined, image: undefined, updatedAt: Date.now() });
  return `Cancelei o story “${s.titulo}”. Ele não vai sair.`;
}

/** Os que ainda dependem de alguém ou vão sair, do mais novo para o mais antigo. */
export async function storiesAbertos(ctx: Ctx, tenant: Pick<Tenant, "businessId" | "userId">, thread: Doc<"chatThreads"> | null): Promise<Story[]> {
  const rows = await ctx.db.query("stories").withIndex("by_business", (q) => q.eq("businessId", tenant.businessId)).order("desc").take(40);
  return rows.filter((s) => ABERTOS.includes(s.etapa) && s.story?.status !== "publicado" && visibleToViewer(s.createdByUserId, tenant.userId) && daConversa(s, thread));
}

/** Demo: cada Telegram tem a sua conversa na mesma conta, e um não mexe no story do outro. */
const daConversa = (s: Story, thread: Doc<"chatThreads"> | null) => !thread?.tgUserId || s.threadId === thread._id;

// ---------- conversa ----------

type Resultado = { label: string; args: Record<string, unknown> } | { erro: string; final?: boolean };

/** "agora" = 0; sem hora dita (ou "hoje" sem hora) = undefined, e vale a sugestão. */
function quandoDito(raw: unknown): { quando?: number } | { erro: string } {
  if (typeof raw === "number") return { quando: raw };
  const q = typeof raw === "string" ? raw.trim() : "";
  if (!q || q === "sugerido") return {};
  if (/^(agora|j[aá])\b/i.test(q)) return { quando: 0 };
  const now = Date.now();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(q)) return { quando: Date.parse(`${q}:00-03:00`) };
  const w = parseWhenPtBr(q, now, { defaultHour: 18 });
  if (w.kind === "agora") return { quando: 0 };
  if (w.kind === "at") return w.hasTime || w.at - now > 24 * 60 * MIN ? { quando: w.at } : {};
  if (w.kind === "invalido") return { erro: w.reason === "passado" ? "Esse horário já passou. Me diga outro." : "Dá para marcar até 60 dias à frente. Me diga uma data mais perto." };
  return w.kind === "sugerido" ? {} : { erro: "Não entendi a hora. Me diga assim: hoje às 18h, ou amanhã ao meio-dia." };
}

const RECENTE_MS = 30 * MIN;

/** A foto ou o vídeo que a pessoa acabou de mandar: no canal, só o que veio da conta dela. */
async function midiaMandada(ctx: Ctx, tenant: Tenant, thread: Doc<"chatThreads"> | null): Promise<Doc<"media"> | null> {
  const rows = await libraryRows(ctx, tenant.businessId, tenant.userId);
  const quando = (m: Doc<"media">) => m.enviada?.at ?? m.createdAt;
  const novas = rows.filter((m) => !m.derivation && quando(m) > Date.now() - RECENTE_MS && (!thread?.tgUserId || m.enviada?.to === thread.tgUserId));
  return novas.sort((a, b) => quando(b) - quando(a))[0] ?? null;
}

async function storyCitado(ctx: Ctx, tenant: Tenant, raw: unknown, thread: Doc<"chatThreads"> | null): Promise<Story | { erro: string }> {
  const id = typeof raw === "string" ? ctx.db.normalizeId("stories", raw) : null;
  const direto = id ? await ctx.db.get(id) : null;
  if (direto && direto.businessId === tenant.businessId && visibleToViewer(direto.createdByUserId, tenant.userId) && daConversa(direto, thread)) return direto;
  const abertos = await storiesAbertos(ctx, tenant, thread);
  if (abertos.length === 1) return abertos[0];
  if (!abertos.length) return { erro: "Não tem nenhum story esperando agora. Quer que eu faça um?" };
  return { erro: `Qual story? ${abertos.slice(0, 4).map((s) => `“${s.titulo}”`).join(", ")}.` };
}

/** Pedido do copiloto conferido no banco. Chamado na proposta e de novo na hora de fazer. */
export async function describeStory(ctx: Ctx, tenant: Tenant, tool: string, raw: Record<string, unknown>, o: { question?: string; thread: Doc<"chatThreads"> | null }): Promise<Resultado> {
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).trim() : "");
  const nao = (erro: string): Resultado => ({ erro, final: true });
  const quando = quandoDito(raw.quando);
  if ("erro" in quando) return nao(quando.erro);
  const hora = quando.quando !== undefined ? { quando: quando.quando } : {};
  const foto = async (): Promise<Id<"media"> | null | { erro: string }> => {
    const daLegenda = /^Mandei (?:uma foto|um v[ií]deo) pela biblioteca/i.test(o.question ?? "");
    const aponta = !s("foto") && !s("post_id") && /\b(isso|isto|ess[ae]|est[ae])\b(?!\s+(post|reel|carross|e?stor))/i.test(o.question ?? "");
    if (s("foto") === "mandada" || daLegenda || aponta) {
      const m = await midiaMandada(ctx, tenant, o.thread);
      if (m) return m._id;
      return aponta ? null : { erro: "Não achei a foto que você mandou. Pode mandar de novo?" };
    }
    const id = s("foto") ? ctx.db.normalizeId("media", s("foto")) : null;
    return id;
  };
  if (tool === "criar_story") {
    const media = await foto();
    if (media && typeof media === "object") return nao(media.erro);
    const postId = !media && s("post_id") ? ctx.db.normalizeId("posts", s("post_id")) : null;
    if (!media && s("post_id") && !postId) return { erro: "post não encontrado; use um id de posts_e_metricas" };
    // Vale o que o dono escreveu, não o resumo do modelo: é dele que sai o que a arte pode afirmar.
    const legenda = (o.question ?? "").replace(/^Mandei (?:uma foto|um v[ií]deo) pela biblioteca do \S+ com esta legenda:\s*/i, "");
    const dito = typeof raw.dito === "string" ? raw.dito : legenda;
    const pedido = corta((STORY_PALAVRA.test(dito) ? dito : s("pedido") || dito).replace(/\s+/g, " ").trim(), 400) || "story";
    const args = {
      pedido,
      dito: pedido,
      ...(s("texto") ? { texto: s("texto") } : {}),
      ...(raw.sem_texto === true ? { sem_texto: true } : {}),
      ...(media ? { foto: media } : {}),
      ...(postId ? { post_id: postId } : {}),
      ...hora,
    };
    const problema = await problemaDoPedido(ctx, tenant, pedidoDe(args));
    return problema ? nao(problema) : { label: "Fazer um story", args };
  }
  const story = await storyCitado(ctx, tenant, raw.story_id, o.thread);
  if (!("_id" in story)) return nao(story.erro);
  const base = { story_id: story._id };
  if (tool === "cancelar_story") return { label: `Cancelar o story “${story.titulo}”`, args: base };
  if (tool === "aprovar_story") {
    if (story.etapa !== "aprovacao" && !(story.etapa === "aprovado" && quando.quando !== undefined)) return nao(estadoDoStory(story));
    const versao = typeof raw.versao === "number" ? raw.versao : story.versao;
    const at = quando.quando ?? story.quando;
    const linha = quandoDaPrevia({ quando: at, proposta: story.proposta }, Date.now(), await needsHandoff(ctx, tenant.business));
    return { label: `Publicar o story “${story.titulo}”. ${linha}`, args: { ...base, versao, ...hora } };
  }
  const trocaFoto = s("foto") && s("foto") !== "outra" ? await foto() : null;
  if (trocaFoto && typeof trocaFoto === "object") return nao(trocaFoto.erro);
  const args = {
    ...base,
    ...(s("texto") ? { texto: s("texto") } : {}),
    ...(raw.tirar_complemento === true ? { tirar_complemento: true } : s("complemento") ? { complemento: s("complemento") } : {}),
    ...(s("instrucao") ? { instrucao: s("instrucao") } : {}),
    ...(raw.sem_texto === true ? { sem_texto: true } : {}),
    ...(trocaFoto ? { foto: trocaFoto } : s("foto") ? { foto: "outra" } : {}),
    ...(raw.outro_visual === true ? { outro_visual: true } : {}),
    ...hora,
  };
  return Object.keys(args).length === 1 ? nao("Me diga o que mudar no story: o texto, a foto ou a hora.") : { label: `Mudar o story “${story.titulo}”`, args };
}

function pedidoDe(a: Record<string, unknown>): Pedido {
  return {
    pedido: String(a.pedido ?? ""),
    ...(typeof a.texto === "string" ? { frase: a.texto } : {}),
    ...(a.sem_texto === true ? { semTexto: true } : {}),
    ...(typeof a.foto === "string" ? { mediaId: a.foto as Id<"media"> } : {}),
    ...(typeof a.post_id === "string" ? { postId: a.post_id as Id<"posts"> } : {}),
    ...(typeof a.quando === "number" ? { quando: a.quando } : {}),
  };
}

/** Faz o que `describeStory` conferiu. Devolve a resposta ao dono. */
export async function executeStory(ctx: MutationCtx, tenant: Tenant, tool: string, a: Record<string, unknown>, origem: Origem): Promise<string> {
  if (tool === "criar_story") {
    await pedirStory(ctx, tenant, pedidoDe(a), origem);
    return "Estou montando o story. Em um ou dois minutos eu mostro aqui como ficou, e ele só sai com o seu OK.";
  }
  const story = (await ctx.db.get(a.story_id as Id<"stories">))!;
  if (origem.threadId) await ctx.db.patch(origem.threadId, { storyFlow: undefined });
  if (tool === "cancelar_story") return cancelarStory(ctx, story);
  const quando = typeof a.quando === "number" ? a.quando : undefined;
  if (tool === "aprovar_story") return aprovarStory(ctx, tenant, story, { versao: a.versao as number, quando });
  if (story.etapa === "aprovado") exigePublicar(tenant.role);
  // A prévia nova volta para a conversa em que a mudança foi pedida.
  if (origem.threadId) await ctx.db.patch(story._id, origem);
  const fresco = (await ctx.db.get(story._id))!;
  return mudarStory(ctx, tenant, fresco, {
    ...(typeof a.texto === "string" ? { frase: a.texto } : {}),
    ...(a.tirar_complemento === true ? { apoio: "" } : typeof a.complemento === "string" ? { apoio: a.complemento } : {}),
    ...(typeof a.instrucao === "string" ? { instrucao: a.instrucao } : {}),
    ...(a.sem_texto === true ? { semTexto: true } : {}),
    ...(a.foto === "outra" ? { outraFoto: true } : typeof a.foto === "string" ? { mediaId: a.foto as Id<"media"> } : {}),
    ...(a.outro_visual === true ? { outroJeito: true } : {}),
    ...(quando !== undefined ? { quando } : {}),
  });
}

/**
 * "pode", "pode às 18h" logo depois da prévia: vale como o toque no botão, sem passar pela IA. Só se a última mensagem
 * do Ravi foi a prévia. null = a mensagem segue para a conversa.
 */
export const okNaConversa = internalMutation({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }): Promise<string | null> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    if (!msg || !thread?.userId) return null;
    const antes = (await ctx.db.query("chatMessages").withIndex("by_thread", (q) => q.eq("threadId", thread._id)).order("desc").take(8)).filter((m) => m._creationTime < msg._creationTime);
    const ultima = antes.find((m) => m.role === "assistant" && m.status === "ok");
    const pergunta = antes.find((m) => m.role === "user");
    if (!ultima?.story || !pergunta || pergunta._creationTime < ultima._creationTime) return null;
    const ok = okDoStory(pergunta.content);
    const tenant = ok ? await membershipOf(ctx, thread.userId, thread.businessId) : null;
    const story = ok ? await ctx.db.get(ultima.story.id) : null;
    if (!ok || !tenant || !story || story.businessId !== thread.businessId || !visibleToViewer(story.createdByUserId, thread.userId)) return null;
    const quando = quandoDito(ok.quando);
    if ("erro" in quando) return quando.erro;
    try {
      if (ok.soHora) {
        if (quando.quando === undefined || !can(tenant.role, "conteudo_criar")) return null;
        return await mudarStory(ctx, tenant, story, { quando: quando.quando }, ultima.story.versao);
      }
      if (!can(tenant.role, "conteudo_publicar")) return "O seu papel não aprova. Peça a quem aprova os posts para dar o OK neste story.";
      return await aprovarStory(ctx, tenant, story, { versao: ultima.story.versao, quando: quando.quando });
    } catch (error) {
      if (error instanceof ConvexError) return String(error.data);
      throw error;
    }
  },
});

/** Os stories abertos e o que a pessoa tocou em "Quero mudar", para as instruções da conversa. */
export async function storiesNoPrompt(ctx: Ctx, tenant: Tenant, thread: Doc<"chatThreads">): Promise<string> {
  const abertos = (await storiesAbertos(ctx, tenant, thread)).slice(0, 5);
  if (!abertos.length) return "";
  const lista = wrapUntrusted("stories_abertos", abertos.map((s) => ({ story_id: s._id, titulo: s.titulo, texto: s.frase ?? null, linha_menor: s.apoio ?? null, estado: estadoDoStory(s) })));
  const flow = thread.storyFlow && thread.storyFlow.expiresAt > Date.now() ? abertos.find((s) => s._id === thread.storyFlow!.storyId) : undefined;
  return `Stories avulsos que ainda não saíram: ${lista}.${flow ? ` O dono acabou de tocar em "Quero mudar" no story_id ${flow._id}: a mensagem dele agora é, em princípio, a mudança desse story. Chame mudar_story já, só com o que ele pediu. Se for outro assunto, atenda o outro assunto.` : ""}`;
}

// ---------- telas ----------

function exigePublicar(role: Tenant["role"]) {
  if (!can(role, "conteudo_publicar")) throw new ConvexError("Esse story já foi aprovado. Peça a quem aprova os posts para mudar.");
}

export type StoryNaTela = {
  _id: Id<"stories">;
  businessId: Id<"businesses">;
  titulo: string;
  situacao: "montando" | "aprovacao" | "marcado" | "saindo" | "publicado" | "entregue" | "erro";
  frase: string;
  apoio: string;
  doPost: boolean;
  versao: number;
  at: number | null;
  /** Quando sai e por quê, ou o que aconteceu. */
  linha: string;
  imageUrl: string | null;
  videoUrl: string | null;
  createdAt: number;
};

/** A arte (ou o vídeo) de um story, para mostrar ou mandar. */
export async function midiaDoStory(ctx: Pick<QueryCtx, "db" | "storage">, s: Story): Promise<{ kind: "image" | "video"; link: string } | null> {
  if (!s.video) {
    const link = s.image ? await ctx.storage.getUrl(s.image) : null;
    return link ? { kind: "image", link } : null;
  }
  const post = s.postId ? await ctx.db.get(s.postId) : null;
  const media = !post && s.mediaId ? await ctx.db.get(s.mediaId) : null;
  const link = post ? (post.render.status === "pronto" ? post.render.url : null) : media ? await urlDaMidia(ctx, media) : null;
  return link ? { kind: "video", link } : null;
}

async function naTela(ctx: QueryCtx, s: Story, semInstagram: boolean): Promise<StoryNaTela> {
  const p = s.story;
  const situacao =
    s.etapa === "aprovado" ? (p?.status === "publicado" ? "publicado" : p?.status === "publicando" ? "saindo" : "marcado") : s.etapa === "falhou" || s.etapa === "cancelado" ? "erro" : s.etapa;
  const midia = await midiaDoStory(ctx, s);
  return {
    _id: s._id,
    businessId: s.businessId,
    titulo: s.titulo,
    situacao,
    frase: s.frase ?? "",
    apoio: s.apoio ?? "",
    doPost: Boolean(s.postId),
    versao: s.versao,
    at: p?.publishedAt ?? p?.at ?? null,
    linha:
      situacao === "aprovacao"
        ? [s.nota, quandoDaPrevia(s, Date.now(), semInstagram)].filter(Boolean).join(" ")
        : situacao === "marcado"
          ? p?.motivo
            ? `${p.motivo.charAt(0).toUpperCase()}${p.motivo.slice(1)}.`
            : ""
          : situacao === "erro"
            ? (s.erro ?? "").replace(/^./, (c) => c.toUpperCase()).replace(/([^.!?])$/, "$1.")
            : "",
    imageUrl: midia?.kind === "image" ? midia.link : null,
    videoUrl: midia?.kind === "video" ? midia.link : null,
    createdAt: s.createdAt,
  };
}

const NA_TELA_MS = 7 * 24 * 60 * MIN;

/** Os stories avulsos da tela Posts: os abertos e os da última semana. Cancelado some. */
export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }): Promise<StoryNaTela[]> => {
    const rows = await ctx.db.query("stories").withIndex("by_business", (q) => q.eq("businessId", businessId)).order("desc").take(40);
    const visiveis = rows.filter((s) => s.etapa !== "cancelado" && visibleToViewer(s.createdByUserId, ctx.tenant.userId) && (ABERTOS.includes(s.etapa) && s.story?.status !== "publicado" || s.updatedAt > Date.now() - NA_TELA_MS)).slice(0, 24);
    const semInstagram = visiveis.length > 0 && (await needsHandoff(ctx, ctx.tenant.business));
    return Promise.all(visiveis.map((s) => naTela(ctx, s, semInstagram)));
  },
});

const doDono = <S extends Story>(doc: S, userId: Id<"users">): S => {
  if (!visibleToViewer(doc.createdByUserId, userId)) throw new ConvexError("Item não encontrado.");
  return doc;
};

/** Um story, para o cartão na conversa. null = cancelado. */
export const one = docQuery("stories", "storyId")({
  args: {},
  handler: async (ctx): Promise<StoryNaTela | null> => {
    const s = doDono(ctx.doc, ctx.tenant.userId);
    return s.etapa === "cancelado" ? null : naTela(ctx, s, await needsHandoff(ctx, ctx.tenant.business));
  },
});

/** Pedido pela tela Posts. */
export const ask = tenantMutation({
  perm: "conteudo_criar",
  args: { pedido: v.string(), mediaId: v.optional(v.id("media")), postId: v.optional(v.id("posts")) },
  handler: async (ctx, { pedido, mediaId, postId }): Promise<Id<"stories">> => {
    if (!pedido.trim() && !mediaId && !postId) throw new ConvexError("Diga o assunto ou escolha uma foto.");
    return pedirStory(ctx, ctx.tenant, { pedido: pedido.trim() || "story com esta foto", ...(mediaId ? { mediaId } : {}), ...(postId ? { postId } : {}) });
  },
});

export const approve = docMutation("stories", "storyId")({
  perm: "conteudo_publicar",
  args: { versao: v.number(), quando: v.optional(v.number()) },
  handler: async (ctx, { versao, quando }): Promise<string> => aprovarStory(ctx, ctx.tenant, doDono(ctx.doc, ctx.tenant.userId), { versao, quando }),
});

export const change = docMutation("stories", "storyId")({
  perm: "conteudo_criar",
  args: {
    versao: v.number(),
    frase: v.optional(v.string()),
    apoio: v.optional(v.string()),
    semTexto: v.optional(v.boolean()),
    mediaId: v.optional(v.id("media")),
    outraFoto: v.optional(v.boolean()),
    outroJeito: v.optional(v.boolean()),
    quando: v.optional(v.number()),
  },
  handler: async (ctx, { storyId: _, versao, ...m }): Promise<string> => {
    void _;
    const s = doDono(ctx.doc, ctx.tenant.userId);
    // Mexer num story já aprovado tira ele da fila de saída: é de quem publica.
    if (s.etapa === "aprovado") exigePublicar(ctx.tenant.role);
    return mudarStory(ctx, ctx.tenant, s, m, versao);
  },
});

export const cancel = docMutation("stories", "storyId")({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx): Promise<string> => cancelarStory(ctx, doDono(ctx.doc, ctx.tenant.userId)),
});
