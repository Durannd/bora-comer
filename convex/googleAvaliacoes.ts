// Entrar com o Google: o dono autoriza uma vez, e o Ravi lê todas as avaliações e publica a resposta que ele aprovou.
// Mesma segurança do Instagram (convex/oauth): state de uso único, retorno sem identidade que só guarda o código
// cifrado, e a conexão terminada no site com a sessão de quem começou. Desligado sem a flag ou sem as chaves do servidor.
import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { httpAction, internalAction, internalMutation, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { resolveForSignal } from "./alerts";
import type { Rows } from "./ingest/credentials";
import { cipherContext, googleContaLiberada, oauthRedirectBase } from "./integrations";
import { decryptSecret, encryptSecret, last4 } from "./lib/crypto";
import { GoogleErro, googleApp, lerPagina, lerResposta, listarLocais, LOCAIS_MAX, publicarResposta, renovarAcesso, revogarAcesso, trocarCodigo, urlDeLogin, type AvaliacaoGoogle, type LocalGoogle } from "./lib/googlePerfil";
import { GOOGLE_CONTA_VIA, normalizeGoogleConta, type ReputationReading } from "./lib/ingest";
import { mapsLinkOf } from "./lib/mapsLink";
import { googleReviewName, isSending } from "./lib/replyTarget";
import { authedAction, tenantAction, tenantMutation } from "./lib/tenancy";
import { corta } from "./lib/text";
import { appSiteBase, INSTAGRAM_STATE_TTL_MS, missingSiteResponse, randomState, redirectToApp } from "./oauth";
import { googleLocalValidator } from "./tables/oauth";

const CALLBACK_PATH = "/oauth/google/callback";
const PROVIDER = "google_business" as const;
const DIA = 86400000;
/** O Google só deixa guardar o conteúdo por 30 dias: relê tudo antes disso, e o que não foi relido sai. */
const RELER_MS = 25 * DIA;
const GUARDAR_MS = 29 * DIA;
/** 2.000 avaliações por leitura. */
const PAGINAS_MAX = 40;
const LOTE = 200;

export const GOOGLE_RECONECTAR = "O Google pediu para você entrar de novo.";

type Business = Doc<"businesses">;
type Linha = Doc<"integrations">;
type DbCtx = QueryCtx | MutationCtx;

// ---------- A conta ligada ----------

export const linhaDoGoogle = (ctx: DbCtx, businessId: Id<"businesses">) =>
  ctx.db
    .query("integrations")
    .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", PROVIDER))
    .unique();

/** Conta pronta para ler e responder: liberada, com negócio escolhido e sem pedir login de novo. */
export function contaPronta(row: Linha | null | undefined, business: Business) {
  const conta = row?.googleConta;
  if (!row?.cipherText || !conta?.local || row.lastError === GOOGLE_RECONECTAR || !googleContaLiberada(business)) return null;
  return { ...conta, local: conta.local };
}
export const contaGoogle = (rows: Rows, business: Business) => contaPronta(rows.find((r) => r.provider === PROVIDER), business);

/** A conta que publica a resposta desta avaliação, ou null (de outro local, outra fonte ou sem conta). */
export async function contaDaAvaliacao(ctx: DbCtx, business: Business, signal: Doc<"signals">) {
  const nome = googleReviewName(signal);
  const conta = nome ? contaPronta(await linhaDoGoogle(ctx, business._id), business) : null;
  return conta && nome!.startsWith(`${conta.local.local}/`) ? conta : null;
}

/** O que a tela vê da conta. null = não existe aqui, e a tela fica como sempre foi. */
export function contaParaTela(row: Linha | undefined, business: Business, podeLigar: boolean) {
  if (!googleContaLiberada(business)) return null;
  const conta = row?.cipherText ? row.googleConta : undefined;
  const estado = !conta ? ("fora" as const) : row!.lastError === GOOGLE_RECONECTAR ? ("reconectar" as const) : conta.local ? ("ligada" as const) : ("escolher" as const);
  return {
    estado,
    nome: conta?.local?.nome ?? null,
    endereco: conta?.local?.endereco ?? "",
    locais: podeLigar && estado === "escolher" ? (conta?.locais ?? []).map(({ local, nome, endereco }) => ({ local, nome, endereco })) : [],
    sozinho: Boolean(conta?.sozinhoDesde),
    falhou: estado === "ligada" && Boolean(row!.lastError),
  };
}

// ---------- Login ----------

export const iniciar = tenantAction({
  perm: "integracoes_gerir",
  args: {},
  handler: async (ctx, { businessId }): Promise<{ authorizationUrl: string }> => {
    const app = googleApp();
    if (!app || !googleContaLiberada(ctx.tenant.business)) throw new ConvexError("Entrar com o Google ainda não está disponível.");
    const state = randomState();
    await ctx.runMutation(internal.oauth.createInstagramState, {
      provider: PROVIDER,
      state,
      businessId,
      userId: ctx.tenant.userId,
      expiresAt: Date.now() + INSTAGRAM_STATE_TTL_MS,
    });
    return { authorizationUrl: urlDeLogin(app.clientId, `${oauthRedirectBase()}${CALLBACK_PATH}`, state) };
  },
});

/** Códigos curtos e fixos: nada do que o Google escreve volta na URL. */
export type GoogleLoginErro = "nao_reconhecido" | "demorou" | "recusado" | "outra_pessoa" | "permissao" | "sem_negocio" | "indisponivel" | "falhou";
const voltar = (erro: GoogleLoginErro) => redirectToApp(`/escuta?google=${erro}`);

/** GET /oauth/google/callback: sem identidade, então não conecta nada. Guarda o código cifrado e devolve ao site. */
export const googleCallbackHttp = httpAction(async (ctx, req) => {
  if (!appSiteBase()) return missingSiteResponse();
  const url = new URL(req.url);
  const state = corta(url.searchParams.get("state") ?? "", 200);
  if (!/^[0-9a-f]{64}$/.test(state)) return voltar("nao_reconhecido");
  const code = corta(url.searchParams.get("code") ?? "", 2048);
  if (url.searchParams.get("error") || !code) {
    const usado = await ctx.runMutation(internal.oauth.consumeInstagramState, { state, provider: PROVIDER });
    if (!usado.ok) return voltar(usado.reason === "expired" ? "demorou" : "nao_reconhecido");
    return voltar(url.searchParams.get("error") ? "recusado" : "falhou");
  }
  if (!process.env.INTEGRATIONS_KEY) return voltar("indisponivel");
  const ticket = randomState();
  const sealedCode = await encryptSecret(code, process.env.INTEGRATIONS_KEY, `oauth:${ticket}`);
  const guardado = await ctx.runMutation(internal.oauth.parkInstagramCode, { state, ticket, sealedCode, provider: PROVIDER });
  if (!guardado.ok) return voltar(guardado.reason === "expired" ? "demorou" : "nao_reconhecido");
  return redirectToApp(`/conectar/google#${ticket}`);
});

const ERRO_DO_BILHETE = { ig_state: "nao_reconhecido", ig_expired: "demorou", ig_outra_pessoa: "outra_pessoa" } as const;

/** Termina a conexão. Só vale para quem começou, com a sessão dele e ainda com permissão no negócio. */
export const terminar = authedAction({
  args: { ticket: v.string() },
  handler: async (ctx, { ticket }): Promise<{ ok: true } | { ok: false; erro: GoogleLoginErro }> => {
    const taken = await ctx.runMutation(internal.oauth.takeInstagramTicket, { ticket: corta(ticket, 200), userId: ctx.userId, provider: PROVIDER });
    if (!taken.ok) return { ok: false, erro: ERRO_DO_BILHETE[taken.reason] };
    const { businessId, sealedCode } = taken.row;
    const { business } = await ctx.runQuery(internal.tenancy.check, { businessId, perm: "integracoes_gerir" });
    if (!googleContaLiberada(business)) return { ok: false, erro: "indisponivel" };
    let login: { acesso: string; renovacao: string };
    try {
      const code = await decryptSecret(sealedCode!, process.env.INTEGRATIONS_KEY, `oauth:${ticket}`);
      login = await trocarCodigo(code, `${oauthRedirectBase()}${CALLBACK_PATH}`);
    } catch (e) {
      return { ok: false, erro: e instanceof GoogleErro && e.tipo === "sem_permissao" ? "permissao" : "falhou" };
    }
    try {
      const locais = await listarLocais(login.acesso);
      if (!locais.length) {
        await revogarAcesso(login.renovacao).catch(() => {});
        return { ok: false, erro: "sem_negocio" };
      }
      const sealed = await encryptSecret(login.renovacao, process.env.INTEGRATIONS_KEY, cipherContext(businessId, PROVIDER));
      await ctx.runMutation(internal.googleAvaliacoes.guardar, { businessId, userId: ctx.userId, sealed: { ...sealed, last4: last4(login.renovacao) }, locais });
      return { ok: true };
    } catch (e) {
      console.error("googleAvaliacoes.terminar", e instanceof GoogleErro ? e.message : "falha ao guardar");
      // 403 ou cota zero: o projeto do Google ainda não foi liberado, ou a API não foi ligada nele.
      return { ok: false, erro: e instanceof GoogleErro && (e.tipo === "sem_permissao" || e.tipo === "limite") ? "indisponivel" : "falhou" };
    }
  },
});

/** Grava a conta. Um negócio só: já liga. O mesmo de antes: continua nele, com a autorização que já tinha. */
export const guardar = internalMutation({
  args: {
    businessId: v.id("businesses"),
    userId: v.id("users"),
    sealed: v.object({ cipherText: v.string(), iv: v.string(), last4: v.string() }),
    locais: v.array(googleLocalValidator),
  },
  handler: async (ctx, { businessId, userId, sealed, locais }) => {
    const row = await linhaDoGoogle(ctx, businessId);
    const antes = row?.googleConta;
    const mesmo = locais.find((l) => l.local === antes?.local?.local);
    const now = Date.now();
    const base = { ...sealed, status: "pendente" as const, lastError: undefined, updatedAt: now };
    if (!mesmo && antes?.local) await apagarDaConta(ctx, businessId);
    const googleConta = mesmo
      ? { ...antes!, local: mesmo, locais: undefined, connectedBy: userId }
      : { connectedBy: userId, connectedAt: now, locais: locais.slice(0, LOCAIS_MAX) };
    if (row) await ctx.db.patch(row._id, { ...base, googleConta });
    else await ctx.db.insert("integrations", { businessId, provider: PROVIDER, ...base, googleConta });
    if (mesmo || locais.length === 1) await ligarLocal(ctx, (await linhaDoGoogle(ctx, businessId))!, mesmo ?? locais[0]);
  },
});

async function ligarLocal(ctx: MutationCtx, row: Linha, local: LocalGoogle) {
  const { businessId } = row;
  await ctx.db.patch(row._id, { googleConta: { ...row.googleConta!, local, locais: undefined }, updatedAt: Date.now() });
  // A ficha pública (nota, link) passa a ser a deste local.
  if (local.placeId) {
    const business = (await ctx.db.get(businessId))!;
    const mapsUrl = local.mapsUrl && mapsLinkOf(local.mapsUrl);
    await ctx.db.patch(businessId, {
      placeId: local.placeId,
      googlePlace: { name: local.nome, address: local.endereco },
      ...(mapsUrl ? { googleMapsUrl: mapsUrl } : {}),
      rejectedPlaceIds: business.rejectedPlaceIds?.filter((id) => id !== local.placeId),
    });
    const places = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "google_places"))
      .unique();
    if (places?.config?.placeId) await ctx.db.patch(places._id, { config: { ...places.config, placeId: local.placeId } });
  }
  await ctx.scheduler.runAfter(0, internal.ingest.sync.syncProvider, { businessId, provider: PROVIDER });
}

