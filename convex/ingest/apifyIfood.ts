// Apify · memo23/ifood-scraper: nota da loja e avaliações recentes a partir da URL do iFood.
import { APIFY_ACTORS } from "../lib/ingest";
import { runApifyActor } from "./http";

export async function fetchIfood(token: string, restaurantUrl: string): Promise<unknown[]> {
  return runApifyActor(
    token,
    APIFY_ACTORS.ifood,
    { restaurantUrls: [restaurantUrl], includeReviews: true, includeMenu: false, includeExtra: false, maxRestaurants: 1 },
    1,
  );
}
