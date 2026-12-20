// De qual negócio é cada mensagem, para quem cuida de mais de um pelo mesmo WhatsApp ou Telegram. A regra é
// pura e mora em lib/messaging/negocio; aqui fica o que é do banco: o assunto da conversa, o que espera a
// resposta ("de qual negócio?"), a correção que muda as fotos de negócio e o nome em cada mensagem.
// Candidato é sempre `candidatesFor` (vínculo revalidado a cada passo). Quem tem um negócio só não passa por aqui.
// Negócio da própria pessoa que ainda não está neste Telegram (`porLigar`) só entra na conversa se ela falar dele
// (ou mandar foto sem dono, uma vez), e só é ligado quando ela diz que sim.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { actionsOf, activeThreadFor, threadBusy } from "./copilot";
import { exigeAcesso } from "./lib/acesso";
import { usableMedia } from "./lib/gallery";
import { BUSINESS_NOT_FOUND, libraryMime } from "./lib/messaging/core";
import {
  AGORA_NAO,
  anunciaFotos,
  avisoDeFotos,
  botaoDoLote,
  chaveDoNegocio,
  citados,
  decidirNegocio,
  ehCumprimento,
  ehOutroNegocio,
  ehPedido,
  ehSimOuNao,
  ofertaDeLigar,
  pareceDeOutro,
  perguntaDeFoto,
  perguntaDeNegocio,
  REGRA,
  separarPedidos,
  simOuNao,
  soONome,
  TEXTO,
  type Candidato,
  type MotivoPergunta,
} from "./lib/messaging/negocio";
import type { OutMsg, Provider } from "./lib/messaging/types";
import { can } from "./lib/permissions";
import { linkOwn, ownUnlinked } from "./lib/telegramLinks";
import type { Tenant } from "./lib/tenancy";
import { parseReplyId } from "./lib/whatsapp";
import { insertLibraryMedia } from "./media";
import {
  candidatesFor,
  eventOf,
  getInbound,
  patchInbound,
  patchSession,
  providerOf,
  rowsSince,
  sessionOf,
  slimOf,
  threadScope,
  type InboundRow,
  type Session,
  type Slim,
} from "./messaging";
import { routineFor } from "./routine";

// Aqui, e não de ./messaging: os dois módulos se importam, e validador precisa existir na carga.
const providerValidator = v.union(v.literal("whatsapp"), v.literal("telegram"));

type Canal = { provider: Provider; address: string };

/** Um por negócio (a pessoa pode ter dois acessos no mesmo): vale o da conversa, senão o primeiro. */
function umPorNegocio(candidatos: Tenant[], session: Session | null): Tenant[] {
  const out = new Map<string, Tenant>();
  for (const c of candidatos) if (!out.has(c.businessId) || c.userId === session?.userId) out.set(c.businessId, c);
  return [...out.values()];
}

const opcao = (t: Tenant) => ({ id: t.businessId as string, nome: t.business.name });
const paraRegra = (t: Tenant): Candidato => ({ id: t.businessId, nome: t.business.name, ramo: t.business.niche, podeEnviar: can(t.role, "midia_enviar") });
const texto = (text: string): OutMsg => ({ kind: "text", text });

/** O nome do negócio, só quando este endereço cuida de mais de um (senão null: nada muda nas mensagens). */
export async function nomeSeVarios(ctx: QueryCtx | MutationCtx, provider: Provider, address: string, businessId: Id<"businesses">): Promise<string | null> {
  const todos = umPorNegocio(await candidatesFor(ctx, provider, address), null);
  return todos.length > 1 ? (todos.find((t) => t.businessId === businessId)?.business.name ?? null) : null;
}

// ---------- Negócio dela que ainda não está neste Telegram ----------

/** No WhatsApp não há o que oferecer: o telefone é digitado e ninguém conferiu de quem é. */
const porLigar = async (ctx: MutationCtx, c: Canal): Promise<Tenant[]> => (c.provider === "telegram" ? (await ownUnlinked(ctx, c.address)).map((x) => x.tenant) : []);

/** Ofereceu (ou ela recusou): a foto sem dono não pergunta de novo. */
async function anotarOferta(ctx: MutationCtx, c: Canal, sessionId: Session["_id"], ids: string[], recusou = false): Promise<void> {
  const session = await sessionOf(ctx, c.provider, c.address);
  const novos = (await porLigar(ctx, c)).filter((t) => ids.includes(t.businessId)).map((t) => t.businessId);
  if (!session || !novos.length) return;
  const now = Date.now();
  const resto = (session.oferecidos ?? []).filter((x) => !novos.includes(x.businessId));
  await patchSession(ctx, c.provider, sessionId, { oferecidos: [...novos.map((businessId) => ({ businessId, at: now, ...(recusou ? { recusadoAt: now } : {}) })), ...resto].slice(0, 20) });
}

/** "Agora não": o que esperava por esse negócio é esquecido, e nada vai para outro. */
async function recusar(ctx: MutationCtx, c: Canal, session: Session, lote: string): Promise<OutMsg[]> {
  const lead = await getInbound(ctx, c.provider, lote);
  const ligados = umPorNegocio(await candidatesFor(ctx, c.provider, c.address), session);
  const nomeDe = (id: string | undefined) => ligados.find((t) => t.businessId === id)?.business.name;
  if (!lead) return [texto("Tudo bem.")];
  const rows = (await rowsSince(ctx, c.provider, c.address, lead.at - 10000)).filter((r) => r.lote === lote && r.status === "aguardando");
  if (session.pergunta?.lote === lote) {
    await anotarOferta(ctx, c, session._id, session.pergunta.opcoes, true);
    await patchSession(ctx, c.provider, session._id, { pergunta: undefined });
  }
  const { fotos, videos } = contar(c.provider, rows, false);
  for (const r of rows) await patchInbound(ctx, c.provider, r._id, { status: "processada", payload: undefined });
  // Era só para corrigir fotos já guardadas: elas ficam onde estão.
  const ondeFicou = nomeDe(lead.negocioId);
  if (ondeFicou) return [texto(TEXTO.recusouCorrigir(ondeFicou))];
  const aqui = ligados.length === 1 ? ligados[0].business.name : nomeDe(session.businessId);
  return [texto(rows.length ? TEXTO.recusou(fotos + videos, aqui ?? null) : "Tudo bem.")];
}

