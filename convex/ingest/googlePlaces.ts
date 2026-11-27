// Google Places API (New): Text Search (só id = gratuito) + Place Details (até 5 avaliações).
import type { PlaceDetails } from "../lib/ingest";
import { fetchJson } from "./http";

// Um único Place Details cobre avaliações e o checklist de SEO local (SKU Enterprise + Atmosphere).
export const PLACE_FIELDS = [
  "id",
  "displayName",
  "formattedAddress",
  "rating",
  "userRatingCount",
  "googleMapsUri",
  "websiteUri",
  "nationalPhoneNumber",
  "primaryType",
  "primaryTypeDisplayName",
  "businessStatus",
  "regularOpeningHours",
  "photos",
  "reviews",
].join(",");

/** Resolve o Place ID a partir de nome + cidade. Máscara "places.id" = SKU Essentials IDs Only (sem custo). */
export async function resolvePlaceId(
  apiKey: string,
  query: string,
  near?: { latitude: number; longitude: number },
): Promise<string | null> {
  const out = await fetchJson<{ places?: Array<{ id?: string }> }>(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "places.id" },
      body: JSON.stringify({
        textQuery: query,
        languageCode: "pt-BR",
        regionCode: "BR",
        pageSize: 1,
        ...(near ? { locationBias: { circle: { center: near, radius: 5000 } } } : {}),
      }),
    },
    20000,
    "Google Places (busca)",
  );
  return out.places?.[0]?.id ?? null;
}

export async function placeDetails(apiKey: string, placeId: string): Promise<PlaceDetails> {
  return fetchJson<PlaceDetails>(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR&regionCode=BR`,
    { headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": PLACE_FIELDS } },
    20000,
    "Google Places (detalhes)",
  );
}
