// Direção de arte do Reel: a IA (ou o padrão, sem IA) escreve a direção, o dono troca com um toque ou com
// uma frase, e o vídeo é refeito no desenho novo. As regras puras ficam em lib/direcao.
//
// Para o copiloto, o WhatsApp e o Telegram:
//   internal.direcao.refazerVideo({ businessId, postId, pedido?, notifyUserId? })
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { corDoPost } from "./lib/arteDoPost";
import { reelBrandOf } from "./lib/brandKit";
import {
  ajustarDirecao,
  direcaoDaIa,
  direcaoPadrao,
  direcaoValida,
  direcaoValidator,
  ESTILO,
  ESTILOS,
  focoDaDemo,
  mudoNaDemo,
  pertoDaDemo,
  lerPedido,
  ordenarEstilos,
  RESPOSTA_IA_GEMINI,
  sementeDe,
  SISTEMA_DIRETOR,
  type Contexto,
  type Direcao,
  type Entrada,
  type Estilo,
} from "./lib/direcao";
import { lerAjustes, temAjuste } from "./lib/movimento";
import { geminiJson, hasGemini, type GeminiPart } from "./lib/gemini";
import { consumeBudget } from "./lib/protect";
import { renderInFlight } from "./lib/render";
import { docAction, docMutation, docQuery, visibleToViewer } from "./lib/tenancy";
import type { RenderRequestResult } from "./render";

const estiloValidator = v.union(...ESTILOS.map((e) => v.literal(e)));
/** O que sai do rascunho, da aprovação ou da agenda ainda pode mudar; publicado ou rejeitado, não. */
const EDITAVEL: Array<Doc<"posts">["status"]> = ["rascunho", "aprovacao", "agendado"];

type Midia = Pick<Doc<"media">, "_id" | "kind" | "description" | "publicPath" | "foco" | "rosto" | "perto" | "cores">;
type Material = { post: Doc<"posts">; business: Doc<"businesses">; midias: Array<Midia | null>; recentes: Estilo[] };

async function material(ctx: Pick<QueryCtx, "db">, postId: Id<"posts">): Promise<Material | null> {
  const post = await ctx.db.get(postId);
  const business = post ? await ctx.db.get(post.businessId) : null;
  if (!post || !business) return null;
  const midias = await Promise.all(
    post.takes.map(async (t): Promise<Midia | null> => {
      const m = await ctx.db.get(t.mediaId);
      if (!m) return null;
      const { _id, kind, description, publicPath, foco, rosto, perto, cores } = m;
      return { _id, kind, description, publicPath, foco, rosto, perto, cores };
    }),
  );
  // Últimos Reels da casa (os na fila também contam): o próximo não repete o estilo deles.
  const ultimos = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
    .order("desc")
    .take(30);
  const recentes = ultimos.filter((p) => p._id !== postId && p.status !== "rejeitado" && p.direcao).map((p) => p.direcao!.estilo as Estilo);
  return { post, business, midias, recentes: recentes.slice(0, 3) };
}

export const carregar = internalQuery({ args: { postId: v.id("posts") }, handler: (ctx, { postId }) => material(ctx, postId) });

/** O que a direção precisa do post; o assunto já medido em cada foto é reaproveitado na troca. */
function entradaDe(m: Material, semente: number, pedido?: string): { base: Omit<Entrada, "estilo" | "motivo" | "por">; contexto: Contexto } {
  const marca = m.post.reelBrand ?? reelBrandOf(m.business.brandKit);
  const medidos = new Map((m.post.direcao?.cenas ?? []).filter((c) => c.midia && c.foco).map((c) => [c.midia!, c.foco!]));
  return {
    base: {
      cenas: m.post.takes.map((t, i) => ({
        midia: t.mediaId,
        video: m.midias[i]?.kind === "video",
        segundos: t.end - t.start,
        texto: t.overlay,
        foco: m.midias[i]?.foco ?? medidos.get(t.mediaId) ?? focoDaDemo(m.midias[i]?.publicPath),
        rosto: m.midias[i]?.rosto ?? undefined,
        perto: m.midias[i]?.perto ?? pertoDaDemo(m.midias[i]?.publicPath),
        // Só se mexe na velocidade de vídeo que se sabe sem som: fala acelerada fica estranha.
        mudo: mudoNaDemo(m.midias[i]?.publicPath),
      })),
      // Sem cor da casa, a cor sai do próprio produto.
      marca: corDoPost(m.business.brandKit, marca.brandColor, m.midias.flatMap((x) => x?.cores ?? [])),
      fonteCasa: marca.brandFonts?.heading,
      semente,
      ritmo: lerPedido(pedido).ritmo,
      pedido,
      gancho: m.post.hook,
      chamada: m.post.cta.text,
    },
    contexto: {
      nicho: m.business.niche,
      objetivo: m.post.formatPlan?.objective,
      texto: [m.post.title, m.post.hook, ...m.post.takes.map((t) => t.overlay), ...m.midias.map((x) => x?.description ?? "")].join(" "),
      temVideo: m.midias.some((x) => x?.kind === "video"),
      recentes: m.recentes,
      pedido,
      semente,
    },
  };
}