/** Ela disse que sim: liga, e o que esperava por esse negócio segue. */
async function ligarESeguir(ctx: MutationCtx, c: Canal, session: Session, id: Id<"businesses">, lote: string): Promise<{ msgs: OutMsg[]; retirar?: string }> {
  const ligou = await linkOwn(ctx, c.address, id);
  const todos = umPorNegocio(await candidatesFor(ctx, c.provider, c.address), session);
  const t = todos.find((x) => x.businessId === id);
  const lead = await getInbound(ctx, c.provider, lote);
  if (!ligou || !t || !lead) return { msgs: [texto(BUSINESS_NOT_FOUND)] };
  const pronto = texto(TEXTO.ligado(t.business.name));
  const esperam: InboundRow[] = [];
  let soNome = false;
  for (const r of (await rowsSince(ctx, c.provider, c.address, lead.at - 10000)).filter((x) => x.lote === lote && x.status === "aguardando" && Date.now() - x.at < REGRA.ESPERA_RESPOSTA_MS)) {
    const dito = ehMidia(c.provider, r) ? "" : (eventOf(c.provider, r).payload.text ?? "");
    // Só o nome ("Sweet"): era para falar dele, não há pedido a fazer.
    if (dito && soONome(dito, citados(dito, [paraRegra(t)]))) {
      soNome = true;
      await patchInbound(ctx, c.provider, r._id, { status: "processada", payload: undefined });
    } else esperam.push(r);
  }
  // As fotos já guardadas em outro negócio eram deste.
  const moveu = lead.negocioId && lead.negocioId !== t.businessId && ehMidiaDoLote(lead) ? await corrigir(ctx, c, session, t, todos, lote) : [];
  if (esperam.length) return { msgs: [pronto, ...moveu, ...(await soltar(ctx, c, session, t, todos, lote, esperam))], retirar: lote };
  await definirAssunto(ctx, c, session, t);
  if (session.pergunta?.lote === lote) await patchSession(ctx, c.provider, session._id, { pergunta: undefined });
  return { msgs: moveu.length ? [pronto, ...moveu] : [texto(`${TEXTO.ligado(t.business.name)} ${soNome ? "Pode pedir." : TEXTO.mandeDeNovo}`)], retirar: lote };
}

/** O conteúdo some depois de processada; o tipo fica. */
const ehMidiaDoLote = (lead: InboundRow) => lead.type !== "text" && lead.type !== "button";

// ---------- Assunto ----------

/** A conversa passa a ser sobre este negócio. `citada`: mudou porque ela citou (e não por escolha). */
async function definirAssunto(ctx: MutationCtx, c: Canal, session: Session, t: Tenant, citada = false): Promise<void> {
  const mudou = session.businessId !== t.businessId;
  await patchSession(ctx, c.provider, session._id, {
    businessId: t.businessId,
    userId: t.userId,
    assuntoAt: Date.now(),
    ...(mudou ? { threadId: undefined } : {}),
    ...(!citada ? { trocaCitadaAt: undefined } : mudou ? { trocaCitadaAt: Date.now() } : {}),
  });
}

/** Aviso que chega sozinho (post pronto, avaliação): responder a ele vale para este negócio. */
export const anotarAviso = internalMutation({
  args: { provider: providerValidator, address: v.string(), businessId: v.id("businesses") },
  handler: async (ctx, { provider, address, businessId }): Promise<void> => {
    const session = await sessionOf(ctx, provider, address);
    if (!session || !(await nomeSeVarios(ctx, provider, address, businessId))) return;
    const outros = (session.avisos ?? []).filter((a) => a.businessId !== businessId);
    await patchSession(ctx, provider, session._id, { avisos: [{ businessId, at: Date.now() }, ...outros].slice(0, 5) });
  },
});

/** Negócio de uma mensagem que nós mandamos (a pessoa respondeu ou tocou nela). */
async function negocioDaMensagem(ctx: QueryCtx | MutationCtx, c: Canal, id: string | undefined): Promise<Id<"businesses"> | null> {
  if (!id) return null;
  if (c.provider === "whatsapp") {
    const row = await ctx.db
      .query("whatsappOutbound")
      .withIndex("by_wamid", (q) => q.eq("wamid", id))
      .first();
    return row?.phone === c.address ? (row.businessId ?? null) : null;
  }
  const row = await ctx.db
    .query("telegramOutbound")
    .withIndex("by_user_message", (q) => q.eq("tgUserId", c.address).eq("messageId", id))
    .first();
  return row?.businessId ?? null;
}

/** Toque num botão nosso: a conversa passa a ser sobre o negócio do cartão. null = não dá para saber (vale o assunto). */
export const assuntoDoBotao = internalMutation({
  args: { provider: providerValidator, address: v.string(), replyId: v.optional(v.string()), mensagem: v.optional(v.string()) },
  handler: async (ctx, { provider, address, replyId, mensagem }): Promise<Slim | null> => {
    const session = await sessionOf(ctx, provider, address);
    if (!session) return null;
    const a = parseReplyId(replyId);
    let dono: Id<"businesses"> | null = null;
    if (a && "postId" in a) {
      const id = ctx.db.normalizeId("posts", a.postId);
      dono = (id && (await ctx.db.get(id))?.businessId) || null;
    } else if (a && "storyId" in a) {
      const id = ctx.db.normalizeId("stories", a.storyId);
      dono = (id && (await ctx.db.get(id))?.businessId) || null;
    } else if (a && "messageId" in a) {
      const id = ctx.db.normalizeId("chatMessages", a.messageId);
      const msg = id ? await ctx.db.get(id) : null;
      dono = (msg && (await ctx.db.get(msg.threadId))?.businessId) || null;
    }
    dono ??= await negocioDaMensagem(ctx, { provider, address }, mensagem);
    const t = dono ? umPorNegocio(await candidatesFor(ctx, provider, address), session).find((x) => x.businessId === dono) : undefined;
    if (!t) return null;
    await definirAssunto(ctx, { provider, address }, session, t, true);
    return slimOf(t);
  },
});

