// Instagram Graph API: comentários nas últimas mídias do próprio perfil (token do dono).
// Tokens do Instagram Login (IG…) só falam com graph.instagram.com; tokens de Página/Facebook Login, com graph.facebook.com.
import type { InstagramMediaResponse } from "../lib/ingest";
import { graphBase } from "../lib/instagram";
import { fetchJson } from "./http";

export async function fetchInstagramComments(accessToken: string, igUserId: string, mediaLimit = 10): Promise<InstagramMediaResponse> {
  const fields = `username,media.limit(${mediaLimit}){id,permalink,timestamp,comments.limit(50){id,text,timestamp,username}}`;
  return fetchJson<InstagramMediaResponse>(
    `${graphBase(accessToken)}/${encodeURIComponent(igUserId)}?fields=${encodeURIComponent(fields)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    25000,
    "Instagram Graph API",
  );
}
