// Identidade da Casa (businesses.brandKit): leitura, edição no Estúdio, logo, sugestão pelo Instagram
// (Gemini visão) e temas de carrossel gerados. A lógica pura fica em lib/brandKit.ts.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { hasInstagram, instagramCreds, type Rows } from "./ingest/credentials";
import { fetchJson } from "./ingest/http";
import { arrayBufferToBase64 } from "./lib/base64";
import {
  allThemes,
  fullColors,
  safeFonts,
  sanitizeSuggestion,
  sanitizeTheme,
  SUGGEST_SCHEMA,
  SUGGEST_SYSTEM,
  THEME_SCHEMA,
  themePrompt,
  variantTheme,
} from "./lib/brandKit";
import { brandColorsValidator, carouselThemeValidator, type BrandKit, type CarouselTheme } from "./lib/contracts/brand";
import { geminiJson, hasGemini, type GeminiPart } from "./lib/gemini";
import { graphBase } from "./lib/instagram";
import { tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";

const MAX_GENERATED = 8;
const MAX_REFERENCES = 8;
const clip = (s: string | undefined, max: number) => (s === undefined ? undefined : s.replace(/\s+/g, " ").trim().slice(0, max));
const clipList = (xs: string[] | undefined, max = 6) =>
  xs === undefined
    ? undefined
    : xs
        .map((x) => x.replace(/\s+/g, " ").trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, max);

/** Grava o patch na identidade (cria se não existir), sem chaves undefined. */
export async function patchBrandKit(ctx: MutationCtx, businessId: Id<"businesses">, patch: Partial<BrandKit>): Promise<BrandKit> {
  const business = await ctx.db.get(businessId);
  if (!business) throw new ConvexError("Negócio não encontrado.");
  const merged: Record<string, unknown> = { ...(business.brandKit ?? {}), ...patch, updatedAt: Date.now() };
  for (const [k, value] of Object.entries(merged)) if (value === undefined) delete merged[k];
  const kit = merged as BrandKit;
  await ctx.db.patch(businessId, { brandKit: kit });
  return kit;
}

/** Identidade + temas (prontos e gerados) + se dá para sugerir pelo Instagram. */
export const get = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) return null;
    const kit = business.brandKit ?? null;
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const references = await Promise.all(
      (kit?.references ?? []).map(async (r) => ({ ...r, src: r.storageId ? ((await ctx.storage.getUrl(r.storageId)) ?? r.url) : r.url })),
    );
    return {
      kit,
      themes: allThemes(kit),
      references,
      instagram: hasInstagram(rows, business),
      businessName: business.name,
    };
  },
});

const fontsValidator = v.object({ heading: v.string(), body: v.string() });

/** Edição pelo Estúdio (ou pelo Assistente). `confirmed: true` = "Usar nos posts". */
export const save = tenantMutation({
  perm: "negocio_editar",
  args: {
    colors: v.optional(brandColorsValidator),
    fonts: v.optional(fontsValidator),
    photoStyle: v.optional(v.string()),
    voice: v.optional(v.string()),
    dos: v.optional(v.array(v.string())),
    donts: v.optional(v.array(v.string())),
    motifs: v.optional(v.array(v.string())),
    references: v.optional(v.array(v.object({ url: v.optional(v.string()), storageId: v.optional(v.id("_storage")), note: v.optional(v.string()) }))),
    defaultThemeId: v.optional(v.string()),
    confirmed: v.optional(v.boolean()),
  },
  handler: async (ctx, { businessId, ...a }) => {
    const refs = a.references?.slice(0, MAX_REFERENCES).map((r) => {
      const url = r.url?.trim();
      if (url && !/^https?:\/\/\S+$/i.test(url)) throw new ConvexError("Link de referência inválido.");
      return { ...(url && { url: url.slice(0, 500) }), ...(r.storageId && { storageId: r.storageId }), ...(r.note && { note: clip(r.note, 140) }) };
    });
    const business = await ctx.db.get(businessId);
    const removedRefs = (business?.brandKit?.references ?? []).filter((r) => r.storageId && refs && !refs.some((n) => n.storageId === r.storageId));
    for (const r of removedRefs) await ctx.storage.delete(r.storageId!).catch(() => undefined);
    const patch: Partial<BrandKit> = {
      ...(a.colors && { colors: fullColors(a.colors) }),
      ...(a.fonts && { fonts: safeFonts(a.fonts) }),
      ...(a.photoStyle !== undefined && { photoStyle: clip(a.photoStyle, 300) || undefined }),
      ...(a.voice !== undefined && { voice: clip(a.voice, 300) || undefined }),
      ...(a.dos && { dos: clipList(a.dos) }),
      ...(a.donts && { donts: clipList(a.donts) }),
      ...(a.motifs && { motifs: clipList(a.motifs) }),
      ...(refs && { references: refs }),
      ...(a.defaultThemeId !== undefined && { defaultThemeId: a.defaultThemeId.slice(0, 40) }),
      ...(a.confirmed !== undefined && { confirmed: a.confirmed }),
    };
    // Mexeu à mão sem vir de uma sugestão: a origem passa a ser manual.
    if (!business?.brandKit?.source) patch.source = "manual";
    await patchBrandKit(ctx, businessId, patch);
  },
});