// ---------- O que está esperando ----------

/** Há algo neste negócio esperando um "pode" ou "não"? Só a última mensagem do Ravi conta, como no toque. */
async function esperaResposta(ctx: MutationCtx, c: Canal, t: Tenant, atual: boolean): Promise<boolean> {
  const now = Date.now();
  const thread = await activeThreadFor(ctx, t.businessId, t.userId, now, threadScope(t, c.provider, c.address));
  const last = thread
    ? await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
        .order("desc")
        .first()
    : null;
  if (!last || last.role !== "assistant" || last.status !== "ok") return false;
  if (actionsOf(last).some((a) => !a.outcome)) return true;
  if (last.story) return (await ctx.db.get(last.story.id))?.etapa === "aprovacao";
  const raw = last.editedPostId ?? (last.noticeKey?.endsWith(":ok") ? last.noticeKey.slice(0, -3) : undefined);
  const id = raw ? ctx.db.normalizeId("posts", raw) : null;
  if (id && (await ctx.db.get(id))?.status === "aprovacao") return true;
  // Pergunta que o Ravi acabou de fazer no assunto atual ("Quer que eu faça um post?").
  return atual && now - last.createdAt < REGRA.ASSUNTO_RECENTE_MS && /\?\s*$/.test(last.content.trim());
}

async function fluxoAberto(ctx: MutationCtx, c: Canal, t: Tenant): Promise<boolean> {
  const now = Date.now();
  const thread = await activeThreadFor(ctx, t.businessId, t.userId, now, threadScope(t, c.provider, c.address));
  return [thread?.editFlow, thread?.scheduleFlow, thread?.storyFlow].some((f) => f && f.expiresAt > now);
}

const ehMidia = (provider: Provider, row: InboundRow) => {
  const e = eventOf(provider, row);
  return (e.kind === "image" || e.kind === "video" || e.kind === "other") && Boolean(libraryMime(e));
};
const ehVideo = (provider: Provider, row: InboundRow) => Boolean(libraryMime(eventOf(provider, row))?.startsWith("video/"));

const guardadas = async (ctx: MutationCtx, c: Canal, lote: string, desde: number) =>
  (await rowsSince(ctx, c.provider, c.address, desde)).filter((r) => r.status === "aguardando" && r.lote === lote);

const contar = (provider: Provider, rows: InboundRow[], pedido: boolean) => {
  const midias = rows.filter((r) => ehMidia(provider, r));
  const videos = midias.filter((r) => ehVideo(provider, r)).length;
  return { pedido, fotos: midias.length - videos, videos };
};

/** O que passou do prazo não fica guardado. */
async function esquecerVencidas(ctx: MutationCtx, c: Canal): Promise<void> {
  const now = Date.now();
  for (const r of await rowsSince(ctx, c.provider, c.address, now - 7 * 24 * 3600000))
    if (r.status === "aguardando" && now - r.at > REGRA.ESPERA_RESPOSTA_MS) await patchInbound(ctx, c.provider, r._id, { status: "processada", payload: undefined });
}

/** Libera o que esperava: fotos primeiro, textos logo depois. O outro negócio do mesmo pedido fica com um botão. */
async function soltar(ctx: MutationCtx, c: Canal, session: Session, t: Tenant, todos: Tenant[], lote: string, rows: InboundRow[]): Promise<OutMsg[]> {
  const midias = rows.filter((r) => ehMidia(c.provider, r));
  if (midias.length && !can(t.role, "midia_enviar")) return [texto(TEXTO.semPermissao(t.business.name))];
  const depois: OutMsg[] = [];
  const textos = rows.filter((r) => !midias.includes(r));
  for (const [i, r] of [...midias, ...textos].entries()) {
    let payload = r.payload;
    if (!midias.includes(r)) {
      const partes = separarPedidos(eventOf(c.provider, r).payload.text ?? "", todos.map(paraRegra));
      const minha = partes?.find((p) => p.id === t.businessId);
      if (partes && minha) {
        payload = JSON.stringify({ text: minha.texto });
        for (const p of partes.filter((x) => x !== minha)) {
          const outro = todos.find((x) => x.businessId === p.id)!;
          const id = await guardarParte(ctx, c, `sep:${r._id}:${p.id}`, p.texto);
          depois.push({ kind: "buttons", body: TEXTO.depoisEsse(outro.business.name), buttons: [botaoDoLote(id, opcao(outro))] });
        }
      }
    }
    await patchInbound(ctx, c.provider, r._id, { status: "recebida", payload, negocioId: t.businessId });
    const espera = midias.includes(r) ? 0 : (midias.length ? REGRA.ALBUM_ESPERA_MS : 0) + (i - midias.length) * 300;
    await ctx.scheduler.runAfter(espera, internal.messaging.processInbound, { provider: c.provider, inboundId: r._id });
  }
  await definirAssunto(ctx, c, session, t);
  await patchSession(ctx, c.provider, session._id, {
    ...(session.pergunta?.lote === lote ? { pergunta: undefined } : {}),
    ...(midias.length ? { ultimoLote: { id: lote, at: Date.now(), businessId: t.businessId, ...grupoDe(c.provider, midias[0]) } } : {}),
  });
  return [texto(midias.length ? TEXTO.guardarEm(t.business.name) : TEXTO.agoraEm(t.business.name)), ...depois];
}