/** Vários negócios na mesma conta: o dono toca no dele. Só vale um da lista que o Google devolveu. */
export const escolherLocal = tenantMutation({
  perm: "integracoes_gerir",
  args: { local: v.string() },
  handler: async (ctx, { businessId, local }): Promise<void> => {
    const row = googleContaLiberada(ctx.tenant.business) ? await linhaDoGoogle(ctx, businessId) : null;
    const escolhido = row?.googleConta?.locais?.find((l) => l.local === local);
    if (!row || !escolhido) throw new ConvexError("Não achei esse negócio na sua conta. Entre com o Google de novo.");
    await ligarLocal(ctx, row, escolhido);
  },
});

/** O dono autoriza (ou para) a resposta automática de elogio no Google. Vale junto com a chave geral de elogios. */
export const autorizarSozinho = tenantMutation({
  perm: "integracoes_gerir",
  args: { ligado: v.boolean() },
  handler: async (ctx, { businessId, ligado }): Promise<void> => {
    const row = await linhaDoGoogle(ctx, businessId);
    if (!row?.googleConta || (ligado && !contaPronta(row, ctx.tenant.business))) throw new ConvexError("Entre com o Google primeiro.");
    await ctx.db.patch(row._id, { googleConta: { ...row.googleConta, sozinhoDesde: ligado ? (row.googleConta.sozinhoDesde ?? Date.now()) : undefined } });
  },
});

