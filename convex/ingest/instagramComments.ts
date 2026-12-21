// Instagram Graph API: comentários nas últimas mídias do próprio perfil (token do dono).
// O host segue o tipo do token (lib/instagram.graphBase): Instagram Login (IGAA…) → graph.instagram.com;
// Facebook Login (EAA…) → graph.facebook.com. Antes era fixo no facebook e o token da demo (IG Login) falhava.
import type { InstagramMediaResponse } from "../lib/ingest";
import { graphBase } from "../lib/instagram";
import { fetchJson } from "./http";

export async function fetchInstagramComments(accessToken: string, igUserId: string, mediaLimit = 10): Promise<InstagramMediaResponse> {
  const fields = `username,media.limit(${mediaLimit}){id,permalink,timestamp,comments.limit(50){id,text,timestamp,username,replies.limit(20){username}}}`;
  // Token na query (access_token), igual ao Analytics (instagram.ts), que já funciona em produção.
  const params = new URLSearchParams({ fields, access_token: accessToken });
  return fetchJson<InstagramMediaResponse>(
    `${graphBase(accessToken)}/${encodeURIComponent(igUserId)}?${params}`,
    {},
    25000,
    "Instagram Graph API",
  );
}
