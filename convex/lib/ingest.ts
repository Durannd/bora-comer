// Normalização das fontes reais (APIs oficiais e raspagem via Apify) para linhas de `signals`.
// Funções puras: recebem o JSON bruto da fonte, devolvem sinais já pseudonimizados e sem dado pessoal.
import type { AvaliacaoGoogle } from "./googlePerfil";
import { cut, pseudonymize, scrubPersonalData } from "./text";

export type SignalSource = "google" | "ifood" | "instagram" | "reclameaqui";

export type NormalizedSignal = {
  source: SignalSource;
  kind: "review" | "comment" | "mention";
  author: string;
  rating?: number;
  text: string;
  url?: string;
  date: number;
  externalId: string;
  collectedVia: string;
  /** A casa já respondeu no próprio canal. */
  answered?: boolean;
};

export type ReputationReading = { source: SignalSource; rating: number; count: number; scale: number };

// Identificadores dos atores Apify usados (na URL da API o "/" do nome vira "~").
export const APIFY_ACTORS = {
  googleMaps: "compass~google-maps-reviews-scraper",
  reclameAqui: "blackfalcondata~reclameaqui-scraper",
  ifood: "memo23~ifood-scraper",
} as const;

/** Hash estável (FNV-1a duplo) para gerar chave de deduplicação quando a fonte não tem id. */
export function stableHash(input: string): string {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = (Math.imul(b, 33) + c) | 0;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const first = (o: Record<string, unknown>, keys: string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
  return undefined;
};

export function parseDate(value: unknown, fallback = Date.now()): number {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value) {
    // dd/mm/aaaa antes do Date.parse, que leria 05/11 como 11 de maio.
    const br = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return Date.UTC(Number(br[3]), Number(br[2]) - 1, Number(br[1]), 12);
    const t = Date.parse(value);
    if (Number.isFinite(t)) return t;
  }
  return fallback;
}

const safeUrl = (v: unknown): string | undefined => {
  const s = str(v);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
};

const rating5 = (v: unknown): number | undefined => {
  const n = num(v);
  return n === undefined || n < 0 ? undefined : Math.min(5, Math.round(n * 10) / 10);
};

const clean = (text: string) => cut(scrubPersonalData(text.replace(/\s+/g, " ")), 2000);

function build(partial: Omit<NormalizedSignal, "author" | "text"> & { authorRaw: string; textRaw: string }): NormalizedSignal | null {
  const { authorRaw, textRaw, ...rest } = partial;
  const text = clean(textRaw);
  if (!text) return null; // avaliação só com nota não ajuda a Lia; a nota entra no snapshot.
  // LGPD: o nome do autor só serve de semente para o pseudônimo e nunca é armazenado.
  return { ...rest, text, author: pseudonymize(`${partial.source}:${authorRaw || partial.externalId}`) };
}

const compact = <T>(items: Array<T | null>): T[] => items.filter((i): i is T => i !== null);

// ---------- Google Places API (New) ----------
export type PlaceDetails = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  websiteUri?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  businessStatus?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  photos?: unknown[];
  reviews?: Array<{
    name?: string;
    rating?: number;
    text?: { text?: string };
    originalText?: { text?: string };
    authorAttribution?: { displayName?: string };
    publishTime?: string;
    googleMapsUri?: string;
  }>;
};

export function normalizePlaceReviews(place: PlaceDetails): NormalizedSignal[] {
  return compact(
    (place.reviews ?? []).map((r) =>
      build({
        source: "google",
        kind: "review",
        authorRaw: r.authorAttribution?.displayName ?? "",
        // originalText = o que o cliente escreveu (text pode vir traduzido).
        textRaw: r.originalText?.text ?? r.text?.text ?? "",
        rating: rating5(r.rating),
        url: safeUrl(r.googleMapsUri) ?? safeUrl(place.googleMapsUri),
        date: parseDate(r.publishTime),
        externalId: `gplaces:${r.name ?? stableHash(`${r.publishTime}|${r.text?.text}`)}`,
        collectedVia: "google_places_api",
      }),
    ),
  );
}

// ---------- Google com a conta do dono ----------
export const GOOGLE_CONTA_VIA = "google_business_api";

