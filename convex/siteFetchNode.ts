"use node";
// Busca o site que o dono mandou (cores e logo). Runtime Node para conferir no DNS que o nome não aponta para
// rede interna antes de cada pedido (o runtime padrão não resolve nomes). Limites e leitura em lib/siteBrand.
import { lookup } from "node:dns/promises";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { sniffImage } from "./lib/imageSniff";
import { isPrivateAddress, parseSitePage, publicUrlOf, SITE_LIMITS, siteColors } from "./lib/siteBrand";
import { corta } from "./lib/text";

class SiteError extends Error {}

async function assertPublic(url: URL): Promise<void> {
  const found = await lookup(url.hostname, { all: true, verbatim: true }).catch(() => []);
  if (!found.length) throw new SiteError("nome não encontrado");
  if (found.some((a) => isPrivateAddress(a.address))) throw new SiteError("endereço interno");
}

/** GET com teto de tempo e de bytes; cada redirecionamento é conferido de novo (protocolo, nome e IP). */
async function safeGet(raw: string, maxBytes: number, accept: string): Promise<{ url: string; type: string; bytes: Uint8Array }> {
  let url = publicUrlOf(raw);
  for (let hop = 0; hop <= SITE_LIMITS.redirects; hop++) {
    if (!url) throw new SiteError("endereço recusado");
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(SITE_LIMITS.timeoutMs),
      headers: { accept, "user-agent": "Mozilla/5.0 (compatible; RaviBot/1.0)" },
    });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      url = next ? publicUrlOf(new URL(next, url).toString()) : null;
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new SiteError(`HTTP ${res.status}`);
    }
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > maxBytes) {
      await res.body?.cancel().catch(() => undefined);
      throw new SiteError("grande demais");
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new SiteError("grande demais");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.length;
    }
    return { url: url.toString(), type: (res.headers.get("content-type") ?? "").toLowerCase(), bytes };
  }
  throw new SiteError("redirecionamentos demais");
}

const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(bytes);

export type SiteImage = { mime: string; size: number; bytes: ArrayBuffer; role: "logo" | "capa" };
export type SiteFetch =
  | { ok: true; url: string; title?: string; themeColor?: string; colors: string[]; images: SiteImage[] }
  | { ok: false; reason: string };

/** Página + até 2 folhas de estilo + logo e capa (imagens de verdade, conferidas pelos bytes). */
export const fetchSite = internalAction({
  args: { url: v.string() },
  handler: async (_ctx, { url }): Promise<SiteFetch> => {
    try {
      const page = await safeGet(url, SITE_LIMITS.htmlBytes, "text/html,application/xhtml+xml");
      if (!/html|xml|text\/plain/.test(page.type) && page.type) return { ok: false, reason: `não é página (${corta(page.type, 40)})` };
      const parsed = parseSitePage(text(page.bytes), page.url);
      const sheets = await Promise.all(
        parsed.stylesheets.map((href) => safeGet(href, SITE_LIMITS.cssBytes, "text/css").then((r) => text(r.bytes)).catch(() => "")),
      );
      const images: SiteImage[] = [];
      const want: Array<{ href: string; role: SiteImage["role"] }> = [
        ...parsed.logos.filter((l) => l !== parsed.cover).map((href) => ({ href, role: "logo" as const })),
        ...(parsed.cover ? [{ href: parsed.cover, role: "capa" as const }] : []),
      ];
      let logo = false;
      for (const w of want) {
        if (images.length >= SITE_LIMITS.images || (w.role === "logo" && logo)) continue;
        const got = await safeGet(w.href, SITE_LIMITS.imageBytes, "image/*").catch(() => null);
        const sniffed = got ? sniffImage(got.bytes) : null;
        // Favicon minúsculo não diz nada: só ícone de 64 px para cima.
        if (!got || !sniffed || sniffed.mime === "image/gif" || (w.role === "logo" && Math.min(sniffed.width ?? 0, sniffed.height ?? 0) < 64)) continue;
        images.push({ mime: sniffed.mime, size: got.bytes.length, bytes: got.bytes.slice().buffer as ArrayBuffer, role: w.role });
        if (w.role === "logo") logo = true;
      }
      return {
        ok: true,
        url: page.url,
        ...(parsed.title && { title: parsed.title }),
        ...(parsed.themeColor && { themeColor: parsed.themeColor }),
        colors: siteColors(parsed, sheets),
        images,
      };
    } catch (error) {
      const reason = error instanceof SiteError ? error.message : (error as Error).name === "TimeoutError" ? "tempo esgotado" : "falha de rede";
      return { ok: false, reason };
    }
  },
});