/** Logo enviada (storage). Sem cores ainda, a paleta extraída da logo entra como sugestão. */
export const setLogo = tenantMutation({
  perm: "negocio_editar",
  args: { storageId: v.id("_storage"), colors: v.optional(brandColorsValidator) },
  handler: async (ctx, { businessId, storageId, colors }) => {
    const business = await ctx.db.get(businessId);
    const old = business?.brandKit?.logoStorageId;
    if (old && old !== storageId) await ctx.storage.delete(old).catch(() => undefined);
    const logoUrl = (await ctx.storage.getUrl(storageId)) ?? undefined;
    const patch: Partial<BrandKit> = { logoStorageId: storageId, logoUrl };
    if (colors && !business?.brandKit?.colors) Object.assign(patch, { colors: fullColors(colors), source: "logo", confirmed: false });
    await patchBrandKit(ctx, businessId, patch);
    return { logoUrl };
  },
});

export const removeLogo = tenantMutation({
  perm: "negocio_editar",
  args: {},
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    const old = business?.brandKit?.logoStorageId;
    if (old) await ctx.storage.delete(old).catch(() => undefined);
    await patchBrandKit(ctx, businessId, { logoStorageId: undefined, logoUrl: undefined });
  },
});

/** Tira um tema gerado (os prontos saem da identidade e não se apagam). */
export const removeTheme = tenantMutation({
  perm: "negocio_editar",
  args: { themeId: v.string() },
  handler: async (ctx, { businessId, themeId }) => {
    const kit = (await ctx.db.get(businessId))?.brandKit;
    if (!kit) return;
    await patchBrandKit(ctx, businessId, {
      carouselThemes: (kit.carouselThemes ?? []).filter((t) => t.id !== themeId),
      ...(kit.defaultThemeId === themeId && { defaultThemeId: undefined }),
    });
  },
});

// ---------- internas (actions) ----------

export const kitOf = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => (await ctx.db.get(businessId))?.brandKit ?? null,
});

export const addTheme = internalMutation({
  args: { businessId: v.id("businesses"), theme: carouselThemeValidator },
  handler: async (ctx, { businessId, theme }) => {
    const kit = (await ctx.db.get(businessId))?.brandKit;
    const themes = [...(kit?.carouselThemes ?? []), theme].slice(-MAX_GENERATED);
    await patchBrandKit(ctx, businessId, { carouselThemes: themes });
  },
});

export const applySuggestion = internalMutation({
  args: {
    businessId: v.id("businesses"),
    kit: v.object({
      colors: v.optional(brandColorsValidator),
      fonts: v.optional(fontsValidator),
      photoStyle: v.optional(v.string()),
      voice: v.optional(v.string()),
      dos: v.optional(v.array(v.string())),
      donts: v.optional(v.array(v.string())),
      motifs: v.optional(v.array(v.string())),
    }),
    logoStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, { businessId, kit, logoStorageId }) => {
    const current = (await ctx.db.get(businessId))?.brandKit;
    const patch: Partial<BrandKit> = { ...kit, source: "instagram", confirmed: false };
    // Logo que o dono já enviou manda; a foto de perfil só entra quando não há logo.
    if (logoStorageId && !current?.logoStorageId) {
      patch.logoStorageId = logoStorageId;
      patch.logoUrl = (await ctx.storage.getUrl(logoStorageId)) ?? undefined;
    } else if (logoStorageId) await ctx.storage.delete(logoStorageId).catch(() => undefined);
    await patchBrandKit(ctx, businessId, patch);
  },
});

// ---------- actions (Gemini) ----------

type IgMedia = { media_type?: string; media_url?: string; thumbnail_url?: string };

async function download(url: string): Promise<{ mimeType: string; data: string; blob: Blob } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > 4 * 1024 * 1024) return null;
    const mimeType = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0];
    if (!mimeType.startsWith("image/")) return null;
    return { mimeType, data: arrayBufferToBase64(await blob.arrayBuffer()), blob };
  } catch {
    return null;
  }
}

/**
 * "Sugerir pelo meu Instagram": foto de perfil (logo) + últimos posts → Gemini visão propõe cores,
 * fontes, estilo de foto, voz e elementos. Grava como SUGESTÃO (o dono revisa e confirma). Perfil pobre
 * (poucos posts) devolve `weak` e a tela passa a perguntar em vez de chutar.
 */
