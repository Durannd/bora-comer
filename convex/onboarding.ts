// Segundo passo do cadastro (QA N05/N06), todo opcional: achar o negócio no Google (Places, quando há
// chave), horário de funcionamento e ofertas de agora. O horário vira um "fato" da base de conhecimento,
// que é o que a Nina, os posts, o copiloto e a página pública já leem (openingHoursFromFacts).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { secretFor } from "./ingest/credentials";
import { fetchJson } from "./ingest/http";
import { resolvePlaceId } from "./ingest/googlePlaces";
import { listKnowledge } from "./knowledge";
import { mapsLinkOf } from "./lib/mapsLink";
import { formatOpeningHours, normalizeRange, openingHoursFromGoogle, type GooglePeriod } from "./lib/openingHoursText";
import type { OpeningHours } from "./lib/openingHours";
import { consumeBudget } from "./lib/protect";
import { tenantAction, tenantMutation } from "./lib/tenancy";

/** Só o necessário para pré-preencher (sem avaliações: SKU mais barato). */
const LOOKUP_FIELDS = "id,displayName,formattedAddress,googleMapsUri,regularOpeningHours";

type LookupPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  googleMapsUri?: string;
  regularOpeningHours?: { periods?: GooglePeriod[] };
};

export type GoogleLookup =
  | { status: "sem_busca" }
  | { status: "nao_achou" }
  | { status: "ok"; placeId: string; name: string; address: string; mapsUrl: string | null; hours: Array<{ day: number; open: number; close: number }> };

export const charge = internalMutation({
  args: { businessId: v.id("businesses"), units: v.number() },
  handler: async (ctx, { businessId, units }) => consumeBudget(ctx, businessId, units),
});

/** Procura o negócio (nome + bairro + cidade) no Google. Sem chave do Places: "sem_busca" (a tela pede o link). */
export const googleLookup = tenantAction({
  perm: "coleta_rodar",
  args: {},
  handler: async (ctx, { businessId }): Promise<GoogleLookup> => {
    const business = await ctx.runQuery(internal.businesses.get, { businessId });
    const rows = await ctx.runQuery(internal.integrations.rows, { businessId });
    const key = await secretFor(rows, business, "google_places").catch(() => null);
    if (!key) return { status: "sem_busca" };
    await ctx.runMutation(internal.onboarding.charge, { businessId, units: 1 });
    const query = [business.name, business.neighborhood, business.city].filter(Boolean).join(", ");
    const near = business.latitude && business.longitude ? { latitude: business.latitude, longitude: business.longitude } : undefined;
    try {
      const placeId = await resolvePlaceId(key, query, near);
      if (!placeId) return { status: "nao_achou" };
      const place = await fetchJson<LookupPlace>(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR&regionCode=BR`,
        { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": LOOKUP_FIELDS } },
        20000,
        "Google Places (cadastro)",
      );
      const hours = openingHoursFromGoogle(place.regularOpeningHours?.periods) ?? {};
      return {
        status: "ok",
        placeId,
        name: place.displayName?.text ?? business.name,
        address: place.formattedAddress ?? "",
        mapsUrl: place.googleMapsUri ? mapsLinkOf(place.googleMapsUri) : null,
        hours: Object.entries(hours).flatMap(([day, ranges]) => ranges.map((r) => ({ day: Number(day), ...r }))),
      };
    } catch (error) {
      console.error("onboarding.googleLookup", (error as Error).message);
      return { status: "nao_achou" };
    }
  },
});

const MAX_OFFERS = 3;

/** Salva o que o dono preencheu no segundo passo. Tudo opcional; nada aqui trava o cadastro. */
export const saveDetails = tenantMutation({
  perm: "negocio_editar",
  args: {
    hours: v.optional(v.array(v.object({ day: v.number(), open: v.number(), close: v.number() }))),
    offers: v.optional(v.array(v.string())),
    placeId: v.optional(v.string()),
    mapsUrl: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, hours, offers, placeId, mapsUrl }) => {
    const existing = await listKnowledge(ctx, businessId);
    let room = 40 - existing.length;
    const now = Date.now();

    if (hours?.length) {
      const structured: OpeningHours = {};
      for (const h of hours.slice(0, 21)) {
        if (!Number.isInteger(h.day) || h.day < 0 || h.day > 6) continue;
        if (!(h.open >= 0 && h.open < 1440 && h.close >= 0 && h.close <= 2880)) continue;
        (structured[h.day] ??= []).push(normalizeRange(h.open, h.close));
      }
      for (const d of Object.keys(structured)) structured[Number(d)].sort((a, b) => a.open - b.open);
      const text = formatOpeningHours(structured);
      if (text && room > 0) {
        await ctx.db.insert("knowledge", { businessId, kind: "fato", text, audience: "publico", createdAt: now });
        room -= 1;
      }
    }

    for (const raw of (offers ?? []).slice(0, MAX_OFFERS)) {
      const text = raw.trim().slice(0, 240);
      if (!text || room <= 0) continue;
      await ctx.db.insert("knowledge", { businessId, kind: "oferta", text, audience: "publico", createdAt: now });
      room -= 1;
    }

    const patch: { placeId?: string; googleMapsUrl?: string } = {};
    const cleanPlace = placeId?.trim();
    if (cleanPlace) {
      if (!/^[\w-]{10,300}$/.test(cleanPlace)) throw new ConvexError("Não deu para salvar o negócio do Google. Tente de novo.");
      patch.placeId = cleanPlace;
    }
    if (mapsUrl?.trim()) {
      const link = mapsLinkOf(mapsUrl);
      if (!link) throw new ConvexError("Esse link não parece do Google Maps. Copie o link do botão Compartilhar do Maps.");
      patch.googleMapsUrl = link;
    }
    if (Object.keys(patch).length) await ctx.db.patch(businessId, patch);
  },
});