async function guardarParte(ctx: MutationCtx, c: Canal, key: string, text: string): Promise<string> {
  const row = { payload: JSON.stringify({ text }), status: "aguardando" as const, at: Date.now() };
  if (c.provider === "whatsapp") {
    const id = await ctx.db.insert("whatsappInbound", { wamid: key, phone: c.address, type: "text", ...row });
    await ctx.db.patch(id, { lote: id });
    return id;
  }
  const id = await ctx.db.insert("telegramInbound", { updateId: key, tgUserId: c.address, kind: "text", ...row });
  await ctx.db.patch(id, { lote: id });
  return id;
}

const grupoDe = (provider: Provider, row: InboundRow): { grupo?: string } => {
  const g = eventOf(provider, row).payload.mediaGroup;
  return g ? { grupo: g } : {};
};

// ---------- A decisão de cada mensagem ----------

export type Rota =
  /** Fica guardada: espera o álbum chegar inteiro ou a resposta dela. */
  | { acao: "guarda"; msgs: OutMsg[]; retirar?: string }
  | { acao: "fim"; msgs: OutMsg[]; retirar?: string }
  | { acao: "segue"; atual: Slim; msgs: OutMsg[]; retirar?: string };

/**
 * Texto, áudio já transcrito (`transcrito`) ou foto de quem cuida de mais de um negócio, antes de qualquer
 * outra coisa. Uma transação só: as fotos de um álbum decidem juntas e a pergunta sai uma vez.
 */
