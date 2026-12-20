// Identidade da Casa (businesses.brandKit): leitura, edição no Estúdio, logo, sugestão pelo Instagram
// (Gemini visão) e temas de carrossel gerados. A lógica pura fica em lib/brandKit.ts.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx } from "./_generated/server";
import { DEMO_SLUG } from "./businesses";
import { hasInstagram, instagramCreds, type Rows } from "./ingest/credentials";
import { fetchJson } from "./ingest/http";
import { arrayBufferToBase64 } from "./lib/base64";
import {
  allThemes,
  fullColors,
  safeFonts,
  sanitizeSuggestion,
  sanitizeTheme,
  pickVisionImages,
  SUGGEST_SCHEMA,
  suggestFailureMessage,
  suggestionNotice,
  suggestSystem,
  type SuggestSource,
  THEME_SCHEMA,
  themePrompt,
  variantTheme,
} from "./lib/brandKit";
import { LOGO_MIN_SIDE, sniffImage } from "./lib/imageSniff";
import { brandColorsValidator, carouselThemeValidator, type BrandColors, type BrandKit, type CarouselTheme } from "./lib/contracts/brand";
import { geminiJson, hasGemini, type GeminiPart } from "./lib/gemini";
import { graphBase } from "./lib/instagram";
import { consumeBudget } from "./lib/protect";
import { tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";
import { colorsFromSite, publicUrlOf, siteHint } from "./lib/siteBrand";
import { isFreshUpload } from "./lib/uploads";
import type { SiteFetch } from "./siteFetchNode";

const MAX_GENERATED = 8;
const MAX_REFERENCES = 8;
const clip = (s: string | undefined, max: number) => (s === undefined ? undefined : corta(s.replace(/\s+/g, " ").trim(), max));
const clipList = (xs: string[] | undefined, max = 6) =>
  xs === undefined
    ? undefined
    : xs
        .map((x) => corta(x.replace(/\s+/g, " ").trim(), 120))
        .filter(Boolean)
        .slice(0, max);

/**
 * S-11: a demo é uma casa só, compartilhada por todos os visitantes (conta de demonstração = equipe).
 * Lá a Identidade da Casa é só PRÉVIA: ninguém grava por cima do que os outros veem (nem pelo Assistente).
 */
export const DEMO_BRAND_MESSAGE = "Na demonstração a Identidade da Casa é só prévia: dá para testar tudo, mas nada é salvo para os outros visitantes.";
export function assertBrandEditable(business: Pick<Doc<"businesses">, "isDemo"> | null): void {
  if (business?.isDemo) throw new ConvexError(DEMO_BRAND_MESSAGE);
}

/** Grava o patch na identidade (cria se não existir), sem chaves undefined. Nunca na demo. */
export async function patchBrandKit(ctx: MutationCtx, businessId: Id<"businesses">, patch: Partial<BrandKit>): Promise<BrandKit> {
  const business = await ctx.db.get(businessId);
  if (!business) throw new ConvexError("Negócio não encontrado.");
  assertBrandEditable(business);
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
      return { ...(url && { url: corta(url, 500) }), ...(r.storageId && { storageId: r.storageId }), ...(r.note && { note: clip(r.note, 140) }) };
    });
    const business = await ctx.db.get(businessId);
    assertBrandEditable(business);
    const keptFiles = new Set((business?.brandKit?.references ?? []).map((r) => r.storageId));
    for (const r of refs ?? [])
      if (r.storageId && !keptFiles.has(r.storageId) && !(await isFreshUpload(ctx, r.storageId, "image/")))
        throw new ConvexError("Não achei a imagem enviada. Envie de novo.");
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
      ...(a.defaultThemeId !== undefined && { defaultThemeId: corta(a.defaultThemeId, 40) }),
      ...(a.confirmed !== undefined && { confirmed: a.confirmed }),
    };
    // Mexeu à mão sem vir de uma sugestão: a origem passa a ser manual.
    if (!business?.brandKit?.source) patch.source = "manual";
    await patchBrandKit(ctx, businessId, patch);
  },
});

