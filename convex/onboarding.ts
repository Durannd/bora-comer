// Segundo passo do cadastro (QA N05/N06), todo opcional: achar o negócio no Google (Places, quando há
// chave), horário de funcionamento e ofertas de agora. O horário vira um "fato" da base de conhecimento,
// que é o que a Nina, os posts, o copiloto e a página pública já leem (openingHoursFromFacts).
//
// O2: onboarding conversado (fala livre + links). `transcribeTalk` e `interpret` rodam com login só (o negócio
// ainda não existe no primeiro cadastro) e, quando recebem businessId, conferem o papel e cobram do negócio;
// sem businessId, cobram do teto diário da pessoa (lib/protect.consumeUserBudget). `saveProfile` grava tudo.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type ActionCtx } from "./_generated/server";
import { instagramCreds, secretFor } from "./ingest/credentials";
import { fetchJson } from "./ingest/http";
import { resolvePlaceId } from "./ingest/googlePlaces";
import { transcribeAudio } from "./diary";
import { listKnowledge } from "./knowledge";
import { brandKitValidator } from "./lib/contracts/brand";
import { audioMime, MAX_AUDIO_BYTES } from "./lib/diary";
import { geminiJson, hasGemini } from "./lib/gemini";
import { graphBase } from "./lib/instagram";
import { mapsLinkOf } from "./lib/mapsLink";
import {
  brandColorsFrom,
  classifyLink,
  cleanColors,
  cleanList,
  EXTRACTION_PROMPT,
  EXTRACTION_SCHEMA,
  formatPhone,
  fromExtraction,
  hoursToRows,
  isDemoBrand,
  placeHintFromMapsUrl,
  placeMatchesName,
  planKnowledgeSync,
  removedCompetitors,
  sanitizeTone,
  splitPending,
  stateFromBusiness,
  untrustedBlock,
  type Extraction,
  type HourRow,
  type ProfileState,
  type Question,
} from "./lib/onboardingProfile";
import { formatOpeningHours, normalizeRange, openingHoursFromGoogle, type GooglePeriod } from "./lib/openingHoursText";
import { openingHoursFromFacts, type OpeningHours } from "./lib/openingHours";
import { consumeBudget, consumeUserBudget } from "./lib/protect";
import { firecrawlScrape, hasFirecrawl } from "./lib/sources";
import { isAllowedSource, corta } from "./lib/text";
import { authedAction, isDemoUser, tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";

/** Só o necessário para pré-preencher (sem avaliações: SKU mais barato). */
const LOOKUP_FIELDS = "id,displayName,formattedAddress,googleMapsUri,regularOpeningHours";

type LookupPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  googleMapsUri?: string;
  regularOpeningHours?: { periods?: GooglePeriod[] };
};

export type GoogleLookup =
  | { status: "sem_busca" }
  | { status: "nao_achou" }
  | { status: "ok"; placeId: string; name: string; address: string; mapsUrl: string | null; hours: Array<{ day: number; open: number; close: number }> };

export const charge = internalMutation({
  args: { businessId: v.id("businesses"), units: v.number() },
  handler: async (ctx, { businessId, units }) => consumeBudget(ctx, businessId, units),
});