/** Todas entram, inclusive as só com nota (texto vazio): o dono quer ver e responder. */
export function normalizeGoogleConta(itens: AvaliacaoGoogle[]) {
  return itens.map((r) => ({
    externalId: `gbp:${r.nome}`,
    author: pseudonymize(`google:${r.autor || r.nome}`),
    rating: r.nota,
    text: clean(r.texto),
    url: safeUrl(r.link),
    date: parseDate(r.criada),
    ...(r.resposta ? { resposta: { texto: r.resposta.texto, quando: parseDate(r.resposta.quando, parseDate(r.mudou)), recusada: r.resposta.recusada } } : {}),
  }));
}

export function placeReputation(place: PlaceDetails): ReputationReading | null {
  const rating = num(place.rating);
  if (rating === undefined) return null;
  return { source: "google", rating, count: num(place.userRatingCount) ?? 0, scale: 5 };
}

// ---------- Apify · Google Maps Reviews (compass) ----------
export function normalizeApifyGoogleMaps(items: unknown[]): NormalizedSignal[] {
  return compact(
    items.map((raw) => {
      const r = obj(raw);
      const id = str(first(r, ["reviewId", "id"]));
      const text = str(first(r, ["text", "textTranslated"]));
      const date = first(r, ["publishedAtDate", "publishAt"]);
      return build({
        source: "google",
        kind: "review",
        authorRaw: str(r.name),
        textRaw: text,
        rating: rating5(first(r, ["stars", "rating"])),
        url: safeUrl(r.reviewUrl) ?? safeUrl(r.url),
        date: parseDate(date),
        externalId: `gmaps:${id || stableHash(`${str(date)}|${text}`)}`,
        collectedVia: `apify:${APIFY_ACTORS.googleMaps}`,
      });
    }),
  );
}

export function apifyGoogleMapsReputation(items: unknown[]): ReputationReading | null {
  const r = obj(items.find((i) => num(obj(i).totalScore) !== undefined));
  const rating = num(r.totalScore);
  return rating === undefined ? null : { source: "google", rating, count: num(r.reviewsCount) ?? 0, scale: 5 };
}

// ---------- Apify · Reclame Aqui ----------
// O schema de saída do ator não é documentado campo a campo: normalizamos de forma defensiva.
export function normalizeApifyReclameAqui(items: unknown[]): NormalizedSignal[] {
  return compact(
    items.map((raw) => {
      const r = obj(raw);
      const title = str(first(r, ["title", "complaintTitle"]));
      const body = str(first(r, ["description", "complaint", "text", "body", "content"]));
      if (!title && !body) return null; // registro de reputação da empresa, não reclamação
      const date = first(r, ["created", "createdAt", "creationDate", "date", "publishedAt"]);
      const id = str(first(r, ["id", "complaintId", "legacyId"]));
      const solved = r.solved === true || /resolvid/i.test(str(r.status));
      return build({
        source: "reclameaqui",
        kind: "review",
        authorRaw: str(first(r, ["userName", "consumerName", "author"])),
        textRaw:
          [title, body]
            .filter(Boolean)
            .map((t, i, all) => (i < all.length - 1 && !/[.!?]$/.test(t) ? `${t}.` : t))
            .join(" ") + (solved ? " (marcada como resolvida)" : ""),
        rating: rating5(first(r, ["score", "evaluation", "rating"])),
        url: safeUrl(first(r, ["url", "link", "complaintUrl"])),
        date: parseDate(date),
        externalId: `ra:${id || stableHash(`${str(date)}|${title}|${body}`)}`,
        collectedVia: `apify:${APIFY_ACTORS.reclameAqui}`,
      });
    }),
  );
}

/** Nota do Reclame Aqui (0–10) quando o ator devolve o registro de reputação da empresa. */
export function apifyReclameAquiReputation(items: unknown[]): ReputationReading | null {
  for (const raw of items) {
    const r = obj(raw);
    const rep = obj(first(r, ["reputation", "companyReputation"]));
    const score = num(first(rep, ["finalScore", "score"])) ?? num(first(r, ["finalScore", "reputationScore", "raScore"]));
    if (score !== undefined) {
      const count = num(first(rep, ["complaintsCount", "total"])) ?? num(first(r, ["complaintsCount", "totalComplaints"])) ?? 0;
      return { source: "reclameaqui", rating: score, count, scale: 10 };
    }
  }
  return null;
}

