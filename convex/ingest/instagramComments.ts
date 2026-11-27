// Instagram Graph API: comentários nas últimas mídias do próprio perfil (token do dono).
import type { InstagramMediaResponse } from "../lib/ingest";
import { fetchJson } from "./http";

export async function fetchInstagramComments(accessToken: string, igUserId: string, mediaLimit = 10): Promise<InstagramMediaResponse> {
  const fields = `username,media.limit(${mediaLimit}){id,permalink,timestamp,comments.limit(50){id,text,timestamp,username}}`;
  return fetchJson<InstagramMediaResponse>(
    `https://graph.facebook.com/v23.0/${encodeURIComponent(igUserId)}?fields=${encodeURIComponent(fields)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    25000,
    "Instagram Graph API",
  );
}