/**
 * Logo enviada (storage). Confere os BYTES (S-10: um .txt renomeado para .png chega como image/png) e o
 * tamanho; arquivo que não é PNG/JPG/WebP é apagado e recusado. Sem cores ainda, a paleta extraída da
 * logo entra como sugestão. Devolve o tamanho para a tela avisar de logo pequena (S-27).
 */
export const setLogo = tenantAction({
  perm: "negocio_editar",
  args: { storageId: v.id("_storage"), colors: v.optional(brandColorsValidator) },
  handler: async (ctx, { businessId, storageId, colors }): Promise<{ logoUrl?: string; width?: number; height?: number; small: boolean }> => {
    const refuse = async (message: string): Promise<never> => {
      await ctx.storage.delete(storageId).catch(() => undefined);
      throw new ConvexError(message);
    };
    // O id vem do cliente: antes desta checagem nada é lido nem apagado.
    if (!(await ctx.runQuery(internal.brand.freshUpload, { storageId }))) throw new ConvexError("Não achei o arquivo enviado. Tente de novo.");
    if (ctx.tenant.business.isDemo) return await refuse(DEMO_BRAND_MESSAGE);
    const blob = await ctx.storage.get(storageId);
    if (!blob) throw new ConvexError("Não achei o arquivo enviado. Tente de novo.");
    if (blob.size > 5 * 1024 * 1024) return await refuse("A logo pode ter até 5 MB.");
    const image = sniffImage(new Uint8Array(await blob.arrayBuffer()));
    if (!image || !["image/png", "image/jpeg", "image/webp"].includes(image.mime))
      return await refuse("Esse arquivo não é uma imagem PNG, JPG ou WebP. Exporte a logo de novo e envie.");
    const logoUrl = (await ctx.runMutation(internal.brand.applyLogo, { businessId, storageId, ...(colors && { colors }) })) ?? undefined;
    const side = image.width && image.height ? Math.min(image.width, image.height) : undefined;
    return { logoUrl, width: image.width, height: image.height, small: side !== undefined && side < LOGO_MIN_SIDE };
  },
});

export const applyLogo = internalMutation({
  args: { businessId: v.id("businesses"), storageId: v.id("_storage"), colors: v.optional(brandColorsValidator) },
  handler: async (ctx, { businessId, storageId, colors }) => {
    const business = await ctx.db.get(businessId);
    assertBrandEditable(business);
    const old = business?.brandKit?.logoStorageId;
    if (old && old !== storageId) await ctx.storage.delete(old).catch(() => undefined);
    const logoUrl = (await ctx.storage.getUrl(storageId)) ?? undefined;
    const patch: Partial<BrandKit> = { logoStorageId: storageId, logoUrl };
    if (colors && !business?.brandKit?.colors) Object.assign(patch, { colors: fullColors(colors), source: "logo", confirmed: false });
    await patchBrandKit(ctx, businessId, patch);
    return logoUrl;
  },
});

export const removeLogo = tenantMutation({
  perm: "negocio_editar",
  args: {},
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    assertBrandEditable(business);
    const old = business?.brandKit?.logoStorageId;
    if (old) await ctx.storage.delete(old).catch(() => undefined);
    await patchBrandKit(ctx, businessId, { logoStorageId: undefined, logoUrl: undefined });
  },
});

/** Arquivos da identidade no storage (logo e referências enviadas). */
const kitFiles = (kit: BrandKit | undefined) => [kit?.logoStorageId, ...(kit?.references ?? []).map((r) => r.storageId)].filter((id): id is Id<"_storage"> => Boolean(id));

/** S-25 "Voltar ao padrão": apaga a identidade inteira (logo, referências, temas); os posts voltam às cores do app. */
export const reset = tenantMutation({
  perm: "negocio_editar",
  args: {},
  handler: async (ctx, { businessId }) => dropBrandKit(ctx, businessId),
});