export const rotear = internalMutation({
  args: { provider: providerValidator, inboundId: v.string(), transcrito: v.optional(v.string()) },
  handler: async (ctx, { provider, inboundId, transcrito }): Promise<Rota> => {
    const row = await getInbound(ctx, provider, inboundId);
    if (!row || row.status !== "recebida") return { acao: "guarda", msgs: [] };
    const c: Canal = { provider, address: row.address };
    const session = await sessionOf(ctx, provider, row.address);
    const ligados = umPorNegocio(await candidatesFor(ctx, provider, row.address), session);
    if (!session || !ligados.length) return { acao: "fim", msgs: [] };
    const fora = await porLigar(ctx, c);
    // Os negócios desta decisão: os ligados e, só quando vem ao caso, os dela que ainda não estão aqui.
    let todos = ligados;
    const de = (id: string | null | undefined) => todos.find((t) => t.businessId === id);
    const jaDecidido = de(row.negocioId);
    if (jaDecidido) return { acao: "segue", atual: slimOf(jaDecidido), msgs: [] };

    const now = Date.now();
    const event = eventOf(provider, row);
    const midia = ehMidia(provider, row);
    const perto = (await rowsSince(ctx, provider, row.address, now - 60000)).filter((r) => r._id !== row._id);
    const voltar = async (ms: number): Promise<Rota> => {
      await ctx.scheduler.runAfter(ms, internal.messaging.processInbound, { provider, inboundId: row._id });
      return { acao: "guarda", msgs: [] };
    };
    if (midia && now - row.at < REGRA.ALBUM_ESPERA_MS) return voltar(REGRA.ALBUM_ESPERA_MS - (now - row.at));
    // Texto que veio junto com fotos ("essas são do…"): as fotos decidem antes.
    if (!midia && transcrito === undefined && now - row.at < 2 * REGRA.ALBUM_ESPERA_MS && perto.some((r) => r.status === "recebida" && !r.negocioId && ehMidia(provider, r)))
      return voltar(700);

    let candidatos = [...ligados, ...fora].map(paraRegra);
    const atual = ligados.length === 1 ? ligados[0] : de(session.businessId && todos.find((t) => t.businessId === session.businessId)?.userId === session.userId ? session.businessId : null);
    const legenda = event.payload.caption?.trim() ?? "";
    const grupo = event.payload.mediaGroup;
    const irmas = midia
      ? perto.filter((r) => ehMidia(provider, r) && (grupo ? grupoDe(provider, r).grupo === grupo : !grupoDe(provider, r).grupo && Math.abs(r.at - row.at) < REGRA.ENVIO_JUNTO_MS))
      : [];

    const ditos = midia
      ? citados(legenda, candidatos).length > 0
        ? legenda
        : [legenda, ...irmas.map((r) => eventOf(provider, r).payload.caption ?? ""), ...perto.filter((r) => r.status === "recebida").map((r) => eventOf(provider, r).payload.text ?? "").filter((t) => soONome(t, citados(t, candidatos)))]
            .filter(Boolean)
            .join(". ")
      : (transcrito ?? event.payload.text ?? "");
    const guardar = (lote: string) =>
      patchInbound(ctx, provider, row._id, { status: "aguardando", lote, ...(transcrito !== undefined ? { payload: JSON.stringify({ text: transcrito }), type: "text" } : {}) });

    // A pergunta que já está aberta.
    const held = session.pergunta && now - session.pergunta.desde < REGRA.ESPERA_RESPOSTA_MS ? await guardadas(ctx, c, session.pergunta.lote, session.pergunta.desde - 5000) : [];
    const pendente = held.length ? session.pergunta! : null;
    if (session.pergunta && !pendente) {
      await esquecerVencidas(ctx, c);
      await patchSession(ctx, provider, session._id, { pergunta: undefined });
    }
    // "Quer cuidar do X por aqui também?" não é "de qual negócio?": o que não fala do X segue a vida.
    const oferta = pendente?.motivo === "ligar" ? pendente : null;
    const aberta = oferta ? null : pendente;
    const alvo = oferta && fora.find((t) => t.businessId === oferta.opcoes[0]);
    if (oferta && alvo) {
      const falouDe = [...new Set(citados(ditos, candidatos).flatMap((x) => x.ids))];
      const recente = now - oferta.at < REGRA.TROCA_RECENTE_MS;
      const resposta = midia || !recente ? null : simOuNao(ditos);
      if (resposta || (!midia && recente && ehSimOuNao(ditos))) {
        const outraCoisa = (await Promise.all(ligados.map((t) => esperaResposta(ctx, c, t, t === atual)))).some(Boolean);
        if (resposta && !outraCoisa) {
          const feito = resposta === "sim" ? await ligarESeguir(ctx, c, session, alvo.businessId, oferta.lote) : { msgs: await recusar(ctx, c, session, oferta.lote), retirar: oferta.lote };
          return { acao: "fim", ...feito };
        }
        // Há um post esperando o OK: um "sim" solto podia ser para ele. Só o botão resolve.
        if (outraCoisa) return { acao: "fim", retirar: oferta.lote, msgs: [texto(TEXTO.toque), ofertaDeLigar(oferta.lote, opcao(alvo))] };
      }
      const outroEnvio = Boolean(grupo) && session.ultimoLote?.grupo === grupo;
      const continua = falouDe.length ? falouDe.length === 1 && falouDe[0] === alvo.businessId : recente && !outroEnvio && (midia || !ehCumprimento(ditos));
      if (continua) {
        await guardar(oferta.lote);
        if (now - oferta.at < (midia ? REGRA.REPERGUNTA_MIDIA_MS : REGRA.PERGUNTA_CRUZADA_MS)) return { acao: "guarda", msgs: [] };
        await patchSession(ctx, provider, session._id, { pergunta: { ...oferta, at: now } });
        return { acao: "guarda", retirar: oferta.lote, msgs: [ofertaDeLigar(oferta.lote, opcao(alvo))] };
      }
    }
    if (fora.length) {
      const ja = new Map((session.oferecidos ?? []).map((x) => [x.businessId as string, x]));
      const cits = citados(ditos, candidatos);
      const vemAoCaso = (t: Tenant) => {
        if (aberta?.opcoes.includes(t.businessId)) return true;
        const antes = ja.get(t.businessId);
        if (antes?.recusadoAt && now - antes.recusadoAt < REGRA.RECUSA_VALE_MS) return false;
        if (cits.some((x) => x.ids.includes(t.businessId) && ((x.certo && x.ids.length === 1) || !antes))) return true;
        return ehOutroNegocio(ditos) || (midia && !antes && can(t.role, "midia_enviar"));
      };
      todos = [...ligados, ...fora.filter(vemAoCaso)];
      candidatos = todos.map(paraRegra);
    }
    const semLigar = (t: Tenant) => fora.includes(t);

    // Foto que continua o envio anterior: a mesma decisão, sem outro recado.
    const u = session.ultimoLote;
    const citouNaLegenda = citados(legenda, candidatos).length > 0;
    const doLote = u && de(u.businessId);
    if (midia && doLote && !citouNaLegenda && (grupo ? u.grupo === grupo : !aberta && !u.grupo && !legenda && row.at - u.at < REGRA.ALBUM_JANELA_MS && u.businessId === atual?.businessId)) {
      await patchInbound(ctx, provider, row._id, { negocioId: doLote.businessId, lote: u.id });
      await patchSession(ctx, provider, session._id, { ultimoLote: { ...u, at: now } });
      return can(doLote.role, "midia_enviar") ? { acao: "segue", atual: slimOf(doLote), msgs: [] } : { acao: "fim", msgs: [] };
    }

    // Um negócio só neste Telegram e nada que aponte para outro: segue como sempre foi, sem recado.
    if (todos.length === 1) {
      const t = todos[0];
      await patchInbound(ctx, provider, row._id, { negocioId: t.businessId, ...(midia ? { lote: row._id } : {}) });
      await patchSession(ctx, provider, session._id, {
        businessId: t.businessId,
        userId: t.userId,
        assuntoAt: now,
        trocaCitadaAt: undefined,
        ...(midia ? { ultimoLote: { id: row._id, at: now, businessId: t.businessId, ...(grupo ? { grupo } : {}) } } : {}),
      });
      return { acao: "segue", atual: slimOf(t), msgs: [] };
    }
    const esperando: string[] = [];
    if (!midia && ehSimOuNao(ditos)) for (const t of ligados) if (await esperaResposta(ctx, c, t, t === atual)) esperando.push(t.businessId);
    const d = decidirNegocio({
      agora: now,
      tipo: midia ? "midia" : "texto",
      texto: ditos,
      candidatos,
      atual: atual?.businessId ?? null,
      assuntoAt: session.assuntoAt,
      trocaCitadaAt: session.trocaCitadaAt,
      respondeA: await negocioDaMensagem(ctx, c, event.payload.replyToId),
      perguntaAberta: Boolean(aberta),
      esperando,
      fluxoAberto: !midia && atual ? await fluxoAberto(ctx, c, atual) : false,
      avisos: session.avisos,
      ultimasFotos: u ? { businessId: u.businessId, at: u.at } : null,
    });

    /** Escolheu um negócio que ainda não está aqui: nada é feito até ela dizer que sim. */
    const oferecer = async (t: Tenant, lote: string, desde: number): Promise<Rota> => {
      await guardar(lote);
      await anotarOferta(ctx, c, session._id, [t.businessId]);
      await patchSession(ctx, provider, session._id, { pergunta: { lote, desde, at: now, motivo: "ligar", opcoes: [t.businessId] } });
      return { acao: "guarda", retirar: lote, msgs: [ofertaDeLigar(lote, opcao(t))] };
    };
    const perguntar = (motivo: MotivoPergunta, lote: string, opcoes: Tenant[], rows: InboundRow[], pedido: boolean): OutMsg =>
      perguntaDeNegocio(provider, motivo, lote, opcoes.map(opcao), contar(provider, rows, pedido));

    if (aberta && (d.acao === "junta" || d.acao === "pergunta")) {
      await guardar(aberta.lote);
      if (now - aberta.at < (midia ? REGRA.REPERGUNTA_MIDIA_MS : REGRA.PERGUNTA_CRUZADA_MS)) return { acao: "guarda", msgs: [] };
      const rows = [...held, row];
      const temMidia = rows.some((r) => ehMidia(provider, r));
      const opcoes = aberta.opcoes.flatMap((id) => de(id) ?? []).filter((t) => !temMidia || can(t.role, "midia_enviar"));
      await patchSession(ctx, provider, session._id, { pergunta: { ...aberta, at: now } });
      return { acao: "guarda", retirar: aberta.lote, msgs: [perguntar(aberta.motivo as MotivoPergunta, aberta.lote, opcoes.length > 1 ? opcoes : todos, rows, !midia && ehPedido(ditos))] };
    }

    switch (d.acao) {
      case "junta":
        return { acao: "fim", msgs: [] }; // só existe com pergunta aberta
      case "escolhe": {
        const t = de(d.id)!;
        if (semLigar(t)) return oferecer(t, row._id, row.at);
        const ja = atual === t && now - (session.assuntoAt ?? 0) < REGRA.ASSUNTO_RECENTE_MS;
        await definirAssunto(ctx, c, session, t);
        return { acao: "fim", msgs: [texto(ja ? TEXTO.jaE(t.business.name) : TEXTO.falamosDe(t.business.name))] };
      }
      case "responde": {
        const t = de(d.id)!;
        if (semLigar(t)) return oferecer(t, aberta!.lote, aberta!.desde);
        if (d.resto) await guardar(aberta!.lote);
        const rows = d.resto ? await guardadas(ctx, c, aberta!.lote, aberta!.desde - 5000) : held;
        const msgs = await soltar(ctx, c, session, t, todos, aberta!.lote, rows);
        const soltou = (await getInbound(ctx, provider, held[0]._id))?.status === "recebida";
        return { acao: d.resto ? "guarda" : "fim", msgs, ...(soltou ? { retirar: aberta!.lote } : {}) };
      }
      case "corrige": {
        const t = de(d.id)!;
        if (semLigar(t)) return oferecer(t, u!.id, Math.min(u!.at, row.at));
        const msgs = await corrigir(ctx, c, session, t, todos, u!.id);
        if (!d.resto) return { acao: "fim", msgs, retirar: u!.id };
        await patchInbound(ctx, provider, row._id, { negocioId: t.businessId });
        return { acao: "segue", atual: slimOf(t), msgs, retirar: u!.id };
      }
      case "pergunta": {
        const opcoes = d.opcoes.flatMap((id) => de(id) ?? []);
        if (opcoes.length > 1) {
          await esquecerVencidas(ctx, c);
          await guardar(row._id);
          await patchSession(ctx, provider, session._id, {
            pergunta: { lote: row._id, desde: row.at, at: now, motivo: d.motivo, opcoes: opcoes.map((t) => t.businessId) },
          });
          await anotarOferta(ctx, c, session._id, opcoes.map((t) => t.businessId));
          const juntas = irmas.filter((r) => r.status === "recebida" && !r.negocioId);
          return { acao: "guarda", msgs: [perguntar(d.motivo, row._id, opcoes, [row, ...juntas], !midia && ehPedido(ditos))] };
        }
        break;
      }
      default:
        break;
    }

    // Segue neste negócio (o assunto, o citado ou o único possível).
    const id = d.acao === "pergunta" ? d.opcoes[0] : d.id;
    const t = de(id)!;
    if (semLigar(t)) return oferecer(t, row._id, row.at);
    const troca = t !== atual;
    const disse = d.acao !== "pergunta" && d.porque === "disse";
    const deduzido = d.acao !== "pergunta" && Boolean(d.deduzido);
    if (midia) {
      const lote = { id: row._id, at: now, businessId: t.businessId, ...(grupo ? { grupo } : {}), ...(deduzido ? { deduzido } : {}) };
      await patchInbound(ctx, provider, row._id, { negocioId: t.businessId, lote: row._id });
      await patchSession(ctx, provider, session._id, { ultimoLote: lote });
      if (!can(t.role, "midia_enviar")) return { acao: "fim", msgs: [texto(TEXTO.semPermissao(t.business.name))] };
      await definirAssunto(ctx, c, session, t, !disse);
      const outros = todos.filter((x) => x !== t && can(x.role, "midia_enviar") && !x.business.isDemo);
      if (deduzido) await anotarOferta(ctx, c, session._id, outros.map((x) => x.businessId));
      const msgs = deduzido
        ? [outros.length ? avisoDeFotos(provider, row._id, { nome: t.business.name }, outros.map(opcao)) : texto(TEXTO.guardarEm(t.business.name))]
        : troca || disse
          ? [texto(TEXTO.guardarEm(t.business.name))]
          : [];
      // Sem plano ativo a resposta é outra (e nada é guardado): o recado não promete.
      return { acao: "segue", atual: slimOf(t), msgs: slimOf(t).semAcesso ? [] : msgs };
    }
    await patchInbound(ctx, provider, row._id, { negocioId: t.businessId });
    await definirAssunto(ctx, c, session, t, !anunciaFotos(ditos));
    return { acao: "segue", atual: slimOf(t), msgs: troca && (disse || (d.acao !== "pergunta" && d.porque === "aviso")) ? [texto(TEXTO.agoraEm(t.business.name))] : [] };
  },
});