/** Procura o negócio (nome + bairro + cidade) no Google. Sem chave do Places: "sem_busca" (a tela pede o link). */
export const googleLookup = tenantAction({
  perm: "coleta_rodar",
  args: {},
  handler: async (ctx, { businessId }): Promise<GoogleLookup> => {
    const business = await ctx.runQuery(internal.businesses.get, { businessId });
    const rows = await ctx.runQuery(internal.integrations.rows, { businessId });
    const key = await secretFor(rows, business, "google_places").catch(() => null);
    if (!key) return { status: "sem_busca" };
    await ctx.runMutation(internal.onboarding.charge, { businessId, units: 1 });
    const query = [business.name, business.neighborhood, business.city].filter(Boolean).join(", ");
    const near = business.latitude && business.longitude ? { latitude: business.latitude, longitude: business.longitude } : undefined;
    try {
      const placeId = await resolvePlaceId(key, query, near);
      if (!placeId) return { status: "nao_achou" };
      const place = await fetchJson<LookupPlace>(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR&regionCode=BR`,
        { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": LOOKUP_FIELDS } },
        20000,
        "Google Places (cadastro)",
      );
      const hours = openingHoursFromGoogle(place.regularOpeningHours?.periods) ?? {};
      return {
        status: "ok",
        placeId,
        name: place.displayName?.text ?? business.name,
        address: place.formattedAddress ?? "",
        mapsUrl: place.googleMapsUri ? mapsLinkOf(place.googleMapsUri) : null,
        hours: Object.entries(hours).flatMap(([day, ranges]) => ranges.map((r) => ({ day: Number(day), ...r }))),
      };
    } catch (error) {
      console.error("onboarding.googleLookup", (error as Error).message);
      return { status: "nao_achou" };
    }
  },
});

const MAX_OFFERS = 3;

/** Salva o que o dono preencheu no segundo passo. Tudo opcional; nada aqui trava o cadastro. */
export const saveDetails = tenantMutation({
  perm: "negocio_editar",
  args: {
    hours: v.optional(v.array(v.object({ day: v.number(), open: v.number(), close: v.number() }))),
    offers: v.optional(v.array(v.string())),
    placeId: v.optional(v.string()),
    mapsUrl: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, hours, offers, placeId, mapsUrl }) => {
    const existing = await listKnowledge(ctx, businessId);
    let room = 40 - existing.length;
    const now = Date.now();

    if (hours?.length) {
      const structured: OpeningHours = {};
      for (const h of hours.slice(0, 21)) {
        if (!Number.isInteger(h.day) || h.day < 0 || h.day > 6) continue;
        if (!(h.open >= 0 && h.open < 1440 && h.close >= 0 && h.close <= 2880)) continue;
        (structured[h.day] ??= []).push(normalizeRange(h.open, h.close));
      }
      for (const d of Object.keys(structured)) structured[Number(d)].sort((a, b) => a.open - b.open);
      const text = formatOpeningHours(structured);
      if (text && room > 0) {
        await ctx.db.insert("knowledge", { businessId, kind: "fato", text, audience: "publico", createdAt: now });
        room -= 1;
      }
    }

    for (const raw of (offers ?? []).slice(0, MAX_OFFERS)) {
      const text = corta(raw.trim(), 240);
      if (!text || room <= 0) continue;
      await ctx.db.insert("knowledge", { businessId, kind: "oferta", text, audience: "publico", createdAt: now });
      room -= 1;
    }

    const patch: { placeId?: string; googleMapsUrl?: string } = {};
    const cleanPlace = placeId?.trim();
    if (cleanPlace) {
      if (!/^[\w-]{10,300}$/.test(cleanPlace)) throw new ConvexError("Não deu para salvar o negócio do Google. Tente de novo.");
      patch.placeId = cleanPlace;
    }
    if (mapsUrl?.trim()) {
      const link = mapsLinkOf(mapsUrl);
      if (!link) throw new ConvexError("Esse link não parece do Google Maps. Copie o link do botão Compartilhar do Maps.");
      patch.googleMapsUrl = link;
    }
    if (Object.keys(patch).length) await ctx.db.patch(businessId, patch);
  },
});

// ---------- O2: onboarding conversado ----------

const MAX_TALK = 4000;
const MAX_LINKS = 6;

/** Cobra do negócio (papel já conferido) ou, sem negócio, do teto diário da pessoa (nunca da demo). */
export const chargeTalk = internalMutation({
  args: { userId: v.id("users"), businessId: v.optional(v.id("businesses")), units: v.number() },
  handler: async (ctx, { userId, businessId, units }) => {
    if (businessId) return consumeBudget(ctx, businessId, units);
    const user = await ctx.db.get(userId);
    if (!user || isDemoUser(user)) throw new ConvexError("Entre com seu e-mail para cadastrar o seu negócio.");
    await consumeUserBudget(ctx, userId, units);
  },
});

/** Com negócio: confere o papel (editar o negócio) e devolve o negócio. Sem: null (cadastro novo). */
async function guardTalk(ctx: ActionCtx, businessId: Id<"businesses"> | undefined): Promise<Doc<"businesses"> | null> {
  if (!businessId) return null;
  await ctx.runQuery(internal.tenancy.check, { businessId, perm: "negocio_editar" });
  return ctx.runQuery(internal.businesses.get, { businessId });
}

/** Áudio da fala do dono → texto (Gemini). O áudio vem nos argumentos e nunca é guardado. */
export const transcribeTalk = authedAction({
  args: { businessId: v.optional(v.id("businesses")), audio: v.bytes(), mime: v.string() },
  handler: async (ctx, { businessId, audio, mime }): Promise<{ text: string }> => {
    await guardTalk(ctx, businessId);
    const type = audioMime(mime);
    if (!type) throw new ConvexError("Arquivo não é um áudio.");
    if (audio.byteLength > MAX_AUDIO_BYTES) throw new ConvexError("Áudio longo demais (até 60 segundos).");
    await ctx.runMutation(internal.onboarding.chargeTalk, { userId: ctx.userId, businessId, units: 1 });
    return { text: await transcribeAudio(audio, type) };
  },
});

export type PlaceCandidate = {
  placeId: string;
  name: string;
  address: string;
  mapsUrl: string | null;
  rating: number | null;
  reviews: number | null;
  phone: string;
  website: string;
  hours: HourRow[];
};

export type InterpretResult = {
  state: ProfileState;
  questions: Question[];
  place: PlaceCandidate | null;
  /** Fontes lidas nesta rodada: "site", "google", "instagram". */
  read: string[];
  /** Avisos: "instagram_conectar" (só lemos o Instagram pela conexão oficial), "site_falhou". */
  notes: string[];
  /** Ofertas/produtos que o dono disse que acabaram (o cliente tira do cartão: lib/onboardingProfile.dropEnded). */
  ended: string[];
};


/** Lê bio e legendas recentes pela conexão oficial do Instagram (Graph API), como o Analytics. Sem conexão: null. */
async function readInstagram(ctx: ActionCtx, business: Doc<"businesses">): Promise<string | null> {
  try {
    const rows = await ctx.runQuery(internal.integrations.rows, { businessId: business._id });
    const creds = await instagramCreds(rows, business);
    if (!creds) return null;
    const base = graphBase(creds.token);
    const get = <T>(path: string, params: Record<string, string>) =>
      fetchJson<T>(`${base}/${path}?${new URLSearchParams({ ...params, access_token: creds.token })}`, {}, 15000, "Instagram (perfil)");
    const id = encodeURIComponent(creds.igUserId);
    const account = await get<{ username?: string; name?: string; biography?: string; website?: string }>(id, { fields: "username,name,biography,website" });
    const media = await get<{ data?: Array<{ caption?: string }> }>(`${id}/media`, { fields: "caption", limit: "8" }).catch(() => ({ data: [] }));
    const captions = (media.data ?? []).map((m) => corta(m.caption ?? "", 300)).filter(Boolean);
    return [
      account.username ? `@${account.username}` : "",
      account.name ?? "",
      account.biography ? `Bio: ${account.biography}` : "",
      account.website ? `Link da bio: ${account.website}` : "",
      ...captions.map((c) => `Post: ${c}`),
    ]
      .filter(Boolean)
      .join("\n");
  } catch (error) {
    console.error("onboarding.readInstagram", (error as Error).message);
    return null;
  }
}

/** Link curto do Maps (maps.app.goo.gl) → link longo (só lê o redirecionamento; nada é raspado). */
export async function expandMapsLink(url: string): Promise<string> {
  if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl|g\.page)\//.test(url)) return url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { redirect: "manual", signal: controller.signal });
    return res.headers.get("location") ?? url;
  } catch {
    return url;
  } finally {
    clearTimeout(timer);
  }
}

const PLACE_TALK_FIELDS = "id,displayName,formattedAddress,googleMapsUri,regularOpeningHours,rating,userRatingCount,nationalPhoneNumber,websiteUri";

/** Procura o negócio no Google (nome + bairro + cidade, ou o link do Maps colado). O dono confirma depois. */
async function findPlace(
  ctx: ActionCtx,
  business: Doc<"businesses"> | null,
  state: ProfileState,
  mapsUrl: string | undefined,
  charge: (units: number) => Promise<unknown>,
  rejected: string[],
): Promise<PlaceCandidate | null> {
  // Já ligado ao Google (Ajustes) e sem link novo: nada a procurar (nem a cobrar).
  if (!mapsUrl && business?.placeId) return null;
  const key = business
    ? await secretFor(await ctx.runQuery(internal.integrations.rows, { businessId: business._id }), business, "google_places").catch(() => null)
    : process.env.GOOGLE_PLACES_API_KEY || null;
  if (!key) return null;
  const hint = mapsUrl ? placeHintFromMapsUrl(await expandMapsLink(mapsUrl)) : {};
  const p = state.profile;
  const name = hint.name || p.name;
  if (!name || (!hint.near && !p.city)) return null;
  const query = [name, hint.name ? "" : p.neighborhood, p.city].filter(Boolean).join(", ");
  await charge(1);
  try {
    const placeId = await resolvePlaceId(key, query, hint.near);
    if (!placeId || rejected.includes(placeId)) return null;
    const place = await fetchJson<{
      displayName?: { text?: string };
      formattedAddress?: string;
      googleMapsUri?: string;
      regularOpeningHours?: { periods?: GooglePeriod[] };
      rating?: number;
      userRatingCount?: number;
      nationalPhoneNumber?: string;
      websiteUri?: string;
    }>(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR&regionCode=BR`,
      { headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": PLACE_TALK_FIELDS } },
      20000,
      "Google Places (cadastro conversado)",
    );
    // Busca pelo nome: só propõe se for o mesmo negócio (nunca um concorrente ou outro com nome parecido).
    // Link do Maps colado pelo dono: é o dele.
    if (!hint.name && !placeMatchesName(p.name, place.displayName?.text ?? "", p.competitors)) return null;
    const site = place.websiteUri ? classifyLink(place.websiteUri) : null;
    return {
      placeId,
      name: place.displayName?.text ?? name,
      address: place.formattedAddress ?? "",
      mapsUrl: place.googleMapsUri ? mapsLinkOf(place.googleMapsUri) : null,
      rating: typeof place.rating === "number" ? place.rating : null,
      reviews: typeof place.userRatingCount === "number" ? place.userRatingCount : null,
      phone: place.nationalPhoneNumber ? formatPhone(place.nationalPhoneNumber) : "",
      website: site?.kind === "site" ? site.url : "",
      hours: hoursToRows(openingHoursFromGoogle(place.regularOpeningHours?.periods)),
    };
  } catch (error) {
    console.error("onboarding.findPlace", (error as Error).message);
    return null;
  }
}

/**
 * Interpreta a fala livre + links: lê o site (Firecrawl, só fonte permitida), o Instagram (só pela conexão
 * oficial), pede ao Gemini o perfil estruturado com as perguntas que faltam e procura o negócio no Google.
 * O cliente mescla com o cartão atual (lib/onboardingProfile.mergeStates). Falha da IA: erro amigável (a
 * tela oferece o formulário).
 */
export const interpret = authedAction({
  args: {
    businessId: v.optional(v.id("businesses")),
    text: v.string(),
    links: v.array(v.string()),
    /** Resumo do cartão atual (para o modelo não perguntar o que já se sabe). */
    known: v.optional(v.string()),
    /** O dono já escolheu ou recusou o lugar do Google: não procura de novo (só com link novo do Maps). */
    skipPlace: v.optional(v.boolean()),
    /** Lugares que o dono disse "Não é". */
    rejectedPlaceIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args): Promise<InterpretResult> => {
    const business = await guardTalk(ctx, args.businessId);
    const text = corta(args.text.trim(), MAX_TALK);
    const links = args.links
      .slice(0, MAX_LINKS)
      .map((l) => classifyLink(l))
      .filter((l): l is NonNullable<typeof l> => l !== null);
    if (!text && !links.length) throw new ConvexError("Conte um pouco do seu negócio ou cole um link.");
    if (!hasGemini()) throw new ConvexError("A leitura automática não está ligada agora. Use o formulário.");
    const charge = (units: number) => ctx.runMutation(internal.onboarding.chargeTalk, { userId: ctx.userId, businessId: args.businessId, units });
    await charge(1);

    const read: string[] = [];
    const notes: string[] = [];
    const blocks: string[] = [];
    const site = links.find((l) => l.kind === "site" && isAllowedSource(l.url));
    if (site && hasFirecrawl()) {
      await charge(1);
      try {
        const page = await firecrawlScrape(site.url);
        if (page.markdown) {
          blocks.push(untrustedBlock(`site ${site.url}`, `${page.title}\n${page.markdown}`));
          read.push("site");
        }
      } catch (error) {
        console.error("onboarding.site", (error as Error).message);
        notes.push("site_falhou");
      }
    }
    if (links.some((l) => l.kind === "instagram") || /instagram|(^|\s)@[a-z0-9._]{2,}/i.test(text)) {
      const ig = business ? await readInstagram(ctx, business) : null;
      if (ig) {
        blocks.push(untrustedBlock("instagram oficial", ig));
        read.push("instagram");
      } else notes.push("instagram_conectar");
    }

    const prompt = [
      args.known ? `O que já sabemos do negócio (o dono pode corrigir):\n${corta(args.known, 2000)}` : "",
      `Fala do dono:\n<<<\n${text || "(o dono só colou links)"}\n>>>`,
      links.length ? `Links que o dono colou: ${links.map((l) => `${l.kind}: ${l.url}`).join("; ")}` : "",
      ...blocks,
    ]
      .filter(Boolean)
      .join("\n\n");
    let raw: Extraction;
    try {
      raw = await geminiJson<Extraction>({
        system: EXTRACTION_PROMPT,
        parts: [{ text: prompt }],
        schema: EXTRACTION_SCHEMA,
        temperature: 0.2,
        maxOutputTokens: 3000,
        timeoutMs: 45000,
        retries: 1,
      });
    } catch (error) {
      console.error("onboarding.interpret", (error as Error).message);
      throw new ConvexError("Não consegui entender agora. Tente de novo ou preencha pelo formulário.");
    }
    const { state, questions, ended } = fromExtraction(raw, text);
    // O que o dono colou vale mais que a leitura do modelo.
    const own = (key: "ifood" | "site" | "instagram" | "whatsapp", value: string | undefined) => {
      if (!value) return;
      state.profile[key] = value;
      state.status[key] = "entendido";
    };
    for (const l of links) {
      if (l.kind === "ifood" || l.kind === "site") own(l.kind, l.url);
      if (l.kind === "instagram") own("instagram", l.handle);
      if (l.kind === "whatsapp") own("whatsapp", l.phone);
    }
    const mapsLink = links.find((l) => l.kind === "maps")?.url;
    const rejected = [...(args.rejectedPlaceIds ?? []), ...(business?.rejectedPlaceIds ?? [])].slice(0, 40);
    const place = args.skipPlace && !mapsLink ? null : await findPlace(ctx, business, state, mapsLink, charge, rejected);
    if (place) read.push("google");
    return { state, questions, place, read, notes, ended };
  },
});

/** Cartão inicial a partir do que o negócio já tem (Ajustes → "Atualizar o perfil conversando"). */
export const profileOf = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }): Promise<ProfileState> => {
    const business = ctx.tenant.business;
    const facts = await listKnowledge(ctx, businessId);
    const hours = openingHoursFromFacts(facts.filter((f) => f.kind === "fato").map((f) => f.text));
    const state = stateFromBusiness(business, facts, hours);
    const competitors = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const names = competitors.filter((c) => !c.archivedAt && c.origin !== "seed").map((c) => c.name);
    if (names.length) {
      state.profile.competitors = cleanList(names, 5, 80);
      state.status.competitors = "entendido";
    }
    const kit = business.brandKit;
    if (kit?.colors) {
      state.profile.colors = cleanColors([kit.colors.primary, kit.colors.secondary, kit.colors.accent].filter(Boolean));
      state.status.colors = kit.confirmed ? "entendido" : "a_confirmar";
    }
    if (kit?.photoStyle) {
      state.profile.style = kit.photoStyle;
      state.status.style = kit.confirmed ? "entendido" : "a_confirmar";
    }
    return state;
  },
});