/**
 * Ops (idempotente): tira a Identidade da Casa do negócio da DEMO (o QA deixou uma confirmada com os
 * padrões no DEV). Uso: `npx convex run brand:resetDemoKitOps` (produção: com `--prod`).
 */
export const resetDemoKitOps = internalMutation({
  args: {},
  handler: async (ctx) => {
    const demo = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
      .unique();
    if (!demo?.isDemo) return { reset: false, reason: "demo não encontrada" };
    if (!demo.brandKit) return { reset: false, reason: "a demo já está sem identidade" };
    const files = kitFiles(demo.brandKit);
    for (const id of files) await ctx.storage.delete(id).catch(() => undefined);
    await ctx.db.patch(demo._id, { brandKit: undefined });
    return { reset: true, filesRemoved: files.length };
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

/** O arquivo enviado pela tela é recente e não é mídia da biblioteca (ver lib/uploads). */
export const freshUpload = internalQuery({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }): Promise<boolean> => isFreshUpload(ctx, storageId),
});

export const charge = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<void> => consumeBudget(ctx, businessId, 1),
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
    source: v.optional(v.union(v.literal("instagram"), v.literal("site"), v.literal("material"))),
    logoStorageId: v.optional(v.id("_storage")),
    onlyIfEmpty: v.optional(v.boolean()),
  },
  handler: async (ctx, { businessId, kit, source, logoStorageId, onlyIfEmpty }) => {
    const current = (await ctx.db.get(businessId))?.brandKit;
    if (onlyIfEmpty && current) {
      if (logoStorageId) await ctx.storage.delete(logoStorageId).catch(() => undefined);
      return;
    }
    const patch: Partial<BrandKit> = { ...kit, source: source ?? "instagram", confirmed: false };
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
type Downloaded = { mime: string | null; size: number; bytes: Uint8Array; blob: Blob };

/** Baixa já (as URLs do Instagram expiram) e lê o tipo pelos bytes, não pelo cabeçalho. */
async function download(url: string): Promise<Downloaded | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      console.warn("brand.suggest: download recusado", res.status, new URL(url).hostname);
      return null;
    }
    const blob = await res.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sniffed = sniffImage(bytes);
    return { mime: sniffed?.mime ?? null, size: bytes.length, bytes, blob: sniffed ? new Blob([bytes], { type: sniffed.mime }) : blob };
  } catch (error) {
    console.warn("brand.suggest: download falhou", corta((error as Error).message, 160));
    return null;
  }
}

type SuggestResult = {
  ok: boolean;
  weak: boolean;
  message: string;
  failed?: boolean;
  preview?: Partial<BrandKit>;
  /** Cores que ficaram (para o aviso curto da tela). */
  colors?: BrandColors;
};
type VisionImage = { mime: string | null; size: number; bytes: Uint8Array };

/** Pedido de sugestão já com o material em mãos: o texto de contexto, as imagens e a logo, se houver. */
type SuggestPlan = {
  source: SuggestSource;
  intro: string;
  images: VisionImage[];
  /** Vira a logo quando a casa ainda não tem uma (cópia no storage: URLs de fora expiram). */
  logo?: Blob;
  /** Pouco material: a mensagem pede para conferir. */
  thin?: boolean;
  /** Cores que a própria fonte declara (site): valem se a visão falhar ou não achar cor. */
  fallbackColors?: Required<BrandColors> | null;
  onlyIfEmpty?: boolean;
};

const FAILED_SIMPLE = "Não consegui tirar as cores daí agora. Tente de novo daqui a pouco, ou mande outra foto ou outro link.";

