// Coleta real e explícita (separada das citações do Theo, que seguem bloqueando Google/iFood/RA).
// Cada fonte roda numa action própria, agendada em paralelo; o escritório 3D mostra a Lia coletando.
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalAction, type ActionCtx } from "../_generated/server";
import { cipherContext, ENV_FALLBACK, type Provider } from "../integrations";
import { decryptSecret } from "../lib/crypto";
import {
  apifyGoogleMapsReputation,
  apifyIfoodReputation,
  apifyReclameAquiReputation,
  normalizeApifyGoogleMaps,
  normalizeApifyIfood,
  normalizeApifyReclameAqui,
  normalizeInstagramComments,
  namesMatch,
  normalizePlaceReviews,
  placeReputation,
  seoChecklist,
  type NormalizedSignal,
  type PageSpeedSummary,
  type ReputationReading,
} from "../lib/ingest";
import { requireAdmin } from "../lib/protect";
import { fetchGoogleMapsReviews } from "./apifyGoogleMaps";
import { fetchIfood } from "./apifyIfood";
import { fetchReclameAqui } from "./apifyReclameAqui";
import { placeDetails, resolvePlaceId } from "./googlePlaces";
import { fetchInstagramComments } from "./instagramComments";
import { fetchPageSpeed } from "./pageSpeed";

export const ingestProviderValidator = v.union(
  v.literal("google_places"),
  v.literal("apify_google_maps"),
  v.literal("apify_reclameaqui"),
  v.literal("apify_ifood"),
  v.literal("instagram"),
);
type IngestProvider = "google_places" | "apify_google_maps" | "apify_reclameaqui" | "apify_ifood" | "instagram";

const LABEL: Record<IngestProvider, string> = {
  google_places: "Google (API oficial)",
  apify_google_maps: "Google Maps (raspagem Apify)",
  apify_reclameaqui: "Reclame Aqui (raspagem Apify)",
  apify_ifood: "iFood (raspagem Apify)",
  instagram: "Instagram (Graph API)",
};
const UNITS: Record<IngestProvider, number> = {
  google_places: 1,
  apify_google_maps: 3,
  apify_reclameaqui: 3,
  apify_ifood: 3,
  instagram: 1,
};
const CREDENTIAL: Record<IngestProvider, Provider> = {
  google_places: "google_places",
  apify_google_maps: "apify",
  apify_reclameaqui: "apify",
  apify_ifood: "apify",
  instagram: "instagram",
};

type Rows = Doc<"integrations">[];
type Business = Doc<"businesses">;

async function secretFor(rows: Rows, business: Business, provider: Provider): Promise<string | null> {
  const row = rows.find((r) => r.provider === provider);
  if (row?.cipherText && row.iv) {
    return decryptSecret({ cipherText: row.cipherText, iv: row.iv }, process.env.INTEGRATIONS_KEY, cipherContext(business.slug, provider));
  }
  const envName = ENV_FALLBACK[provider];
  return (envName && process.env[envName]) || null;
}

const hasSecret = (rows: Rows, provider: Provider) => {
  const envName = ENV_FALLBACK[provider];
  return Boolean(rows.find((r) => r.provider === provider)?.cipherText || (envName && process.env[envName]));
};
const cfg = (rows: Rows, provider: Provider) => rows.find((r) => r.provider === provider)?.config ?? {};

function ifoodUrl(rows: Rows, business: Business): string | undefined {
  const candidate = cfg(rows, "apify").ifoodUrl ?? cfg(rows, "ifood").ifoodUrl ?? business.ctas.ifood;
  return candidate && /ifood\.com\.br\/delivery\//.test(candidate) ? candidate : undefined;
}
const placeIdOf = (rows: Rows, business: Business) => cfg(rows, "google_places").placeId ?? business.placeId;
const igUserIdOf = (rows: Rows) => cfg(rows, "instagram").igUserId ?? process.env.IG_USER_ID;

/** O que falta para cada fonte rodar (null = pronta). */
function missing(provider: IngestProvider, rows: Rows, business: Business): string | null {
  const cred = CREDENTIAL[provider];
  if (!hasSecret(rows, cred)) return cred === "apify" ? "falta o token da Apify" : "falta a chave";
  if (provider === "apify_google_maps" && !placeIdOf(rows, business) && !hasSecret(rows, "google_places"))
    return "falta o Place ID (ou a chave do Google Places para descobrir)";
  if (provider === "apify_reclameaqui" && !cfg(rows, "apify").reclameAquiSlug) return "falta o endereço da empresa no Reclame Aqui";
  if (provider === "apify_ifood" && !ifoodUrl(rows, business)) return "falta o link da loja no iFood";
  if (provider === "instagram" && !igUserIdOf(rows)) return "falta o ID da conta do Instagram";
  return null;
}

/** Google Places já cobre as 5 avaliações + SEO; a raspagem do Maps só entra se houver token Apify. */
const ALL: IngestProvider[] = ["google_places", "apify_google_maps", "apify_reclameaqui", "apify_ifood", "instagram"];