/** Grava a direção e ajusta a duração das fotos. Vídeo pronto volta para prévia (menos no agendado, que guarda o atual até o novo ficar pronto). */
async function gravar(ctx: MutationCtx, post: Doc<"posts">, direcao: Direcao): Promise<void> {
  if (!EDITAVEL.includes(post.status)) throw new ConvexError("Esse post já saiu da fila: o vídeo não muda mais.");
  if (!direcaoValida(direcao)) throw new ConvexError("Não consegui montar esse estilo. Tente outro.");
  const midias = await Promise.all(post.takes.map((t) => ctx.db.get(t.mediaId)));
  // Cortes já casados com a batida da música ficam como estão.
  const takes = post.audio.beatSyncedFor
    ? post.takes
    : post.takes.map((t, i) => (midias[i]?.kind === "image" && direcao.cenas[i] ? { ...t, end: Math.round((t.start + direcao.cenas[i].segundos) * 100) / 100 } : t));
  await ctx.db.patch(post._id, {
    direcao,
    takes,
    ...(post.render.status === "pronto" && post.status !== "agendado" ? { render: { status: "preview" as const } } : {}),
  });
}

export const salvar = internalMutation({
  args: { postId: v.id("posts"), direcao: direcaoValidator },
  handler: async (ctx, { postId, direcao }) => {
    const post = await ctx.db.get(postId);
    if (post) await gravar(ctx, post, direcao as Direcao);
  },
});

// ---------- IA ----------

export type DirecaoCriada = { estilo: Estilo; nome: string; motivo: string; por: Direcao["por"] };

/**
 * Cria a direção do post. Com IA, ela lê o que cada foto mostra (a medida já foi feita no envio) e escolhe estilo e
 * cenas; sem IA, com resposta inválida ou fora do tempo, vale a direção padrão do estilo mais indicado.
 */