/** Visão (Gemini, com o Claude de reserva) + regras de lib/brandKit → grava como SUGESTÃO não confirmada. */
async function runSuggestion(ctx: ActionCtx, business: Doc<"businesses">, plan: SuggestPlan): Promise<SuggestResult> {
  const { source } = plan;
  const screen = source === "instagram";
  let kit: Partial<BrandKit> = {};
  let weak = true;
  if (hasGemini() && plan.images.length) {
    const parts: GeminiPart[] = [{ text: plan.intro }];
    for (const p of plan.images) parts.push({ inlineData: { mimeType: p.mime!, data: arrayBufferToBase64(p.bytes.slice().buffer as ArrayBuffer) } });
    try {
      const raw = await geminiJson<unknown>({
        system: suggestSystem(source),
        parts,
        schema: SUGGEST_SCHEMA as unknown as Record<string, unknown>,
        temperature: 0.2,
        retries: 2,
        maxOutputTokens: 2000,
        timeoutMs: 45000,
      });
      ({ kit, weak } = sanitizeSuggestion(raw));
    } catch (error) {
      const bytes = plan.images.reduce((n, p) => n + p.size, 0);
      console.error("brand.suggest: visão falhou", source, business._id, { imagens: plan.images.length, bytes }, corta((error as Error).message, 200));
      if (!plan.fallbackColors) return { ok: false, weak: true, failed: true, message: screen ? suggestFailureMessage(error) : FAILED_SIMPLE };
    }
  } else if (!plan.fallbackColors) {
    return {
      ok: false,
      weak: true,
      failed: hasGemini(),
      message: screen ? "A análise por IA está desligada agora. Vamos montar a identidade por aqui mesmo." : FAILED_SIMPLE,
    };
  }
  if (!kit.colors && plan.fallbackColors) {
    kit = { ...kit, colors: plan.fallbackColors };
    weak = false;
  }
  if (!kit.colors && !screen) return { ok: false, weak: true, message: "Não achei as cores da marca nesse material. Se tiver outra foto ou um link, pode mandar." };
  const thin = weak || Boolean(plan.thin);
  const message = screen
    ? thin
      ? "Tirei o que deu do seu Instagram, mas ele ainda tem pouca coisa. Confira as cores e me conte mais sobre o estilo da casa."
      : "Pronto: montei uma sugestão pelo seu Instagram. Revise e toque em Usar nos posts."
    : suggestionNotice(kit.colors, source);
  if (business.isDemo)
    return { ok: true, weak: thin, preview: kit, colors: kit.colors, message: screen && !thin ? "Pronto: montei uma sugestão pelo Instagram da casa. Na demonstração ela fica só nesta tela." : message };
  const logoStorageId = plan.logo ? await ctx.storage.store(plan.logo) : undefined;
  await ctx.runMutation(internal.brand.applySuggestion, {
    businessId: business._id,
    kit,
    source,
    ...(logoStorageId && { logoStorageId }),
    ...(plan.onlyIfEmpty && { onlyIfEmpty: true }),
  });
  return { ok: true, weak: thin, message, colors: kit.colors };
}

/**
 * "Sugerir pelo meu Instagram": foto de perfil (logo) + últimos posts → Gemini visão propõe cores,
 * fontes, estilo de foto, voz e elementos. Grava como SUGESTÃO (o dono revisa e confirma). Perfil pobre
 * (poucos posts) devolve `weak` e a tela passa a perguntar em vez de chutar. Na demo (S-11) não grava:
 * devolve a sugestão em `preview` e a tela põe no rascunho.
 */
export const suggestFromInstagram = tenantAction({
  perm: "negocio_editar",
  args: {},
  handler: (ctx, { businessId }): Promise<SuggestResult> => suggestImpl(ctx, businessId),
});

/**
 * Instagram conectado e identidade ainda vazia: o mesmo caminho da tela, uma vez, como palpite não confirmado.
 * Nunca mexe em identidade que já exista; falha é silenciosa (o dono não pediu nada). Deu certo: avisa no chat.
 */