/** Sai do Google: apaga a chave e o que veio da conta na hora, e pede ao Google para cancelar o acesso. */
export const sair = tenantMutation({
  perm: "integracoes_gerir",
  semPlano: true, // tirar a conta daqui é direito da pessoa, com ou sem plano
  args: {},
  handler: async (ctx, { businessId }): Promise<void> => {
    const row = await linhaDoGoogle(ctx, businessId);
    if (!row) return;
    await ctx.db.delete(row._id);
    await apagarDaConta(ctx, businessId);
    if (row.cipherText && row.iv)
      await ctx.scheduler.runAfter(0, internal.googleAvaliacoes.revogar, { businessId, sealed: { cipherText: row.cipherText, iv: row.iv } });
  },
});

export const revogar = internalAction({
  args: { businessId: v.id("businesses"), sealed: v.object({ cipherText: v.string(), iv: v.string() }) },
  handler: async (_ctx, { businessId, sealed }): Promise<void> => {
    try {
      await revogarAcesso(await decryptSecret(sealed, process.env.INTEGRATIONS_KEY, cipherContext(businessId, PROVIDER)));
    } catch (e) {
      console.error("googleAvaliacoes.revogar", e instanceof GoogleErro ? e.message : "chave não abriu");
    }
  },
});

// ---------- Leitura ----------

