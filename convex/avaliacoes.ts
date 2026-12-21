// Tela Avaliações: ligar o Google num toque e responder comentário do Instagram sem sair do Ravi.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { profileTextFor } from "./businesses";
import { contaDaAvaliacao, contaParaTela, responderNoGoogle } from "./googleAvaliacoes";
import { cfg, hasInstagram, hasSecret, instagramCreds, secretFor, type Rows } from "./ingest/credentials";
import { placeDetails, resolvePlaceId } from "./ingest/googlePlaces";
import { fetchJson } from "./ingest/http";
import { expandMapsLink } from "./onboarding";
import { hasFeature } from "./lib/features";
import { giftProblem, giftPromiseIn } from "./lib/giftPromise";
import { publicReplyProblem } from "./lib/guards";
import { graphBase } from "./lib/instagram";
import { mapsLinkOf } from "./lib/mapsLink";
import { placeHintFromMapsUrl, placeMatchesName } from "./lib/onboardingProfile";
import { startReply } from "./lib/reply";
import { can } from "./lib/permissions";
import { googleReviewName, instagramCommentId, isSending } from "./lib/replyTarget";
import { docMutation, tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";
import { corta } from "./lib/text";

const PLACE_ID = /^[\w-]{10,300}$/;

// ---------- De onde vêm ----------

/** Estado do Google e do Instagram para a tela: ligado, nota e erro. Sem chave nem id de conta. */
export const fontes = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const business = ctx.tenant.business;
    const rows: Rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const snaps = await ctx.db
      .query("reputationSnapshots")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(30);
    const runs = await ctx.db
      .query("ingestRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gt("startedAt", Date.now() - 10 * 60_000))
      .collect();
    const buscando = (provider: string) => runs.some((r) => r.provider === provider && r.status === "rodando");
    const nota = snaps.find((s) => s.source === "google");
    const ig = rows.find((r) => r.provider === "instagram");
    const conta = contaParaTela(rows.find((r) => r.provider === "google_business"), business, can(ctx.tenant.role, "integracoes_gerir"));
    return {
      google: {
        /** Login do dono no Google. null: não existe aqui. */
        conta,
        disponivel: hasSecret(rows, "google_places", business),
        ligado: Boolean(cfg(rows, "google_places").placeId ?? business.placeId),
        nome: business.googlePlace?.name ?? business.name,
        endereco: business.googlePlace?.address ?? "",
        nota: nota ? { valor: nota.rating, total: nota.count } : null,
        link: business.googleMapsUrl ?? null,
        buscando: buscando("google_places") || buscando("google_business"),
      },
      instagram: {
        ligado: hasInstagram(rows, business),
        usuario: ig?.config?.igUsername ?? null,
        erro: Boolean(ig?.cipherText && ig.status === "erro"),
        buscando: buscando("instagram"),
      },
    };
  },
});

export type ConectarGoogle =
  | { status: "ok"; nome: string; endereco: string }
  /** Achou, mas o nome não bate com certeza: o dono confirma. */
  | { status: "confira"; placeId: string; nome: string; endereco: string }
  | { status: "nao_achou" }
  | { status: "link_invalido" }
  | { status: "indisponivel" };

/**
 * Um toque: acha o negócio pelo nome e cidade e, se o nome bate, já liga e busca as avaliações (a tela mostra
 * nome e endereço com "Não é o meu"). Com o link do Maps colado, vale o lugar do link.
 */