// ---------- Apify · iFood (memo23) ----------
export function normalizeApifyIfood(items: unknown[]): NormalizedSignal[] {
  const out: NormalizedSignal[] = [];
  for (const raw of items) {
    const restaurant = obj(raw);
    const storeUrl = safeUrl(first(restaurant, ["url", "restaurantUrl"]));
    for (const rv of arr(restaurant.reviews)) {
      const r = obj(rv);
      if (r.visible === false) continue;
      const text = str(first(r, ["comment", "text"]));
      const date = first(r, ["commentedAt", "createdAt", "date"]);
      const s = build({
        source: "ifood",
        kind: "review",
        authorRaw: str(first(r, ["customerName", "name"])),
        textRaw: text,
        rating: rating5(r.rating),
        url: storeUrl,
        date: parseDate(date),
        // iFood não expõe id da avaliação: chave = data + texto.
        externalId: `ifood:${str(r.id) || stableHash(`${str(date)}|${text}`)}`,
        collectedVia: `apify:${APIFY_ACTORS.ifood}`,
      });
      if (s) out.push(s);
    }
  }
  return out;
}

export function apifyIfoodReputation(items: unknown[]): ReputationReading | null {
  const r = obj(items[0]);
  const rating = num(r.rating);
  return rating === undefined ? null : { source: "ifood", rating, count: num(first(r, ["reviewsCount", "ratingsCount"])) ?? 0, scale: 5 };
}

// ---------- Instagram Graph API (comentários na mídia do próprio perfil) ----------
export type InstagramMediaResponse = {
  username?: string;
  media?: {
    data?: Array<{
      id?: string;
      permalink?: string;
      comments?: { data?: Array<{ id?: string; text?: string; timestamp?: string; username?: string; replies?: { data?: Array<{ username?: string }> } }> };
    }>;
  };
};

export function normalizeInstagramComments(payload: InstagramMediaResponse): NormalizedSignal[] {
  const own = (payload.username ?? "").toLowerCase();
  const out: NormalizedSignal[] = [];
  for (const m of payload.media?.data ?? []) {
    for (const c of m.comments?.data ?? []) {
      if (own && (c.username ?? "").toLowerCase() === own) continue; // respostas da própria casa
      const s = build({
        source: "instagram",
        kind: "comment",
        authorRaw: c.username ?? "",
        textRaw: c.text ?? "",
        url: safeUrl(m.permalink),
        date: parseDate(c.timestamp),
        externalId: `ig:${c.id ?? stableHash(`${c.timestamp}|${c.text}`)}`,
        collectedVia: "instagram_graph",
      });
      const answered = Boolean(own) && (c.replies?.data ?? []).some((r) => (r.username ?? "").toLowerCase() === own);
      if (s) out.push(answered ? { ...s, answered } : s);
    }
  }
  return out;
}

// ---------- PageSpeed Insights v5 ----------
export type PageSpeedSummary = { performance: number | null; seo: number | null; strategy: "mobile" };

export function parsePageSpeed(payload: unknown): PageSpeedSummary {
  const cats = obj(obj(obj(payload).lighthouseResult).categories);
  const score = (k: string) => {
    const n = num(obj(cats[k]).score);
    return n === undefined ? null : Math.round(n * 100);
  };
  return { performance: score("performance"), seo: score("seo"), strategy: "mobile" };
}

// ---------- SEO local: checklist de perfil completo ----------
export type SeoItem = { key: string; label: string; ok: boolean; detail: string; weight: number };