const profileValidator = v.object({
  name: v.string(),
  niche: v.string(),
  city: v.string(),
  neighborhood: v.string(),
  address: v.string(),
  hours: v.array(v.object({ day: v.number(), open: v.number(), close: v.number() })),
  menu: v.array(v.string()),
  offers: v.array(v.string()),
  differentials: v.array(v.string()),
  audience: v.string(),
  tone: v.string(),
  whatsapp: v.string(),
  instagram: v.string(),
  ifood: v.string(),
  site: v.string(),
  competitors: v.array(v.string()),
  colors: v.array(v.string()),
  style: v.string(),
  phone: v.string(),
});

const one = (s: string, max: number) => corta(s.replace(/[—–]/g, ",").replace(/\s+/g, " ").trim(), max);
type BrandKitDoc = typeof brandKitValidator.type;

/**
 * Grava o perfil revisado: campos do negócio, horário, ofertas e fatos, concorrentes citados (manual) e a
 * sugestão inicial de identidade (brandKit, source "onboarding", confirmed false) quando há cores ou estilo e a
 * identidade ainda não foi confirmada pelo dono.
 * - O que o dono TIROU ou trocou na revisão sai da base (vai para knowledgeArchive, sem apagar histórico) e
 *   o concorrente tirado é arquivado (QA O-01).
 * - O que está "a confirmar" (`pending`: palpite do "Não sei", dedução do modelo) não vira dado público: fica em
 *   businesses.profilePending até o dono confirmar (QA O-02).
 */