const doGoogle = async (ctx: MutationCtx, businessId: Id<"businesses">) =>
  (
    await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect()
  ).filter((s) => s.source === "google" && !s.competitorId);

async function apagarDaConta(ctx: MutationCtx, businessId: Id<"businesses">) {
  for (const s of await doGoogle(ctx, businessId)) if (googleReviewName(s)) await ctx.db.delete(s._id);
}

const itemValidator = v.object({
  externalId: v.string(),
  author: v.string(),
  rating: v.optional(v.number()),
  text: v.string(),
  url: v.optional(v.string()),
  date: v.number(),
  resposta: v.optional(v.object({ texto: v.string(), quando: v.number(), recusada: v.boolean() })),
});
export type ItemDaConta = Infer<typeof itemValidator>;

const RECUSADA = "O Google não aceitou essa resposta. Mude o texto e envie de novo.";
/** Já respondida, ou nota boa sem texto: não precisa de leitura da IA. Nota ruim sem texto precisa (gera o aviso). */
const pelaNota = (i: ItemDaConta) =>
  (i.resposta && !i.resposta.recusada) || (!i.text && (i.rating ?? 0) >= 3)
    ? { analyzed: true, themes: [], sentiment: (i.rating ?? 3) >= 4 ? ("positivo" as const) : i.rating === 3 || !i.rating ? ("neutro" as const) : ("negativo" as const) }
    : { analyzed: false };