export const autoSuggest = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<void> => {
    const business = await ctx.runQuery(internal.businesses.get, { businessId });
    if (!business || business.isDemo || business.brandKit) return;
    const out = await suggestImpl(ctx, businessId, true).catch((error) => {
      console.warn("brand.autoSuggest", corta((error as Error).message, 160));
      return null;
    });
    if (!out?.ok || !out.colors) return;
    const kit: BrandKit | null = await ctx.runQuery(internal.brand.kitOf, { businessId });
    // onlyIfEmpty: outra sugestão chegou antes e esta não gravou.
    if (kit?.source !== "instagram" || kit.confirmed) return;
    const users: Id<"users">[] = await ctx.runQuery(internal.messaging.noticeRecipients, { businessId, kind: "ok" });
    for (const userId of users) await ctx.scheduler.runAfter(0, internal.messaging.sendBrandChoice, { businessId, userId, text: suggestionNotice(out.colors, "instagram") });
  },
});

async function suggestImpl(ctx: ActionCtx, businessId: Id<"businesses">, onlyIfEmpty = false): Promise<SuggestResult> {
  const business: Doc<"businesses"> = await ctx.runQuery(internal.businesses.get, { businessId });
  const rows: Rows = await ctx.runQuery(internal.integrations.rows, { businessId });
  const creds = await instagramCreds(rows, business);
  if (!creds) return { ok: false, weak: true, message: "Seu Instagram ainda não está conectado. Vamos montar a identidade por aqui mesmo." };
  if (!hasGemini()) return { ok: false, weak: true, message: "A análise por IA está desligada agora. Vamos montar a identidade por aqui mesmo." };
  await ctx.runMutation(internal.brand.charge, { businessId });
  const base = graphBase(creds.token);
  const params = new URLSearchParams({ fields: "username,profile_picture_url,media.limit(8){media_type,media_url,thumbnail_url}", access_token: creds.token });
  let profile: { username?: string; profile_picture_url?: string; media?: { data?: IgMedia[] } };
  try {
    profile = await fetchJson(`${base}/${encodeURIComponent(creds.igUserId)}?${params}`, {}, 20000, "Instagram Graph API");
  } catch (error) {
    // fetchJson já tira o token da mensagem.
    console.error("brand.suggest: leitura do perfil falhou", businessId, (error as Error).message);
    return { ok: false, weak: true, failed: true, message: "Não consegui ler o seu Instagram agora. Tente de novo em 1 minuto ou monte pela logo aqui embaixo." };
  }
  const avatarRaw = profile.profile_picture_url ? await download(profile.profile_picture_url) : null;
  const postUrls = (profile.media?.data ?? [])
    .map((m) => (m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url))
    .filter((u): u is string => Boolean(u))
    .slice(0, 8);
  const postsRaw = (await Promise.all(postUrls.map(download))).filter((p): p is Downloaded => Boolean(p));
  // Só imagem de verdade, com teto por foto e no total (a foto de perfil entra primeiro).
  const picked = pickVisionImages([...(avatarRaw ? [avatarRaw] : []), ...postsRaw]);
  const avatar = avatarRaw && picked.includes(avatarRaw) ? avatarRaw : null;
  const posts = picked.filter((p) => p !== avatarRaw);
  if (!avatar && posts.length === 0) {
    console.warn("brand.suggest: nada aproveitável", businessId, { avatar: Boolean(avatarRaw), baixados: postsRaw.length, links: postUrls.length });
    return { ok: false, weak: true, message: "Seu Instagram ainda tem pouca coisa para eu me basear. Vamos montar juntos." };
  }
  return runSuggestion(ctx, business, {
    source: "instagram",
    intro: `Negócio: ${business.name} (${business.niche}). Perfil @${profile.username ?? ""}. ${avatar ? "A primeira imagem é a foto de perfil; as outras são" : "Sem foto de perfil; as imagens são"} os últimos posts (${posts.length}).`,
    images: picked,
    ...(avatar && { logo: avatar.blob }),
    thin: posts.length < 3,
    onlyIfEmpty,
  });
}

// ---------- site e material (foto ou PDF) ----------