export const conectarGoogle = tenantAction({
  perm: "integracoes_gerir",
  args: { link: v.optional(v.string()), confirmado: v.optional(v.string()) },
  handler: async (ctx, { businessId, link, confirmado }): Promise<ConectarGoogle> => {
    const business = await ctx.runQuery(internal.businesses.get, { businessId });
    const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
    const key = await secretFor(rows, business, "google_places").catch(() => null);
    if (!key) return { status: "indisponivel" };
    if (confirmado && !PLACE_ID.test(confirmado)) throw new ConvexError("Não deu para ligar esse lugar. Procure de novo.");
    const cleanLink = link?.trim() ? mapsLinkOf(link.trim()) : null;
    const hint = cleanLink ? placeHintFromMapsUrl(await expandMapsLink(cleanLink)) : {};
    if (link?.trim() && !hint.name) return { status: "link_invalido" };
    await ctx.runMutation(internal.onboarding.charge, { businessId, units: 1 });
    const near = hint.near ?? (!hint.name && business.latitude && business.longitude ? { latitude: business.latitude, longitude: business.longitude } : undefined);
    const query = [hint.name ?? business.name, hint.name ? "" : business.neighborhood, business.city].filter(Boolean).join(", ");
    const placeId = confirmado ?? (await resolvePlaceId(key, query, near));
    if (!placeId) return { status: "nao_achou" };
    // Recusado antes ("Não é o meu") só volta se o dono colar o link ou confirmar.
    if (!hint.name && !confirmado && business.rejectedPlaceIds?.includes(placeId)) return { status: "nao_achou" };
    const place = await placeDetails(key, placeId);
    const nome = corta(place.displayName?.text ?? business.name, 160);
    const endereco = corta(place.formattedAddress ?? "", 240);
    if (!confirmado && !placeMatchesName(hint.name ?? business.name, nome)) return { status: "confira", placeId, nome, endereco };
    await ctx.runMutation(internal.avaliacoes.ligarGoogle, {
      businessId,
      placeId,
      nome,
      endereco,
      mapsUrl: (place.googleMapsUri && mapsLinkOf(place.googleMapsUri)) || cleanLink || undefined,
    });
    return { status: "ok", nome, endereco };
  },
});

export const ligarGoogle = internalMutation({
  args: { businessId: v.id("businesses"), placeId: v.string(), nome: v.string(), endereco: v.string(), mapsUrl: v.optional(v.string()) },
  handler: async (ctx, { businessId, placeId, nome, endereco, mapsUrl }) => {
    const business = (await ctx.db.get(businessId))!;
    await ctx.db.patch(businessId, {
      placeId,
      googlePlace: { name: nome, address: endereco },
      ...(mapsUrl ? { googleMapsUrl: mapsUrl } : {}),
      rejectedPlaceIds: business.rejectedPlaceIds?.filter((id) => id !== placeId),
    });
    await ctx.scheduler.runAfter(0, internal.ingest.sync.syncProvider, { businessId, provider: "google_places" });
  },
});

/** "Não é o meu": desliga e tira do Ravi o que veio daquele lugar. A busca não propõe o mesmo de novo. */
export const desligarGoogle = tenantMutation({
  perm: "integracoes_gerir",
  args: {},
  handler: async (ctx, { businessId }): Promise<void> => {
    const business = ctx.tenant.business;
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "google_places"))
      .unique();
    const placeId = row?.config?.placeId ?? business.placeId;
    if (!placeId) return;
    if (row?.config?.placeId) await ctx.db.patch(row._id, { config: { ...row.config, placeId: undefined } });
    await ctx.db.patch(businessId, {
      placeId: undefined,
      googlePlace: undefined,
      googleMapsUrl: undefined,
      rejectedPlaceIds: [...new Set([...(business.rejectedPlaceIds ?? []), placeId])].slice(-40),
    });
    const signals = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const s of signals)
      if (s.source === "google" && !s.competitorId && s.collectedVia && s.collectedVia !== "seed") await ctx.db.delete(s._id);
    const snaps = await ctx.db
      .query("reputationSnapshots")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const s of snaps) if (s.source === "google") await ctx.db.delete(s._id);
    const seo = await ctx.db
      .query("seoChecks")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const s of seo) if (s.scope !== "site") await ctx.db.delete(s._id);
  },
});

// ---------- Responder no Instagram e no Google ----------

/** Publica a resposta no comentário ou na avaliação. Só com o toque do dono, com as mesmas travas de promessa da aprovação. */
export const responder = docMutation(
  "signals",
  "signalId",
)({
  perm: "avaliacoes_responder",
  args: { text: v.string() },
  handler: async (ctx, { text: raw }): Promise<void> => {
    const { doc, tenant } = ctx;
    if (!hasFeature(tenant.business, "avaliacoes")) throw new ConvexError("Responder por aqui ainda não está disponível.");
    if (tenant.business.isDemo) throw new ConvexError("Aqui é só um exemplo: nada é publicado.");
    if (!instagramCommentId(doc) && !(await contaDaAvaliacao(ctx, tenant.business, doc))) throw new ConvexError("Esse comentário só pode ser respondido no próprio site.");
    if (doc.repliedAt) throw new ConvexError("Esse comentário já foi respondido.");
    if (isSending(doc, Date.now())) throw new ConvexError("A resposta já está indo. Espere um instante.");
    const text = corta(raw.trim(), 1200);
    if (!text) throw new ConvexError("Escreva a resposta antes de enviar.");
    const profile = await profileTextFor(ctx.db, doc.businessId);
    const gift = giftPromiseIn(text, profile);
    const problem = publicReplyProblem(text, profile) ?? (gift ? giftProblem(gift) : null);
    if (problem) throw new ConvexError(`${problem.charAt(0).toUpperCase()}${problem.slice(1)}.`);
    await startReply(ctx, doc, text, tenant.userId);
  },
});