/** Toque num nome: responde a pergunta, corrige as fotos já guardadas ou, tarde demais, diz como ficou. */
export const responder = internalMutation({
  args: { provider: providerValidator, address: v.string(), loteId: v.string(), chave: v.string() },
  handler: async (ctx, { provider, address, loteId, chave }): Promise<{ msgs: OutMsg[]; retirar?: string }> => {
    const c: Canal = { provider, address };
    const session = await sessionOf(ctx, provider, address);
    const todos = umPorNegocio(await candidatesFor(ctx, provider, address), session);
    const t = todos.find((x) => chaveDoNegocio(x.businessId) === chave);
    const lead = await getInbound(ctx, provider, loteId);
    if (!session || !todos.length || !lead || lead.address !== address) return { msgs: [texto(BUSINESS_NOT_FOUND)] };
    if (chave === AGORA_NAO) return { msgs: await recusar(ctx, c, session, loteId), retirar: loteId };
    if (!t) {
      const novo = (await porLigar(ctx, c)).find((x) => chaveDoNegocio(x.businessId) === chave);
      return novo ? ligarESeguir(ctx, c, session, novo.businessId, loteId) : { msgs: [texto(BUSINESS_NOT_FOUND)] };
    }
    const rows = (await rowsSince(ctx, provider, address, lead.at - 10000)).filter((r) => r.lote === loteId);
    const esperam = rows.filter((r) => r.status === "aguardando" && Date.now() - r.at < REGRA.ESPERA_RESPOSTA_MS);
    if (esperam.length) {
      const msgs = await soltar(ctx, c, session, t, todos, loteId, esperam);
      const soltou = (await getInbound(ctx, provider, esperam[0]._id))?.status === "recebida";
      return { msgs, ...(soltou ? { retirar: loteId } : {}) };
    }
    if (!lead.negocioId) {
      await esquecerVencidas(ctx, c);
      await definirAssunto(ctx, c, session, t);
      return { msgs: [texto(TEXTO.venceu(t.business.name))], retirar: loteId };
    }
    if (lead.type !== "text" && lead.type !== "button") return { msgs: await corrigir(ctx, c, session, t, todos, loteId), retirar: loteId };
    const foi = todos.find((x) => x.businessId === lead.negocioId);
    await definirAssunto(ctx, c, session, t);
    return { msgs: [texto(!foi || foi === t ? TEXTO.jaE(t.business.name) : TEXTO.jaFoi(foi.business.name, t.business.name))], retirar: loteId };
  },
});