export const criar = internalAction({
  args: { postId: v.id("posts"), pedido: v.optional(v.string()), evitarAtual: v.optional(v.boolean()), semente: v.optional(v.number()) },
  handler: async (ctx, { postId, pedido: frase, evitarAtual, semente: fixa }): Promise<DirecaoCriada | null> => {
    let m: Material | null = await ctx.runQuery(internal.direcao.carregar, { postId });
    if (!m || m.post.format !== "reel" || !m.post.takes.length) return null;
    // Foto antiga ainda sem medida: mede uma vez e guarda. Daqui em diante a direção é só texto.
    const faltam = m.midias.filter((x) => x?.kind === "image" && !x.foco && !focoDaDemo(x.publicPath)).map((x) => x!._id);
    if (faltam.length) {
      await ctx.runAction(internal.media.medir, { mediaIds: faltam });
      m = (await ctx.runQuery(internal.direcao.carregar, { postId })) as Material;
    }
    const pedido = frase?.replace(/\s+/g, " ").trim().slice(0, 200) || undefined;
    const semente = fixa ?? sementeDe(`${postId}:${pedido ?? ""}:${Date.now()}`);
    const ajustes = lerAjustes(pedido);
    const { base, contexto } = entradaDe(m, semente, pedido);
    const emUso = direcaoValida(m.post.direcao);
    // "Destaca o preço", "transição mais suave": mexe só nisso, no mesmo estilo, sem gastar IA.
    const resto = lerPedido(ajustes.resto);
    if (emUso && temAjuste(ajustes) && !resto.estilo && !resto.fora.length) {
      const { direcao, dito } = ajustarDirecao(emUso, ajustes, { ...base, naMusica: Boolean(m.post.audio.beatSyncedFor) });
      await ctx.runMutation(internal.direcao.salvar, { postId, direcao: { ...direcao, pedido } });
      return { estilo: direcao.estilo, nome: ESTILO[direcao.estilo].nome, motivo: dito, por: "dono" };
    }
    if (ajustes.efeitos) base.efeitos = ajustes.efeitos;
    const lido = lerPedido(pedido);
    const atual = evitarAtual && !lido.estilo ? (m.post.direcao?.estilo as Estilo | undefined) : undefined;
    if (atual) contexto.recentes = [atual, ...(contexto.recentes ?? [])].slice(0, 3);
    // Com pedido do dono, só o que ele recusou sai; sem pedido, o estilo do último post também.
    const fora = [...new Set([...lido.fora, ...(lido.estilo ? [] : (contexto.recentes ?? []).slice(0, 1))])];
    const [indicado] = ordenarEstilos(contexto);
    let direcao: Direcao | undefined;
    if (hasGemini()) {
      try {
        const partes: GeminiPart[] = [
          {
            text: JSON.stringify({
              casa: m.business.name,
              ramo: m.business.niche,
              tom: m.business.tone,
              objetivo: m.post.formatPlan?.objective,
              pedidoDoDono: pedido,
              estiloObrigatorio: lido.estilo,
              naoUsar: fora,
              sugestao: lido.estilo ? undefined : indicado.estilo,
              gancho: m.post.hook,
              chamada: m.post.cta.text,
              cenas: m.post.takes.map((t, i) => ({ cena: i + 1, tipo: m.midias[i]?.kind === "video" ? "video" : "foto", texto: t.overlay, descricao: m.midias[i]?.description })),
            }),
          },
        ];
        let erro = "";
        // A cota da IA é curta: segunda tentativa só quando o dono pediu com as palavras dele.
        for (let vez = 0; vez < (pedido ? 2 : 1) && !direcao; vez++) {
          const bruto = await geminiJson<unknown>({
            system: SISTEMA_DIRETOR,
            parts: erro ? [...partes, { text: erro }] : partes,
            schema: RESPOSTA_IA_GEMINI,
            temperature: 0.7,
            maxOutputTokens: 2000,
            timeoutMs: 25_000,
            retries: 0,
            label: "direcao",
          });
          direcao = direcaoDaIa(bruto, base, { ...(lido.estilo ? { fixo: lido.estilo } : {}), fora });
          erro = `A resposta anterior não serviu. Devolva exatamente ${m.post.takes.length} cenas${lido.estilo ? `, no estilo ${lido.estilo}` : ""}${fora.length ? `, sem usar ${fora.join(" nem ")}` : ""}, só com opções do estilo escolhido.`;
        }
      } catch (error) {
        console.warn("direcao.criar: segue o padrão", corta((error as Error).message, 160));
      }
    }
    direcao ??= direcaoPadrao({ ...base, estilo: indicado.estilo, motivo: indicado.motivo, por: "padrao" });
    // O ajuste veio junto com um estilo ("retrô, com o preço em amarelo"): vale por cima da direção nova.
    const extras = { ...ajustes, ritmo: undefined, efeitos: undefined };
    if (temAjuste(extras)) direcao = { ...ajustarDirecao(direcao, extras, base).direcao, motivo: direcao.motivo, por: direcao.por };
    await ctx.runMutation(internal.direcao.salvar, { postId, direcao });
    return { estilo: direcao.estilo, nome: ESTILO[direcao.estilo].nome, motivo: direcao.motivo, por: direcao.por };
  },
});

// ---------- refazer (copiloto e mensagens) ----------

export type Refeito =
  | { ok: true; estilo: Estilo; nome: string; motivo: string; mensagem: string; render: "fila" | "previa" }
  | { ok: false; mensagem: string };

/**
 * Refaz o vídeo com outra direção de arte. `pedido` é a frase do dono ("mais sofisticado", "igual revista");
 * sem ela, troca para um estilo diferente do atual. `manter` só gera de novo, no mesmo desenho.
 * Não publica nem muda o status do post. Pela tela, quem confere o acesso é quem chama.
 */
export const refazerVideo = internalAction({
  args: {
    businessId: v.id("businesses"),
    postId: v.id("posts"),
    pedido: v.optional(v.string()),
    manter: v.optional(v.boolean()),
    notifyUserId: v.optional(v.id("users")),
    notifyTelegramUserId: v.optional(v.string()),
    notifyLead: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, postId, pedido, manter, ...aviso }): Promise<Refeito> => {
    const m: Material | null = await ctx.runQuery(internal.direcao.carregar, { postId });
    if (!m || m.post.businessId !== businessId) return { ok: false, mensagem: "Não achei esse post." };
    if (m.post.format !== "reel") return { ok: false, mensagem: "Esse post não é um vídeo. Dá para trocar o estilo das imagens em Posts." };
    if (!EDITAVEL.includes(m.post.status)) return { ok: false, mensagem: "Esse post já saiu da fila: o vídeo não muda mais." };
    if (renderInFlight(m.post.serverRender, Date.now())) return { ok: false, mensagem: "O vídeo desse post já está sendo gerado. Espere terminar e peça de novo." };
    const atual = direcaoValida(m.post.direcao);
    const feita: DirecaoCriada | null =
      manter && atual
        ? { estilo: atual.estilo, nome: ESTILO[atual.estilo].nome, motivo: atual.motivo, por: atual.por }
        : await ctx.runAction(internal.direcao.criar, { postId, ...(pedido ? { pedido } : {}), evitarAtual: true });
    if (!feita) return { ok: false, mensagem: "Esse Reel não tem fotos nem vídeos para montar." };
    const r: RenderRequestResult = await ctx.runAction(internal.render.requestRenderForPost, { postId, ...aviso });
    return {
      ok: true,
      estilo: feita.estilo,
      nome: feita.nome,
      motivo: feita.motivo,
      render: r.ok ? "fila" : "previa",
      mensagem: `${feita.motivo} ${r.ok ? "Estou gerando o vídeo; leva alguns minutos." : "O desenho novo já está na prévia em Posts; abra por lá para gerar o vídeo."}`,
    };
  },
});