export const runAll = action({
  args: { businessId: v.id("businesses"), adminToken: v.optional(v.string()) },
  handler: async (ctx, { businessId, adminToken }): Promise<{ scheduled: string[]; skipped: Array<{ label: string; reason: string }> }> => {
    requireAdmin(adminToken);
    const { business } = await ctx.runQuery(internal.ingest.store.context, { businessId });
    const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
    const scheduled: string[] = [];
    const skipped: Array<{ label: string; reason: string }> = [];
    for (const provider of ALL) {
      const reason = missing(provider, rows, business);
      if (reason) {
        skipped.push({ label: LABEL[provider], reason });
        continue;
      }
      await ctx.scheduler.runAfter(0, internal.ingest.sync.syncProvider, { businessId, provider });
      scheduled.push(LABEL[provider]);
    }
    if (!scheduled.length) throw new ConvexError("Nenhuma fonte pronta: cole uma chave e os dados da loja em “Conectar fontes”.");
    return { scheduled, skipped };
  },
});

export const runProvider = action({
  args: { businessId: v.id("businesses"), provider: ingestProviderValidator, adminToken: v.optional(v.string()) },
  handler: async (ctx, { businessId, provider, adminToken }): Promise<{ scheduled: string }> => {
    requireAdmin(adminToken);
    const { business } = await ctx.runQuery(internal.ingest.store.context, { businessId });
    const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
    const reason = missing(provider, rows, business);
    if (reason) throw new ConvexError(`${LABEL[provider]}: ${reason}.`);
    await ctx.scheduler.runAfter(0, internal.ingest.sync.syncProvider, { businessId, provider });
    return { scheduled: LABEL[provider] };
  },
});

type Result = { signals: NormalizedSignal[]; reputation: ReputationReading | null; collectedVia: string; fetched: number };

export const syncProvider = internalAction({
  args: { businessId: v.id("businesses"), provider: ingestProviderValidator },
  handler: async (ctx, { businessId, provider }): Promise<{ fetched: number; inserted: number }> => {
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "lia", task: `Coletando ${LABEL[provider]}` });
    const log = (line: string) => ctx.runMutation(internal.runs.log, { runId, line });
    const cred = CREDENTIAL[provider];
    let ingestRunId: Id<"ingestRuns"> | null = null;
    try {
      // Trava contra execução duplicada + orçamento diário (lança erro amigável).
      ingestRunId = await ctx.runMutation(internal.ingest.store.startRun, { businessId, provider, units: UNITS[provider] });
      const { business, competitorRatings } = await ctx.runQuery(internal.ingest.store.context, { businessId });
      const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
      const secret = await secretFor(rows, business, cred);
      if (!secret) throw new Error("Sem chave para esta fonte.");
      const result = await collect(ctx, { provider, secret, rows, business, competitorRatings, log });
      const inserted: number = result.signals.length
        ? await ctx.runMutation(internal.ingest.store.insertSignals, { businessId, items: result.signals })
        : 0;
      if (result.reputation) {
        await ctx.runMutation(internal.ingest.store.snapshot, { businessId, ...result.reputation, collectedVia: result.collectedVia });
      }
      await ctx.runMutation(internal.ingest.store.finishRun, { runId: ingestRunId, status: "ok", fetched: result.fetched, inserted });
      await ctx.runMutation(internal.integrations.markSync, { businessId, provider: cred });
      const detail = `${result.fetched} itens lidos, ${inserted} novos${result.reputation ? ` · nota ${result.reputation.rating.toFixed(1)}` : ""}`;
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail });
      // A Lia classifica e rascunha respostas do que chegou.
      // Uma Lia por vez: se já há uma lendo, ela pega os novos na próxima rodada.
      if (inserted > 0 && !(await ctx.runQuery(internal.ingest.store.liaBusy, { businessId }))) {
        await ctx.scheduler.runAfter(2000, internal.lia.run, { businessId });
      }
      return { fetched: result.fetched, inserted };
    } catch (error) {
      const message = (error as Error).message.slice(0, 300);
      if (ingestRunId) {
        await ctx.runMutation(internal.ingest.store.finishRun, {
          runId: ingestRunId,
          status: "erro",
          fetched: 0,
          inserted: 0,
          error: message,
        });
      }
      await ctx.runMutation(internal.integrations.markSync, { businessId, provider: cred, error: message });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: message });
      return { fetched: 0, inserted: 0 };
    }
  },
});

/**
 * Place ID confiável: o colado pelo dono (ou já verificado) volta direto. O descoberto pela busca
 * volta com `unverified` e só é gravado depois que o nome do perfil bater com o do negócio.
 */