// ---------- Correção: as fotos eram de outro negócio ----------

/** Está em algum post, story, item do catálogo ou versão da foto? Então fica onde está. */
async function emUso(ctx: MutationCtx, m: Doc<"media">): Promise<boolean> {
  if (m.usageCount || m.lastUsedAt) return true;
  const cita = (doc: object) => JSON.stringify(doc).includes(m._id);
  const desde = m.createdAt;
  for (const p of await ctx.db.query("posts").withIndex("by_business", (q) => q.eq("businessId", m.businessId)).order("desc").take(200)) if (cita(p)) return true;
  for (const s of await ctx.db.query("stories").withIndex("by_business", (q) => q.eq("businessId", m.businessId)).order("desc").take(100)) if (cita(s)) return true;
  for (const i of await ctx.db.query("catalogItems").withIndex("by_business_updated", (q) => q.eq("businessId", m.businessId).gte("updatedAt", desde)).take(200)) if (i.imageMediaId === m._id) return true;
  const derivadas = await ctx.db.query("media").withIndex("by_business", (q) => q.eq("businessId", m.businessId).gte("createdAt", desde)).take(300);
  return derivadas.some((d) => d.sourceMediaId === m._id);
}

/** Um post sendo feito agora neste negócio pode estar usando a foto. */
async function fazendoPost(ctx: MutationCtx, c: Canal, t: Tenant, desde: number): Promise<boolean> {
  const now = Date.now();
  const thread = await activeThreadFor(ctx, t.businessId, t.userId, now, threadScope(t, c.provider, c.address));
  if (thread && (await threadBusy(ctx, thread._id, now))) return true;
  const jobs = await ctx.db.query("copilotJobs").withIndex("by_business", (q) => q.eq("businessId", t.businessId).gte("createdAt", now - 30 * 60000)).take(50);
  if (jobs.some((j) => j.status === "rodando")) return true;
  const inicio = t.business.postRoutine?.tryAt;
  if (!inicio || inicio < desde || now - inicio > 10 * 60000) return false;
  const posts = await ctx.db.query("posts").withIndex("by_business", (q) => q.eq("businessId", t.businessId)).order("desc").take(5);
  return !posts.some((p) => p.createdAt >= inicio);
}