const LINK_REFUSED = "Esse link não abriu. Confira se ele está certo, ou mande uma foto com as cores da marca.";

/** Site (Linktree, cardápio online): cores declaradas + logo e capa → visão. Sem visão, só as cores do site. */
async function siteImpl(ctx: ActionCtx, businessId: Id<"businesses">, url: string): Promise<SuggestResult> {
  if (!publicUrlOf(url)) return { ok: false, weak: true, message: LINK_REFUSED };
  const business: Doc<"businesses"> = await ctx.runQuery(internal.businesses.get, { businessId });
  await ctx.runMutation(internal.brand.charge, { businessId });
  const site: SiteFetch = await ctx.runAction(internal.siteFetchNode.fetchSite, { url });
  if (!site.ok) {
    console.warn("brand.site: não abriu", businessId, site.reason);
    return { ok: false, weak: true, failed: true, message: LINK_REFUSED };
  }
  const images = pickVisionImages(site.images.map((i) => ({ ...i, bytes: new Uint8Array(i.bytes) })));
  const logo = images.find((i) => i.role === "logo");
  return runSuggestion(ctx, business, {
    source: "site",
    intro: `Negócio: ${business.name} (${business.niche}). ${siteHint(site.url, site, site.colors)} ${logo ? "A primeira imagem é o ícone do site (geralmente a logo)." : ""}`.trim(),
    images,
    ...(logo && { logo: new Blob([logo.bytes], { type: logo.mime }) }),
    fallbackColors: colorsFromSite(site.colors),
    thin: site.colors.length === 0 && images.length === 0,
  });
}

const MATERIAL_IMAGE_BYTES = 4_000_000;
const MATERIAL_PDF_BYTES = 6_000_000;
const NOT_MATERIAL = "Esse arquivo não é foto nem PDF. Mande uma foto do cartão, do cardápio ou da fachada.";

/** Material da casa (foto ou PDF de cartão, cardápio, fachada, sacola) → visão. O arquivo não fica guardado. */
async function materialImpl(ctx: ActionCtx, businessId: Id<"businesses">, storageId: Id<"_storage">): Promise<SuggestResult> {
  try {
    const blob = await ctx.storage.get(storageId);
    if (!blob) return { ok: false, weak: true, message: "Não achei o arquivo enviado. Envie de novo." };
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const image = sniffImage(bytes);
    const pdf = !image && bytes.length > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";
    if ((!image || image.mime === "image/gif") && !pdf) return { ok: false, weak: true, message: NOT_MATERIAL };
    if (bytes.length > (pdf ? MATERIAL_PDF_BYTES : MATERIAL_IMAGE_BYTES)) return { ok: false, weak: true, message: `O arquivo pode ter até ${pdf ? 6 : 4} MB.` };
    const business: Doc<"businesses"> = await ctx.runQuery(internal.businesses.get, { businessId });
    await ctx.runMutation(internal.brand.charge, { businessId });
    return await runSuggestion(ctx, business, {
      source: "material",
      intro: `Negócio: ${business.name} (${business.niche}). ${pdf ? "O arquivo é um PDF da casa." : "A imagem é um material da casa."}`,
      images: [{ mime: pdf ? "application/pdf" : image!.mime, size: bytes.length, bytes }],
    });
  } finally {
    await ctx.storage.delete(storageId).catch(() => undefined);
  }
}

/** Tela: o dono colou um link (site, Linktree, cardápio online). */
export const suggestFromSite = tenantAction({
  perm: "negocio_editar",
  args: { url: v.string() },
  handler: (ctx, { businessId, url }): Promise<SuggestResult> => siteImpl(ctx, businessId, corta(url, 500)),
});

/** Tela: o dono mandou foto ou PDF de um material da casa (enviado pelo upload de sempre). */
export const suggestFromMaterial = tenantAction({
  perm: "negocio_editar",
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { businessId, storageId }): Promise<SuggestResult> => {
    if (!(await ctx.runQuery(internal.brand.freshUpload, { storageId }))) throw new ConvexError("Não achei o arquivo enviado. Envie de novo.");
    return materialImpl(ctx, businessId, storageId);
  },
});