export const paraEnviar = internalQuery({
  args: { signalId: v.id("signals") },
  handler: async (ctx, { signalId }): Promise<{ signal: Doc<"signals">; business: Doc<"businesses"> } | null> => {
    const signal = await ctx.db.get(signalId);
    const business = signal && (await ctx.db.get(signal.businessId));
    if (!signal || !business || business.isDemo || signal.repliedAt || !signal.replySendingAt || !signal.replyDraft) return null;
    return hasFeature(business, "avaliacoes") ? { signal, business } : null;
  },
});

const FALHOU = "O Instagram não deixou responder agora. Tente de novo ou responda direto lá.";
const FALHOU_GOOGLE = "Não consegui publicar no Google agora. Tente de novo.";

/** Uma tentativa só, sem repetir sozinha: resposta em dobro em público é pior que pedir outro toque. */
export const enviarResposta = internalAction({
  args: { signalId: v.id("signals"), auto: v.boolean() },
  handler: async (ctx, { signalId, auto }): Promise<void> => {
    const found = await ctx.runQuery(internal.avaliacoes.paraEnviar, { signalId });
    if (found && googleReviewName(found.signal)) {
      const r = await responderNoGoogle(ctx, found.business, found.signal);
      return void (await ctx.runMutation(internal.avaliacoes.fimDaResposta, { signalId, auto: auto && !r.aviso, ...r }));
    }
    const commentId = found && instagramCommentId(found.signal);
    if (!found || !commentId) return void (await ctx.runMutation(internal.avaliacoes.fimDaResposta, { signalId, auto, error: FALHOU }));
    let error: string | undefined;
    let already = false;
    try {
      const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId: found.business._id });
      const creds = await instagramCreds(rows, found.business);
      if (!creds) throw new Error("Instagram desconectado");
      const base = `${graphBase(creds.token)}/${commentId}`;
      const own = cfg(rows, "instagram").igUsername?.replace(/^@/, "").toLowerCase();
      // O dono pode ter respondido lá, ou uma tentativa anterior pode ter chegado sem confirmar.
      const seen = await fetchJson<{ replies?: { data?: Array<{ username?: string }> } }>(
        `${base}?${new URLSearchParams({ fields: "replies.limit(50){username}", access_token: creds.token })}`,
        {},
        15000,
        "Instagram (comentário)",
      );
      already = Boolean(own) && (seen.replies?.data ?? []).some((r) => r.username?.toLowerCase() === own);
      if (!already)
        await fetchJson(
          `${base}/replies`,
          { method: "POST", body: new URLSearchParams({ message: found.signal.replyDraft!, access_token: creds.token }) },
          20000,
          "Instagram (resposta)",
        );
    } catch (e) {
      console.error("avaliacoes.enviarResposta", corta((e as Error).message, 200));
      error = FALHOU;
    }
    await ctx.runMutation(internal.avaliacoes.fimDaResposta, { signalId, auto: auto && !already, error });
  },
});

export const fimDaResposta = internalMutation({
  args: { signalId: v.id("signals"), auto: v.boolean(), error: v.optional(v.string()), aviso: v.optional(v.string()) },
  handler: async (ctx, { signalId, auto, error, aviso }) => {
    const s = await ctx.db.get(signalId);
    if (!s || s.repliedAt) return;
    const google = s.source === "google";
    // No Google volta a ser rascunho: o dono pode enviar de novo ou copiar e colar, com o mesmo texto.
    if (error)
      return ctx.db.patch(signalId, {
        replySendingAt: undefined,
        replyError: google && error === FALHOU ? FALHOU_GOOGLE : error,
        ...(google ? { replyStatus: "rascunho" as const, approvedAt: undefined, approvedBy: undefined, approvalBatchId: undefined } : {}),
      });
    await ctx.db.patch(signalId, { replySendingAt: undefined, replyError: aviso, replyRejected: undefined, repliedAt: Date.now() });
    if (auto)
      await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, {
        businessId: s.businessId,
        kind: "auto",
        text: `✅ Respondi um elogio no ${google ? "Google" : "Instagram"}.\nCliente: “${corta(s.text, 120)}”\nResposta: “${corta(s.replyDraft ?? "", 160)}”`,
      });
  },
});