async function ensurePlaceId(
  rows: Rows,
  business: Business,
  placesKey: string | null,
  log: (l: string) => Promise<unknown>,
): Promise<{ placeId: string; unverified: boolean }> {
  const known = placeIdOf(rows, business);
  if (known) return { placeId: known, unverified: false };
  if (!placesKey) throw new Error("Sem Place ID: cole o Place ID ou a chave do Google Places.");
  const query = `${business.name} ${business.neighborhood} ${business.city}`;
  const found = await resolvePlaceId(placesKey, query, { latitude: business.latitude, longitude: business.longitude });
  if (!found) throw new Error(`Não achamos "${query}" no Google Maps. Cole o Place ID em “Conectar fontes”.`);
  await log(`Possível perfil do Google encontrado (${found.slice(0, 8)}…), conferindo o nome`);
  return { placeId: found, unverified: true };
}

/** Aceita o Place ID descoberto só se o nome bater; senão nada é gravado (evita puxar outro restaurante). */
async function confirmPlace(
  ctx: ActionCtx,
  business: Business,
  found: { placeId: string; unverified: boolean },
  displayName: string | undefined,
  address: string | undefined,
): Promise<void> {
  if (!found.unverified) return;
  if (!displayName || !namesMatch(displayName, business.name)) {
    throw new Error(
      `Encontramos “${displayName ?? "sem nome"}”${address ? ` (${address})` : ""}, que não parece ser ${business.name}. Confira e cole o Place ID em “Conectar fontes”.`,
    );
  }
  await ctx.runMutation(internal.ingest.store.setPlaceId, { businessId: business._id, placeId: found.placeId });
}

async function collect(
  ctx: ActionCtx,
  args: {
    provider: IngestProvider;
    secret: string;
    rows: Rows;
    business: Business;
    competitorRatings: number[];
    log: (l: string) => Promise<unknown>;
  },
): Promise<Result> {
  const { provider, secret, rows, business, log } = args;
  switch (provider) {
    case "google_places": {
      const found = await ensurePlaceId(rows, business, secret, log);
      const place = await placeDetails(secret, found.placeId);
      await confirmPlace(ctx, business, found, place.displayName?.text, place.formattedAddress);
      const signals = normalizePlaceReviews(place);
      await log(`Google: nota ${place.rating ?? "?"} (${place.userRatingCount ?? 0} avaliações), ${signals.length} com texto`);
      // Mesmo payload alimenta o SEO local (sem nova cobrança do Places).
      let pageSpeed: PageSpeedSummary | null = null;
      let seoError: string | undefined;
      const psiKey = process.env.PAGESPEED_API_KEY || secret;
      if (place.websiteUri) {
        try {
          pageSpeed = await fetchPageSpeed(place.websiteUri, psiKey);
          await log(`PageSpeed do site: desempenho ${pageSpeed.performance ?? "?"}, SEO ${pageSpeed.seo ?? "?"}`);
        } catch (error) {
          seoError = `PageSpeed indisponível: ${(error as Error).message.slice(0, 160)}`;
          await log(seoError);
        }
      }
      const seo = seoChecklist({ place, competitorRatings: args.competitorRatings, pageSpeed });
      await ctx.runMutation(internal.ingest.store.saveSeo, {
        businessId: business._id,
        score: seo.score,
        items: seo.items,
        website: place.websiteUri,
        pageSpeed: pageSpeed ? { performance: pageSpeed.performance, seo: pageSpeed.seo } : undefined,
        error: seoError,
      });
      await log(`SEO local: perfil ${seo.score}% completo`);
      return { signals, reputation: placeReputation(place), collectedVia: "google_places_api", fetched: place.reviews?.length ?? 0 };
    }
    case "apify_google_maps": {
      const placesKey = await secretFor(rows, business, "google_places").catch(() => null);
      const found = await ensurePlaceId(rows, business, placesKey, log);
      const items = await fetchGoogleMapsReviews(secret, found.placeId, 30);
      const first = items[0] as { title?: string; address?: string } | undefined;
      if (found.unverified && !first) throw new Error("A busca achou um perfil, mas sem avaliações para conferir o nome. Cole o Place ID.");
      await confirmPlace(ctx, business, found, first?.title, first?.address);
      return {
        signals: normalizeApifyGoogleMaps(items),
        reputation: apifyGoogleMapsReputation(items),
        collectedVia: "apify:google-maps",
        fetched: items.length,
      };
    }
    case "apify_reclameaqui": {
      const items = await fetchReclameAqui(secret, cfg(rows, "apify").reclameAquiSlug!, 30);
      return {
        signals: normalizeApifyReclameAqui(items),
        reputation: apifyReclameAquiReputation(items),
        collectedVia: "apify:reclameaqui",
        fetched: items.length,
      };
    }
    case "apify_ifood": {
      const items = await fetchIfood(secret, ifoodUrl(rows, business)!);
      return {
        signals: normalizeApifyIfood(items),
        reputation: apifyIfoodReputation(items),
        collectedVia: "apify:ifood",
        fetched: items.length,
      };
    }
    case "instagram": {
      const payload = await fetchInstagramComments(secret, igUserIdOf(rows)!);
      const signals = normalizeInstagramComments(payload);
      return { signals, reputation: null, collectedVia: "instagram_graph", fetched: signals.length };
    }
  }
}