/** Conversa (Telegram/WhatsApp): link colado ou foto/PDF em resposta à pergunta das cores. Responde no chat. */
export const fromChat = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), url: v.optional(v.string()), storageId: v.optional(v.id("_storage")) },
  handler: async (ctx, { businessId, userId, url, storageId }): Promise<void> => {
    const out: SuggestResult = await (storageId ? materialImpl(ctx, businessId, storageId) : siteImpl(ctx, businessId, url ?? "")).catch((error: unknown) => {
      console.error("brand.fromChat", corta((error as Error).message, 200));
      return { ok: false, weak: true, message: FAILED_SIMPLE };
    });
    if (out.ok) await ctx.runAction(internal.messaging.sendBrandChoice, { businessId, userId, text: out.message });
    else await ctx.runAction(internal.messaging.sendText, { businessId, userId, text: out.message });
  },
});

/** Confirma a sugestão (passa a valer nos posts). */
export async function confirmSuggestion(ctx: MutationCtx, businessId: Id<"businesses">): Promise<boolean> {
  const kit = (await ctx.db.get(businessId))?.brandKit;
  if (!kit?.colors) return false;
  if (!kit.confirmed) await patchBrandKit(ctx, businessId, { confirmed: true });
  return true;
}

/** "Não gostei": a identidade inteira sai e os posts voltam às cores do app. */
export async function dropBrandKit(ctx: MutationCtx, businessId: Id<"businesses">): Promise<void> {
  const business = await ctx.db.get(businessId);
  assertBrandEditable(business);
  if (!business?.brandKit) return;
  for (const id of kitFiles(business.brandKit)) await ctx.storage.delete(id).catch(() => undefined);
  await ctx.db.patch(businessId, { brandKit: undefined });
}

/** Aviso curto da sugestão automática: "Pode usar" ou "Não gostei", sem abrir editor nenhum. */
export const decide = tenantMutation({
  perm: "negocio_editar",
  args: { use: v.boolean() },
  handler: async (ctx, { businessId, use }): Promise<void> => {
    assertBrandEditable(await ctx.db.get(businessId));
    if (use) await confirmSuggestion(ctx, businessId);
    else await dropBrandKit(ctx, businessId);
  },
});

/**
 * "Gerar outro tema": variação coerente com a identidade (Gemini; sem ele, uma variação de tons). S-15:
 * com `colors`/`fonts` do rascunho da tela, segue o que o dono está vendo, não só o salvo. Na demo não grava.
 */
export const generateTheme = tenantAction({
  perm: "negocio_editar",
  args: { colors: v.optional(brandColorsValidator), fonts: v.optional(fontsValidator) },
  handler: async (ctx, { businessId, colors, fonts }): Promise<CarouselTheme> => {
    const saved: BrandKit | null = await ctx.runQuery(internal.brand.kitOf, { businessId });
    const kit: BrandKit | null =
      colors || fonts ? { ...(saved ?? { updatedAt: 0 }), ...(colors && { colors: fullColors(colors) }), ...(fonts && { fonts: safeFonts(fonts) }) } : saved;
    const existing = allThemes(kit);
    const id = `g${Date.now().toString(36)}`;
    let theme: CarouselTheme | null = null;
    if (hasGemini()) {
      await ctx.runMutation(internal.brand.charge, { businessId });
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
      } catch (error) {
        console.warn("brand.generateTheme: Gemini falhou, usando variação de tons", corta((error as Error).message, 200));
        theme = null;
      }
    }
    theme ??= variantTheme(kit, existing.filter((t) => t.generated).length, id);
    if (!ctx.tenant.business.isDemo) await ctx.runMutation(internal.brand.addTheme, { businessId, theme });
    return theme;
  },
});
