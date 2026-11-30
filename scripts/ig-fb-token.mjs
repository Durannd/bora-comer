#!/usr/bin/env node
// Troca o token curto do Graph API Explorer por um de longa duração (~60 dias) e acha o ID da conta
// Instagram ligada à Página. Lê tudo de variáveis de ambiente e NUNCA imprime o token (só os 4 últimos).
//
//   FB_APP_ID=... FB_APP_SECRET=... FB_SHORT_TOKEN=... node scripts/ig-fb-token.mjs
//   FB_APP_ID=... FB_APP_SECRET=... FB_SHORT_TOKEN=... node scripts/ig-fb-token.mjs --set
//
// Com --set, grava IG_FB_ACCESS_TOKEN e IG_FB_USER_ID no Convex (npx convex env set) da pasta atual.
// Passo a passo completo: docs/musica-instagram.md
import { spawnSync } from "node:child_process";

const GRAPH = "https://graph.facebook.com/v23.0";
const { FB_APP_ID, FB_APP_SECRET, FB_SHORT_TOKEN } = process.env;
const set = process.argv.includes("--set");

if (!FB_APP_ID || !FB_APP_SECRET || !FB_SHORT_TOKEN) {
  console.error("Faltam variáveis: FB_APP_ID, FB_APP_SECRET e FB_SHORT_TOKEN (o token curto do Graph API Explorer).");
  process.exit(1);
}

async function get(path, params) {
  const res = await fetch(`${GRAPH}/${path}?${new URLSearchParams(params)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(body.error?.message || `Graph respondeu ${res.status}`);
  return body;
}

const tail = (t) => `…${String(t).slice(-4)}`;

try {
  const long = await get("oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: FB_APP_ID,
    client_secret: FB_APP_SECRET,
    fb_exchange_token: FB_SHORT_TOKEN,
  });
  const token = long.access_token;
  if (!token) throw new Error("a Meta não devolveu o token de longa duração");
  const days = long.expires_in ? Math.round(long.expires_in / 86400) : null;
  console.log(`Token de longa duração: ${tail(token)}${days ? ` (vale ~${days} dias)` : ""}`);

  const pages = await get("me/accounts", { fields: "name,instagram_business_account{id,username}", access_token: token });
  const linked = (pages.data ?? []).filter((p) => p.instagram_business_account?.id);
  if (!linked.length) {
    console.error("Nenhuma Página com conta do Instagram ligada. Confira o passo 2 do guia (ligar o @ à Página) e a permissão pages_show_list.");
    process.exit(2);
  }
  for (const p of linked) console.log(`Página "${p.name}" → @${p.instagram_business_account.username ?? "?"} (ID ${p.instagram_business_account.id})`);
  const igUserId = linked[0].instagram_business_account.id;

  // Confere se a Audio API responde (em alta), sem imprimir nada sensível.
  const audio = await get("ig_audio", { audio_type: "music", user_id: igUserId, access_token: token }).catch((e) => ({ error: e.message }));
  console.log(audio.error ? `Audio API ainda não respondeu: ${audio.error}` : `Audio API ok: ${(audio.audio ?? []).length} músicas em alta.`);

  if (set) {
    for (const [name, value] of [
      ["IG_FB_ACCESS_TOKEN", token],
      ["IG_FB_USER_ID", igUserId],
    ]) {
      const out = spawnSync("npx", ["convex", "env", "set", name, value], { stdio: ["ignore", "ignore", "inherit"] });
      if (out.status !== 0) throw new Error(`não consegui gravar ${name} no Convex`);
      console.log(`${name} gravado no Convex.`);
    }
  } else {
    console.log("Rode de novo com --set para gravar IG_FB_ACCESS_TOKEN e IG_FB_USER_ID no Convex.");
  }
} catch (error) {
  console.error(`Erro: ${error.message}`);
  process.exit(1);
}