// ---------- tela ----------

const VISIVEL = "Post não encontrado.";

/** Três estilos para este post, com a direção pronta de cada um (a prévia é a mesma que o toque grava). */
export const opcoes = docQuery("posts", "postId")({
  args: {},
  handler: async (ctx) => {
    if (ctx.doc.format !== "reel" || !visibleToViewer(ctx.doc.createdByUserId, ctx.tenant.userId)) return [];
    const m = await material(ctx, ctx.doc._id);
    if (!m) return [];
    const { base, contexto } = entradaDe(m, sementeDe(ctx.doc._id));
    const atual = direcaoValida(ctx.doc.direcao);
    const ordem = ordenarEstilos(contexto);
    const lista = atual ? [{ estilo: atual.estilo, motivo: atual.motivo }, ...ordem.filter((o) => o.estilo !== atual.estilo)] : ordem;
    return lista.slice(0, 3).map(({ estilo, motivo }) => {
      const emUso = atual?.estilo === estilo;
      return {
        estilo,
        emUso,
        nome: ESTILO[estilo].nome,
        resumo: ESTILO[estilo].resumo,
        motivo,
        direcao: emUso ? atual : direcaoPadrao({ ...base, semente: sementeDe(`${ctx.doc._id}:${estilo}`), estilo, motivo, por: "dono" }),
      };
    });
  },
});

/** Troca com um toque, sem IA e sem custo. No estilo que já está em uso, faz outra versão dele. */
export const trocar = docMutation("posts", "postId")({
  perm: "conteudo_criar",
  args: { estilo: estiloValidator },
  handler: async (ctx, { estilo }) => {
    if (!visibleToViewer(ctx.doc.createdByUserId, ctx.tenant.userId)) throw new ConvexError(VISIVEL);
    if (ctx.doc.format !== "reel") throw new ConvexError("O estilo de vídeo vale só para Reel.");
    if (ctx.doc.status !== "rascunho" && ctx.doc.status !== "aprovacao") throw new ConvexError("Só dá para mudar o estilo antes de aprovar.");
    const m = (await material(ctx, ctx.doc._id))!;
    const repetido = ctx.doc.direcao?.estilo === estilo;
    const semente = sementeDe(repetido ? `${ctx.doc._id}:${estilo}:${ctx.doc.direcao!.semente}` : `${ctx.doc._id}:${estilo}`);
    const { base } = entradaDe(m, semente);
    await gravar(ctx, ctx.doc, direcaoPadrao({ ...base, estilo: estilo as Estilo, motivo: `${ESTILO[estilo as Estilo].nome}: você escolheu.`, por: "dono" }));
  },
});

export const cobrar = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: (ctx, { businessId }) => consumeBudget(ctx, businessId, 1),
});

/** "Peça do seu jeito": a frase do dono entra na direção. */
export const pedir = docAction("posts", "postId")({
  perm: "conteudo_criar",
  args: { pedido: v.string() },
  handler: async (ctx, { pedido }): Promise<DirecaoCriada | null> => {
    if (!visibleToViewer(ctx.doc.createdByUserId, ctx.tenant.userId)) throw new ConvexError(VISIVEL);
    if (ctx.doc.status !== "rascunho" && ctx.doc.status !== "aprovacao") throw new ConvexError("Só dá para mudar o estilo antes de aprovar.");
    if (!pedido.trim()) throw new ConvexError("Escreva como você quer o vídeo.");
    await ctx.runMutation(internal.direcao.cobrar, { businessId: ctx.doc.businessId });
    return ctx.runAction(internal.direcao.criar, { postId: ctx.doc._id, pedido });
  },
});