export function seoChecklist(input: { place: PlaceDetails | null; competitorRatings: number[]; pageSpeed: PageSpeedSummary | null }): {
  score: number;
  items: SeoItem[];
} {
  const p = input.place;
  const items: SeoItem[] = [];
  const add = (key: string, label: string, ok: boolean, detail: string, weight: number) => items.push({ key, label, ok, detail, weight });
  if (!p) {
    add("perfil", "Perfil no Google encontrado", false, "Não achamos o perfil no Google Maps. Confira o nome ou cole o Place ID.", 3);
    return { score: 0, items };
  }
  const hours = p.regularOpeningHours?.weekdayDescriptions ?? [];
  add("perfil", "Perfil no Google encontrado", true, p.displayName?.text ?? "Perfil localizado", 1);
  add(
    "horario",
    "Horário de funcionamento",
    hours.length >= 7,
    hours.length ? `${hours.length} dias cadastrados` : "Sem horário: o Google mostra 'horário desconhecido' e a IA não recomenda.",
    2,
  );
  add(
    "site",
    "Site, catálogo ou cardápio online",
    Boolean(p.websiteUri),
    p.websiteUri ?? "Sem site: cadastre o link do catálogo, do cardápio ou do WhatsApp.",
    1.5,
  );
  add(
    "telefone",
    "Telefone",
    Boolean(p.nationalPhoneNumber || p.internationalPhoneNumber),
    p.nationalPhoneNumber ?? "Sem telefone no perfil.",
    1,
  );
  const photos = p.photos?.length ?? 0;
  add(
    "fotos",
    "Fotos (10+)",
    photos >= 10,
    `${photos}${photos >= 10 ? "+" : ""} fotos visíveis pela API${photos < 10 ? ". Suba fotos reais dos produtos ou serviços e da fachada" : ""}`,
    1.5,
  );
  const generic = !p.primaryType || ["point_of_interest", "establishment", "store", "food"].includes(p.primaryType);
  add("categoria", "Categoria específica", !generic, p.primaryTypeDisplayName?.text ?? p.primaryType ?? "Sem categoria principal", 1.5);
  const rating = p.rating ?? 0;
  const avg = input.competitorRatings.length
    ? input.competitorRatings.reduce((a, b) => a + b, 0) / input.competitorRatings.length
    : undefined;
  add(
    "nota",
    avg !== undefined ? "Nota igual ou acima dos concorrentes" : "Nota 4,5 ou mais",
    avg !== undefined ? rating >= avg - 0.05 : rating >= 4.5,
    `Sua nota: ${rating.toFixed(1)}${avg !== undefined ? ` · média dos concorrentes: ${avg.toFixed(1)}` : ""}`,
    2,
  );
  const count = p.userRatingCount ?? 0;
  add("volume", "Volume de avaliações (100+)", count >= 100, `${count} avaliações no Google`, 1);
  if (p.websiteUri) {
    const ps = input.pageSpeed;
    if (ps && ps.performance !== null) {
      add("velocidade", "Site rápido no celular", ps.performance >= 50, `PageSpeed (celular): ${ps.performance}/100`, 1);
    }
    if (ps && ps.seo !== null) add("seo_site", "SEO técnico do site", ps.seo >= 80, `Lighthouse SEO: ${ps.seo}/100`, 1);
  }
  const total = items.reduce((s, i) => s + i.weight, 0);
  const got = items.filter((i) => i.ok).reduce((s, i) => s + i.weight, 0);
  return { score: Math.round((got / total) * 100), items };
}

// ---------- Conferência do perfil encontrado ----------
const normName = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Casa nomes com folga, mas sem aceitar uma palavra solta dentro de outro negócio próximo.
 * "Bora Comer Hamburgueria" bate com "Bora Comer"; "Grill House da Esquina" não bate com "Grill". */
export function namesMatch(found: string, expected: string): boolean {
  const a = normName(found);
  const b = normName(expected);
  if (!a || !b) return false;
  if (a === b) return true;
  const tokensA = a.split(" ").filter(Boolean);
  const tokensB = b.split(" ").filter(Boolean);
  const shorter = tokensA.length <= tokensB.length ? tokensA : tokensB;
  const longer = shorter === tokensA ? tokensB : tokensA;
  // Com uma palavra só, qualquer correspondência parcial é ambígua demais para gravar como perfil certo.
  if (shorter.length < 2) return false;
  return shorter.every((token) => longer.includes(token));
}

// ---------- Rótulo de origem para a interface ----------
const SOURCE_NAME: Record<string, string> = {
  google: "Google",
  ifood: "iFood",
  instagram: "Instagram",
  reclameaqui: "Reclame Aqui",
  web: "Web",
  youtube: "YouTube",
};

/** "Google · API oficial", "Reclame Aqui · coleta automática" ou "exemplo" (seed ou dado sem origem). */
export function collectedViaLabel(source: string, collectedVia?: string): { label: string; real: boolean } {
  if (!collectedVia || collectedVia === "seed") return { label: "exemplo", real: false };
  const name = SOURCE_NAME[source] ?? source;
  if (collectedVia.startsWith("apify:")) return { label: `${name} · coleta automática`, real: true };
  if (collectedVia.endsWith("_api") || collectedVia.endsWith("_graph")) return { label: `${name} · API oficial`, real: true };
  return { label: `${name} · ${collectedVia}`, real: true };
}