async function corrigir(ctx: MutationCtx, c: Canal, session: Session, para: Tenant, todos: Tenant[], loteId: string): Promise<OutMsg[]> {
  const nome = para.business.name;
  const lead = await getInbound(ctx, c.provider, loteId);
  if (!lead) return [texto(TEXTO.naoAchei(nome))];
  if (!can(para.role, "midia_enviar")) return [texto(TEXTO.semPermissao(nome))];
  exigeAcesso(para.business);
  const rows = (await rowsSince(ctx, c.provider, c.address, lead.at - 10000)).filter((r) => r.lote === loteId);
  // Ainda baixando: quem grava lê de novo para onde vai.
  const aCaminho = rows.filter((r) => r.status === "recebida" && r.negocioId && r.negocioId !== para.businessId);
  const arquivos: Array<{ m: Doc<"media">; de: Tenant }> = [];
  let aqui = 0;
  for (const t of todos) {
    const media = await ctx.db.query("media").withIndex("by_business", (q) => q.eq("businessId", t.businessId).gte("createdAt", lead.at - 60000)).take(300);
    for (const m of media) {
      if (m.enviada?.lote !== loteId || m.enviada.to !== c.address) continue;
      if (t !== para) {
        arquivos.push({ m, de: t });
        continue;
      }
      aqui++;
      // Era dele mesmo: o post automático que esperava a confirmação pode seguir.
      if (m.enviada.conferencia === "perguntada" && m.enviada.deduzido) await ctx.scheduler.runAfter(0, internal.qualNegocio.rotinaDaFoto, { mediaId: m._id });
      await ctx.db.patch(m._id, { enviada: { ...m.enviada, conferencia: "confirmada" } });
    }
  }
  const de = arquivos[0]?.de ?? todos.find((t) => t.businessId === aCaminho[0]?.negocioId);
  if (!de) {
    await definirAssunto(ctx, c, session, para);
    return [texto(aqui || rows.some((r) => r.status === "recebida") ? TEXTO.jaEsta(nome) : TEXTO.naoAchei(nome))];
  }
  // A demo tem biblioteca e tetos próprios: nada entra nem sai dela por aqui.
  if (para.business.isDemo || de.business.isDemo) return [texto(TEXTO.naoAchei(nome))];
  if (!can(de.role, "midia_enviar")) return [texto(TEXTO.semPermissao(de.business.name))];
  if (arquivos.length && (await fazendoPost(ctx, c, de, lead.at))) return [texto(TEXTO.ocupado(de.business.name))];
  let n = aCaminho.length;
  let ficou = 0;
  for (const r of aCaminho) await patchInbound(ctx, c.provider, r._id, { negocioId: para.businessId });
  for (const { m } of arquivos) {
    if (!m.storageId || m.status === "erro" || (await emUso(ctx, m))) {
      ficou++;
      continue;
    }
    // Nada do que foi lido no outro negócio vai junto: só o arquivo, que é visto de novo aqui.
    await ctx.db.delete(m._id);
    const nova = await insertLibraryMedia(ctx, para, { storageId: m.storageId, filename: m.filename, contentType: m.contentType, durationSec: m.durationSec, origin: { provider: c.provider, to: c.address, ...(m.origin?.withCaption ? { withCaption: true } : {}) } });
    await ctx.db.patch(nova.mediaId, { enviada: { to: c.address, at: Date.now(), ...(nova.duplicate ? {} : { lote: loteId, conferencia: "confirmada" as const }) } });
    n++;
  }
  await definirAssunto(ctx, c, session, para);
  await patchSession(ctx, c.provider, session._id, { ultimoLote: { id: loteId, at: Date.now(), businessId: para.businessId, ...(session.ultimoLote?.id === loteId && session.ultimoLote.grupo ? { grupo: session.ultimoLote.grupo } : {}) } });
  return [texto(TEXTO.moveu(n, nome, ficou, de.business.name))];
}

// ---------- Depois que a foto foi vista ----------

/**
 * A foto foi para o assunto da conversa sem a pessoa dizer de quem era, e o que aparece nela é do ramo de outro
 * negócio dela: pergunta uma vez por envio e segura o post automático. true = perguntou (ou já tinha perguntado).
 */
export async function conferirFoto(ctx: MutationCtx, m: Doc<"media">, para: { provider: Provider; to: string }, rotina: boolean): Promise<boolean> {
  const env = m.enviada;
  if (!env?.lote || !env.deduzido || env.conferencia === "confirmada") return false;
  const todos = umPorNegocio(await candidatesFor(ctx, para.provider, para.to), null).filter((t) => can(t.role, "midia_enviar") && !t.business.isDemo);
  const aqui = todos.find((t) => t.businessId === m.businessId);
  const visto = [m.description, ...(m.tags ?? []), ...(m.dishes ?? [])].filter(Boolean).join(" ");
  const outro = aqui ? todos.find((t) => t.businessId === pareceDeOutro(visto, m.businessId, todos.map(paraRegra))) : undefined;
  if (!aqui || !outro) return false;
  const irmas = await ctx.db.query("media").withIndex("by_business", (q) => q.eq("businessId", m.businessId).gte("createdAt", m.createdAt - 10 * 60000)).take(100);
  const jaPerguntou = irmas.some((x) => x._id !== m._id && x.enviada?.lote === env.lote && x.enviada?.conferencia === "perguntada");
  await ctx.db.patch(m._id, { enviada: { ...env, deduzido: rotina, conferencia: "perguntada" } });
  if (!jaPerguntou)
    await ctx.scheduler.runAfter(0, internal.qualNegocio.mandarPergunta, {
      ...para,
      lote: env.lote,
      outro: opcao(outro),
      aqui: opcao(aqui),
    });
  return true;
}

export const mandarPergunta = internalAction({
  args: { provider: providerValidator, to: v.string(), lote: v.string(), outro: v.object({ id: v.string(), nome: v.string() }), aqui: v.object({ id: v.string(), nome: v.string() }) },
  handler: async (ctx, { provider, to, lote, outro, aqui }): Promise<void> => {
    await providerOf(provider).retire?.(ctx, [lote]);
    await providerOf(provider).send(ctx, to, [perguntaDeFoto(lote, outro, aqui)]);
  },
});

/** O post automático da foto, depois da chance de corrigir (ou da confirmação). */
export const rotinaDaFoto = internalMutation({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }): Promise<void> => {
    const m = await ctx.db.get(mediaId);
    const business = m ? await ctx.db.get(m.businessId) : null;
    if (!m || !business || business.isDemo || m.enviada?.conferencia === "perguntada" || m.kind !== "image" || !usableMedia(m) || (await emUso(ctx, m))) return;
    await routineFor(ctx, business, m._id);
  },
});

// ---------- O nome nas mensagens ----------

export const nomeNoCanal = internalQuery({
  args: { provider: providerValidator, address: v.string(), businessId: v.id("businesses") },
  handler: (ctx, { provider, address, businessId }): Promise<string | null> => nomeSeVarios(ctx, provider, address, businessId),
});