/** Grava só o que é novo ou mudou. A que já tinha vindo pela busca pública vira a mesma linha, sem repetir. */
export const gravar = internalMutation({
  args: { businessId: v.id("businesses"), local: v.string(), itens: v.array(itemValidator) },
  handler: async (ctx, { businessId, local, itens }): Promise<number> => {
    // O dono saiu ou trocou de negócio no meio da leitura: não grava mais nada daquele.
    const conta = (await linhaDoGoogle(ctx, businessId))?.googleConta;
    if (conta?.local?.local !== local) return 0;
    const now = Date.now();
    let novas = 0;
    for (const item of itens) {
      const { resposta, ...dados } = item;
      const conhecida = await ctx.db
        .query("signals")
        .withIndex("by_business_external", (q) => q.eq("businessId", businessId).eq("externalId", item.externalId))
        .first();
      const publica =
        conhecida || !item.text
          ? undefined
          : (
              await ctx.db
                .query("signals")
                .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("date", item.date - DIA).lte("date", item.date + DIA))
                .collect()
            ).find((s) => s.source === "google" && !s.competitorId && !googleReviewName(s) && s.text === item.text);
      const s = conhecida ?? publica;
      const respondida = resposta && !resposta.recusada ? { replyDraft: corta(resposta.texto, 1200), replyStatus: "aprovada" as const, repliedAt: resposta.quando } : null;
      const recusada = resposta?.recusada ? { replyStatus: "rascunho" as const, replyError: RECUSADA, replyRejected: true, repliedAt: undefined } : null;
      if (!s) {
        await ctx.db.insert("signals", {
          businessId,
          source: "google",
          kind: "review",
          collectedVia: GOOGLE_CONTA_VIA,
          ...dados,
          ...pelaNota(item),
          // Só o que chegou depois de ligar pode avisar ou ser respondido sozinho: nunca o histórico.
          alertEligible: Boolean(conta.lidaAt) && item.date >= conta.connectedAt - DIA,
          ...(respondida ?? (recusada && { ...recusada, replyDraft: corta(resposta!.texto, 1200) })),
        });
        novas += 1;
        continue;
      }
      if (isSending(s, now)) continue;
      const patch: Partial<Doc<"signals">> = publica ? { ...dados, collectedVia: GOOGLE_CONTA_VIA } : {};
      if (s.text !== item.text || s.rating !== item.rating) Object.assign(patch, { text: item.text, rating: item.rating }, pelaNota(item));
      if (respondida && (!s.repliedAt || s.replyDraft !== respondida.replyDraft)) {
        Object.assign(patch, respondida, { replyError: undefined, replyRejected: undefined, replySendingAt: undefined });
        // O texto do dono que não foi publicado continua guardado.
        if (s.replyDraft && s.replyDraft !== respondida.replyDraft) patch.prevReply = { draft: s.replyDraft, status: s.replyStatus };
        await resolveForSignal(ctx, businessId, s._id, undefined);
      }
      // Recusa antiga, de antes da última resposta enviada, não conta.
      if (recusada && !s.replyRejected && resposta!.quando > (s.repliedAt ?? 0) - 10 * 60_000)
        Object.assign(patch, recusada, { replyDraft: s.replyDraft ?? corta(resposta!.texto, 1200) });
      if (Object.keys(patch).length) await ctx.db.patch(s._id, patch);
    }
    return novas;
  },
});

/** Fim da leitura completa: sai o que o Google não mostra mais e, se coube tudo, as cópias da busca pública. */
export const fecharLeitura = internalMutation({
  args: { businessId: v.id("businesses"), local: v.string(), vistas: v.array(v.string()), acabou: v.boolean() },
  handler: async (ctx, { businessId, local, vistas, acabou }): Promise<void> => {
    const row = await linhaDoGoogle(ctx, businessId);
    if (row?.googleConta?.local?.local !== local) return;
    const now = Date.now();
    const estao = new Set(vistas);
    // Lista vazia pode ser perfil ainda não verificado: não apaga nada por causa dela.
    if (estao.size)
      for (const s of await doGoogle(ctx, businessId)) {
        const daConta = Boolean(googleReviewName(s));
        const sobra = daConta ? !estao.has(s.externalId!) : acabou && s.collectedVia && s.collectedVia !== "seed";
        if (sobra && !isSending(s, now)) await ctx.db.delete(s._id);
      }
    await ctx.db.patch(row._id, { googleConta: { ...row.googleConta, lidaAt: now } });
    await ctx.scheduler.runAfter(GUARDAR_MS, internal.googleAvaliacoes.vencer, { businessId, lidaAt: now });
  },
});

/** 29 dias sem conseguir reler (o acesso caiu, por exemplo): o que veio da conta sai, como o Google exige. */
export const vencer = internalMutation({
  args: { businessId: v.id("businesses"), lidaAt: v.number() },
  handler: async (ctx, { businessId, lidaAt }): Promise<void> => {
    const row = await linhaDoGoogle(ctx, businessId);
    if (!row?.googleConta || row.googleConta.lidaAt !== lidaAt || Date.now() < lidaAt + GUARDAR_MS) return;
    await apagarDaConta(ctx, businessId);
    await ctx.db.patch(row._id, { googleConta: { ...row.googleConta, lidaAt: undefined } });
  },
});