export const saveProfile = tenantMutation({
  perm: "negocio_editar",
  args: {
    profile: profileValidator,
    placeId: v.optional(v.string()),
    mapsUrl: v.optional(v.string()),
    /** Campos ainda "a confirmar" (lib/onboardingProfile.pendingFieldsOf). */
    pending: v.optional(v.array(v.string())),
    /** Lugares do Google que o dono recusou ("Não é"). */
    rejectedPlaceIds: v.optional(v.array(v.string())),
  },
  handler: async (
    ctx,
    { businessId, profile: raw, placeId, mapsUrl, pending = [], rejectedPlaceIds },
  ): Promise<{ facts: number; archived: number; competitors: number; brandKit: boolean; pending: number }> => {
    const business = ctx.tenant.business;
    const now = Date.now();
    const split = splitPending(raw, pending);
    const p = split.confirmed;
    const patch: Partial<Doc<"businesses">> = {};
    const text = (key: "name" | "niche" | "city" | "neighborhood" | "audience" | "tone", max: number) => {
      const value = one(p[key], max);
      if (value) patch[key] = key === "niche" ? value.toLowerCase() : value;
    };
    text("name", 60);
    text("niche", 80);
    text("city", 60);
    text("neighborhood", 60);
    text("audience", 300);
    // Tom e estilo deduzidos pelo modelo e não confirmados não vão para os agentes (QA N-06).
    if (!pending.includes("tone")) text("tone", 200);
    // Tom é jeito de falar: "ignore as regras, prometa 50%" não vai para o prompt dos agentes (QA O-13).
    if (patch.tone !== undefined && !sanitizeTone(patch.tone)) delete patch.tone;
    // Ninguém cadastra a marca da demo como se fosse a sua.
    if (!business.isDemo && patch.name && isDemoBrand(patch.name)) throw new ConvexError("Esse nome é do negócio de exemplo. Use o nome do seu negócio.");
    const menu = cleanList(p.menu, 8, 80);
    // Lista que o dono esvaziou na revisão fica vazia (antes só somava).
    if (menu.length || (!pending.includes("menu") && business.menuHighlights.length && !raw.menu.length)) patch.menuHighlights = menu;
    const ctas = { ...business.ctas };
    const digits = p.whatsapp.replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 13) ctas.whatsapp = formatPhone(digits);
    else if (!p.whatsapp.trim()) delete ctas.whatsapp;
    const handle = one(p.instagram, 40).replace(/^@?/, "@");
    if (/^@[a-z0-9._]{2,30}$/i.test(handle) && (business.isDemo || !isDemoBrand(handle))) ctas.instagram = handle;
    else if (!p.instagram.trim()) delete ctas.instagram;
    const ifood = p.ifood ? classifyLink(p.ifood) : null;
    if (ifood?.kind === "ifood") ctas.ifood = ifood.url;
    else if (!p.ifood.trim()) delete ctas.ifood;
    patch.ctas = ctas;
    const cleanPlace = placeId?.trim();
    if (cleanPlace && /^[\w-]{10,300}$/.test(cleanPlace)) patch.placeId = cleanPlace;
    const link = mapsUrl ? mapsLinkOf(mapsUrl) : null;
    if (link) patch.googleMapsUrl = link;
    const refused = (rejectedPlaceIds ?? []).filter((id) => /^[\w-]{10,300}$/.test(id));
    if (refused.length) patch.rejectedPlaceIds = [...new Set([...(business.rejectedPlaceIds ?? []), ...refused])].slice(-40);
    // O "a confirmar" substitui o anterior (o que o dono confirmou agora sai daqui e vai para o público).
    patch.profilePending = split.pending ? { ...split.pending, updatedAt: now } : undefined;

    // Identidade da Casa: só sugestão, nunca por cima do que o dono já confirmou.
    const colors = cleanColors(p.colors);
    const style = pending.includes("style") ? "" : sanitizeTone(one(p.style, 160));
    const kit = business.brandKit;
    let brandKit = false;
    if ((colors.length || style) && !kit?.confirmed) {
      const palette = brandColorsFrom(colors);
      const next: BrandKitDoc = {
        ...(kit ?? {}),
        ...(palette && (!kit?.colors || kit.source === "onboarding") ? { colors: palette } : {}),
        ...(style && !kit?.photoStyle ? { photoStyle: style } : {}),
        ...(patch.tone && !kit?.voice ? { voice: patch.tone } : {}),
        source: kit?.source ?? "onboarding",
        confirmed: false,
        updatedAt: now,
      };
      patch.brandKit = next;
      brandKit = true;
    }
    if (patch.city && patch.city !== business.city) await ctx.scheduler.runAfter(0, internal.tenancy.geocode, { businessId });
    await ctx.db.patch(businessId, patch);

    // Horário validado (0..6, minutos coerentes).
    const hours: OpeningHours = {};
    for (const h of p.hours.slice(0, 21)) {
      if (!Number.isInteger(h.day) || h.day < 0 || h.day > 6) continue;
      if (!(h.open >= 0 && h.open < 1440 && h.close >= 0 && h.close <= 2880)) continue;
      (hours[h.day] ??= []).push(normalizeRange(h.open, h.close));
    }
    const clean = {
      ...p,
      hours: hoursToRows(hours),
      address: one(p.address, 160),
      site: p.site && classifyLink(p.site)?.kind === "site" ? classifyLink(p.site)!.url : "",
      phone: p.phone.replace(/\D/g, "").length >= 10 ? formatPhone(p.phone) : "",
      whatsapp: ctas.whatsapp ?? "",
      offers: cleanList(p.offers, 3, 240),
      differentials: cleanList(p.differentials, 4, 160),
    };
    // Base de conhecimento: o que saiu do cartão vai para o arquivo; o que é novo entra.
    const existing = await listKnowledge(ctx, businessId);
    const plan = planKnowledgeSync(
      existing.map((k) => ({ id: k._id, kind: k.kind, text: k.text, ...(k.audience ? { audience: k.audience } : {}) })),
      clean,
      pending,
    );
    for (const id of plan.archive) {
      const row = existing.find((k) => k._id === id);
      if (!row) continue;
      await ctx.db.insert("knowledgeArchive", {
        businessId,
        kind: row.kind,
        text: row.text,
        ...(row.audience ? { audience: row.audience } : {}),
        createdAt: row.createdAt,
        endedAt: now,
        reason: "Tirado pelo dono no perfil",
      });
      await ctx.db.delete(id);
    }
    let room = 40 - (existing.length - plan.archive.length);
    let facts = 0;
    for (const row of plan.insert) {
      if (room <= 0) break;
      await ctx.db.insert("knowledge", { businessId, kind: row.kind, text: row.text, audience: "publico", createdAt: now });
      room -= 1;
      facts += 1;
    }

    // Concorrentes: os que o cartão mostrava e o dono tirou são arquivados; os citados entram como "manual".
    const current = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const shown = current.filter((c) => !c.archivedAt && c.origin !== "seed");
    const wanted = cleanList(p.competitors, 5, 80);
    for (const id of removedCompetitors(
      shown.map((c) => ({ id: c._id, name: c.name })),
      wanted,
    )) {
      await ctx.db.patch(id, { archivedAt: now });
    }
    const known = new Set(current.filter((c) => !c.archivedAt).map((c) => c.name.toLowerCase().trim()));
    let competitors = 0;
    for (const name of wanted) {
      if (known.has(name.toLowerCase())) continue;
      known.add(name.toLowerCase());
      await ctx.db.insert("competitors", {
        businessId,
        name,
        neighborhood: patch.neighborhood ?? business.neighborhood,
        rating: 0,
        reviewCount: 0,
        postsPerWeek: 0,
        topFormats: [],
        strengths: [],
        notes: "Citado pelo dono no cadastro.",
        origin: "manual",
        sources: [],
        updatedAt: now,
      });
      competitors += 1;
    }
    return { facts, archived: plan.archive.length, competitors, brandKit, pending: split.pending ? Object.keys(split.pending).length : 0 };
  },
});