export const suggestFromInstagram = tenantAction({
  perm: "negocio_editar",
  args: {},
  handler: async (ctx, { businessId }): Promise<{ ok: boolean; weak: boolean; message: string }> => {
    const business: Doc<"businesses"> = await ctx.runQuery(internal.businesses.get, { businessId });
    const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
    const creds = await instagramCreds(rows, business);
    if (!creds) return { ok: false, weak: true, message: "Seu Instagram ainda não está conectado. Vamos montar a identidade por aqui mesmo." };
    if (!hasGemini()) return { ok: false, weak: true, message: "A análise por IA está desligada agora. Vamos montar a identidade por aqui mesmo." };
    const base = graphBase(creds.token);
    const params = new URLSearchParams({ fields: "username,profile_picture_url,media.limit(8){media_type,media_url,thumbnail_url}", access_token: creds.token });
    let profile: { username?: string; profile_picture_url?: string; media?: { data?: IgMedia[] } };
    try {
      profile = await fetchJson(`${base}/${encodeURIComponent(creds.igUserId)}?${params}`, {}, 20000, "Instagram Graph API");
    } catch {
      return { ok: false, weak: true, message: "Não consegui ler o seu Instagram agora. Vamos montar a identidade por aqui mesmo." };
    }
    const avatar = profile.profile_picture_url ? await download(profile.profile_picture_url) : null;
    const postUrls = (profile.media?.data ?? [])
      .map((m) => (m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url))
      .filter((u): u is string => Boolean(u))
      .slice(0, 6);
    const posts = (await Promise.all(postUrls.map(download))).filter((p): p is NonNullable<typeof p> => Boolean(p));
    if (!avatar && posts.length === 0) return { ok: false, weak: true, message: "Seu Instagram ainda tem pouca coisa para eu me basear. Vamos montar juntos." };

    const parts: GeminiPart[] = [{ text: `Negócio: ${business.name} (${business.niche}). Perfil @${profile.username ?? ""}. A primeira imagem é a foto de perfil; as outras são os últimos posts (${posts.length}).` }];
    if (avatar) parts.push({ inlineData: { mimeType: avatar.mimeType, data: avatar.data } });
    for (const p of posts) parts.push({ inlineData: { mimeType: p.mimeType, data: p.data } });
    let raw: unknown;
    try {
      raw = await geminiJson<unknown>({ system: SUGGEST_SYSTEM, parts, schema: SUGGEST_SCHEMA as unknown as Record<string, unknown>, temperature: 0.2, retries: 1, maxOutputTokens: 1500 });
    } catch {
      return { ok: false, weak: true, message: "A análise do Instagram falhou agora. Vamos montar a identidade por aqui mesmo." };
    }
    const { kit, weak } = sanitizeSuggestion(raw);
    // A foto de perfil vira a logo (URL do Instagram expira: guarda uma cópia no storage).
    const logoStorageId = avatar ? await ctx.storage.store(avatar.blob) : undefined;
    await ctx.runMutation(internal.brand.applySuggestion, { businessId, kit, ...(logoStorageId && { logoStorageId }) });
    const thin = weak || posts.length < 3;
    return {
      ok: true,
      weak: thin,
      message: thin
        ? "Tirei o que deu do seu Instagram, mas ele ainda tem pouca coisa. Confira as cores e me conte mais sobre o estilo da casa."
        : "Pronto: montei uma sugestão pelo seu Instagram. Revise e toque em Usar nos posts.",
    };
  },
});

/** "Gerar outro tema": variação coerente com a identidade (Gemini; sem ele, uma variação de tons). */
export const generateTheme = tenantAction({
  perm: "negocio_editar",
  args: {},
  handler: async (ctx, { businessId }): Promise<CarouselTheme> => {
    const kit: BrandKit | null = await ctx.runQuery(internal.brand.kitOf, { businessId });
    const existing = allThemes(kit);
    const id = `g${Date.now().toString(36)}`;
    let theme: CarouselTheme | null = null;
    if (hasGemini()) {
      try {
        const raw = await geminiJson<unknown>({
          system: "Você é diretora de arte de pequenos negócios e cria temas de carrossel para o Instagram. Responda só o JSON pedido.",
          parts: [{ text: themePrompt(kit, existing) }],
          schema: THEME_SCHEMA as unknown as Record<string, unknown>,
          temperature: 0.9,
          retries: 1,
          maxOutputTokens: 600,
        });
        theme = sanitizeTheme(raw, kit, id);
      } catch {
        theme = null;
      }
    }
    theme ??= variantTheme(kit, existing.filter((t) => t.generated).length, id);
    await ctx.runMutation(internal.brand.addTheme, { businessId, theme });
    return theme;
  },
});