/**
 * Lê a conta e grava. No toque do dono, na primeira vez e a cada 25 dias lê tudo; na coleta automática, só as que
 * mudaram desde a última (o Google manda as mudadas por último primeiro).
 */
export async function lerConta(ctx: ActionCtx, row: Linha, renovacao: string, auto: boolean) {
  const { businessId } = row;
  const { local, lidaAt } = row.googleConta!;
  const acesso = await renovarAcesso(renovacao);
  const completa = !auto || !lidaAt || Date.now() - lidaAt > RELER_MS;
  const desde = (row.lastSyncAt ?? 0) - DIA;
  const itens: AvaliacaoGoogle[] = [];
  let reputation: ReputationReading | null = null;
  let pagina: string | undefined;
  for (let i = 0; i < PAGINAS_MAX; i++) {
    const r = await lerPagina(acesso, local!, pagina);
    if (i === 0 && r.media && r.total) reputation = { source: "google", rating: r.media, count: r.total, scale: 5 };
    itens.push(...r.itens);
    pagina = r.proxima;
    if (!pagina || (!completa && r.itens.some((x) => Date.parse(x.mudou) < desde))) break;
  }
  const sinais = normalizeGoogleConta(itens);
  let inserted = 0;
  for (let i = 0; i < sinais.length; i += LOTE)
    inserted += await ctx.runMutation(internal.googleAvaliacoes.gravar, { businessId, local: local!.local, itens: sinais.slice(i, i + LOTE) });
  if (completa) await ctx.runMutation(internal.googleAvaliacoes.fecharLeitura, { businessId, local: local!.local, vistas: sinais.map((s) => s.externalId), acabou: !pagina });
  return { fetched: itens.length, inserted, reputation };
}

/** O erro que fica na conexão. O de login vira o botão de entrar de novo na tela. */
export const erroDaConta = (e: unknown) => (e instanceof GoogleErro && e.tipo === "reconectar" ? GOOGLE_RECONECTAR : null);

// ---------- Resposta ----------

const junto = (t: string) => t.replace(/\s+/g, " ").trim();

const FALHA: Record<GoogleErro["tipo"], string> = {
  reconectar: "O Google pediu para você entrar de novo. O seu texto continua aqui.",
  sem_permissao: "O Google não deixou a sua conta responder. Confira se você ainda administra esse negócio lá.",
  nao_achou: "Não achei mais essa avaliação no Google. Quem escreveu pode ter apagado.",
  limite: "O Google está ocupado agora. Tente de novo daqui a pouco.",
  recusado: "O Google não aceitou esse texto. Mude e tente de novo.",
  fora: "Não consegui falar com o Google agora. Tente de novo.",
};

/** Publica a resposta aprovada. Confere antes o que já está lá: não repete a nossa nem passa por cima da do dono. */
export async function responderNoGoogle(ctx: ActionCtx, business: Business, signal: Doc<"signals">): Promise<{ error?: string; aviso?: string }> {
  const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId: business._id });
  const conta = contaGoogle(rows, business);
  const nome = googleReviewName(signal);
  if (!conta || !nome?.startsWith(`${conta.local.local}/`)) return { error: FALHA.reconectar };
  try {
    const row = rows.find((r) => r.provider === PROVIDER)!;
    const acesso = await renovarAcesso(await decryptSecret({ cipherText: row.cipherText!, iv: row.iv! }, process.env.INTEGRATIONS_KEY, cipherContext(business._id, PROVIDER)));
    const texto = signal.replyDraft!;
    // A recusada pelo Google é a única que pode ser trocada.
    const la = signal.replyRejected ? null : await lerResposta(acesso, conta.local.conta, nome);
    if (la && junto(la) !== junto(texto)) return { aviso: "Essa avaliação já tinha uma resposta no Google. Não mexi nela, e a sua não foi enviada." };
    if (!la) await publicarResposta(acesso, conta.local.conta, nome, texto);
    return {};
  } catch (e) {
    console.error("googleAvaliacoes.responder", e instanceof GoogleErro ? e.message : "chave não abriu");
    const reconectar = erroDaConta(e);
    if (reconectar) await ctx.runMutation(internal.integrations.markSync, { businessId: business._id, provider: PROVIDER, error: reconectar });
    return { error: FALHA[e instanceof GoogleErro ? e.tipo : "reconectar"] };
  }
}
