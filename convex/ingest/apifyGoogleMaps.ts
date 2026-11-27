// Apify · compass/google-maps-reviews-scraper: além das 5 avaliações da API oficial (pago por avaliação).
import { APIFY_ACTORS } from "../lib/ingest";
import { runApifyActor } from "./http";

export async function fetchGoogleMapsReviews(token: string, placeId: string, maxReviews = 30): Promise<unknown[]> {
  return runApifyActor(
    token,
    APIFY_ACTORS.googleMaps,
    { placeIds: [placeId], maxReviews, reviewsSort: "newest", language: "pt-BR", personalData: false },
    maxReviews,
  );
}
