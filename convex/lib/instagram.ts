// Instagram Graph API (v23): lógica pura — parsing de insights, agregação por formato/horário,
// montagem dos payloads de publicação e travas antes de publicar. Testado em tests/instagram.test.ts.
//
// Fatos verificados na documentação da Meta (nov/2026):
// - Seguidores vêm do campo `followers_count` do usuário (o insight `follower_count` não existe com <100 seguidores).
// - Insights da conta: reach / accounts_engaged / total_interactions com metric_type=total_value, period=day.
//   `impressions` foi descontinuado (abr/2025) — não usamos; `views` é o substituto.
// - Insights da mídia (FEED e REELS): reach, likes, comments, saved, shares, total_interactions, views.
//   Itens de um carrossel não têm insights (só o álbum).
// - Publicação: imagem só JPEG, proporção entre 4:5 e 1,91:1; carrossel = filhos com is_carousel_item=true
//   + container CAROUSEL com `children`; Reels = media_type REELS + video_url; status_code do container
//   (IN_PROGRESS, FINISHED, ERROR, EXPIRED, PUBLISHED). Limite de posts por 24h: ler content_publishing_limit
//   (a doc cita 50 e 100 em lugares diferentes — usamos o config da API e 50 como piso).
import { corta } from "./text";
import { inventedPromises } from "./guards";
import { isServiceRule, type KnowledgeAudience } from "./serviceRule";

export const GRAPH_VERSION = "v23.0";
export const DEFAULT_PUBLISH_QUOTA = 50;
export const MAX_SYNC_MEDIA = 25;
export const CAROUSEL_MAX = 20;
const TZ = -3 * 3600000; // Brasília

/**
 * Tokens do "Instagram API with Instagram Login" (começam com IGAA/IG) falam com graph.instagram.com;
 * tokens de Página/Facebook Login (EAA…) com graph.facebook.com.
 */
export function graphBase(token: string): string {
  return /^IG/.test(token.trim()) ? `https://graph.instagram.com/${GRAPH_VERSION}` : `https://graph.facebook.com/${GRAPH_VERSION}`;
}

export const ACCOUNT_METRICS = ["reach", "accounts_engaged", "total_interactions"] as const;
/** Pedido à parte: se a API recusar `views`, o alcance (pedido acima) não se perde. */
export const ACCOUNT_VIEWS_METRIC = "views";
export const MEDIA_METRICS = ["reach", "likes", "comments", "saved", "shares", "total_interactions", "views"] as const;

type InsightItem = { name?: string; values?: Array<{ value?: unknown }>; total_value?: { value?: unknown } };
type InsightResponse = { data?: InsightItem[] };

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Lê um valor por métrica aceitando os dois formatos da API (total_value ou values[0]). */
export function insightValues(res: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of (res as InsightResponse)?.data ?? []) {
    if (!item?.name) continue;
    const value = item.total_value?.value ?? item.values?.[item.values.length - 1]?.value;
    out[item.name] = num(value);
  }
  return out;
}

export type AccountInsights = { reach: number; engaged: number; interactions: number; views: number };

export function parseAccountInsights(res: unknown): AccountInsights {
  const v = insightValues(res);
  return { reach: v.reach ?? 0, engaged: v.accounts_engaged ?? 0, interactions: v.total_interactions ?? 0, views: v.views ?? 0 };
}

export type MediaInsights = {
  reach: number;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  interactions: number;
  views: number;
};

export function parseMediaInsights(res: unknown): MediaInsights {
  const v = insightValues(res);
  const likes = v.likes ?? 0;
  const comments = v.comments ?? 0;
  const saves = v.saved ?? 0;
  const shares = v.shares ?? 0;
  return {
    reach: v.reach ?? 0,
    likes,
    comments,
    saves,
    shares,
    // total_interactions inclui tudo; se a API não mandou, soma o que veio.
    interactions: v.total_interactions ?? likes + comments + saves + shares,
    views: v.views ?? 0,
  };
}

export type Format = "reel" | "carrossel" | "foto";

/** REELS pelo media_product_type (Reels publicados voltam com media_type VIDEO); depois o media_type. */
export function mediaFormat(mediaType?: string, productType?: string): Format {
  if (productType === "REELS" || mediaType === "VIDEO") return "reel";
  if (mediaType === "CAROUSEL_ALBUM") return "carrossel";
  return "foto";
}

export type RawMedia = {
  id: string;
  caption?: string;
  media_type?: string;
  media_product_type?: string;
  permalink?: string;
  timestamp?: string;
  like_count?: number;
  comments_count?: number;
};

export type MediaStat = {
  id: string;
  permalink?: string;
  caption: string;
  format: Format;
  at: number;
  reach: number;
  interactions: number;
  /** false quando a API não devolveu insights da mídia (alcance desconhecido, interações = curtidas + comentários). */
  hasInsights: boolean;
};

export function toMediaStat(raw: RawMedia, insights: MediaInsights | null): MediaStat {
  const fallbackInteractions = num(raw.like_count) + num(raw.comments_count);
  const caption = (raw.caption ?? "").replace(/\s+/g, " ").trim();
  return {
    id: raw.id,
    permalink: raw.permalink,
    caption: caption.length > 140 ? `${corta(caption, 139)}…` : caption,
    format: mediaFormat(raw.media_type, raw.media_product_type),
    at: raw.timestamp ? Date.parse(raw.timestamp) || 0 : 0,
    reach: insights?.reach ?? 0,
    interactions: insights ? insights.interactions : fallbackInteractions,
    hasInsights: Boolean(insights),
  };
}

export type FormatStat = { count: number; avgReach: number; avgInteractions: number };
export type HourStat = { hour: number; avgInteractions: number; count: number };

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);
export const localHour = (ts: number) => new Date(ts + TZ).getUTCHours();

export function aggregateMedia(media: MediaStat[]): {
  byFormat: Record<Format, FormatStat>;
  byHour: HourStat[];
  topMedia: MediaStat[];
} {
  const byFormat = {} as Record<Format, FormatStat>;
  for (const f of ["reel", "carrossel", "foto"] as Format[]) {
    const group = media.filter((m) => m.format === f);
    byFormat[f] = {
      count: group.length,
      // Alcance médio só entre as mídias com insights (sem insight o alcance é desconhecido, não zero).
      avgReach: avg(group.filter((m) => m.hasInsights).map((m) => m.reach)),
      avgInteractions: avg(group.map((m) => m.interactions)),
    };
  }
  const hours = new Map<number, number[]>();
  for (const m of media) {
    if (!m.at) continue;
    const h = localHour(m.at);
    hours.set(h, [...(hours.get(h) ?? []), m.interactions]);
  }
  const byHour = [...hours.entries()]
    .map(([hour, xs]) => ({ hour, avgInteractions: avg(xs), count: xs.length }))
    .sort((a, b) => a.hour - b.hour);
  const topMedia = [...media].sort((a, b) => b.interactions - a.interactions || b.reach - a.reach).slice(0, 5);
  return { byFormat, byHour, topMedia };
}

/** Quanto um horário precisa render acima da média da página para ser chamado de "melhor". */
export const HOUR_LIFT_MIN = 1.2;

/**
 * Horários que o perfil REAL mostrou funcionar (para o bestSlot e o motivo do post): só horas com
 * amostra mínima, dentro de 8h–23h e pelo menos 20% acima da média da página, as 2 melhores.
 * Sem hora que se destaque, devolve vazio e vale a tabela do nicho (nada de "melhor" no empate).
 */
export function preferredHours(byHour: HourStat[] | undefined, minCount = 3): number[] {
  const all = byHour ?? [];
  const total = all.reduce((n, h) => n + h.count, 0);
  const pageAvg = total ? all.reduce((n, h) => n + h.avgInteractions * h.count, 0) / total : 0;
  return all
    .filter((h) => h.count >= minCount && h.hour >= 8 && h.hour <= 23 && h.avgInteractions >= pageAvg * HOUR_LIFT_MIN)
    .sort((a, b) => b.avgInteractions - a.avgInteractions)
    .slice(0, 2)
    .map((h) => h.hour);
}

/**
 * Erro #10 ("Application does not have permission") nos insights = o token não tem a permissão de
 * insights (Facebook Login: instagram_manage_insights + pages_read_engagement; Instagram Login:
 * instagram_business_manage_insights). Não é post antigo nem álbum: é o token.
 */
export function isInsightsPermissionError(message: string): boolean {
  return /\(#10\)|"code":\s*10\b|does not have permission/i.test(message);
}

export const INSIGHTS_PERMISSION_WARNING =
  "Token do Instagram sem permissão de insights (instagram_manage_insights + pages_read_engagement; no Instagram Login, instagram_business_manage_insights): alcance, salvamentos e visualizações reais não chegam. Curtidas e comentários reais, sim.";

/** Curtidas e comentários públicos da mídia (campos like_count/comments_count, só instagram_basic). */
export const basicCounts = (m: Pick<RawMedia, "like_count" | "comments_count">) => ({
  likes: num(m.like_count),
  comments: num(m.comments_count),
});

// ---------- Publicação ----------

export function parsePublishingLimit(res: unknown): { used: number; total: number } {
  const row = (res as { data?: Array<{ quota_usage?: unknown; config?: { quota_total?: unknown } }> })?.data?.[0];
  const total = num(row?.config?.quota_total) || DEFAULT_PUBLISH_QUOTA;
  return { used: num(row?.quota_usage), total };
}

export type PublishPlan =
  | { kind: "reel"; videoUrl: string }
  | { kind: "image"; imageUrl: string }
  | { kind: "carousel"; imageUrls: string[] }
  | { kind: "none"; reason: string };

const isPublicUrl = (u: string | null | undefined): u is string => Boolean(u && /^https:\/\//.test(u));

/** Feed aceita proporção entre 4:5 e 1,91:1 — 9:16 só vai como Reel. */
export const feedAspectOk = (aspect?: string) => aspect !== "9:16";

/**
 * O que publicar: Reel usa o MP4 renderizado; post com slides do editor usa os JPEGs exportados
 * (1 → IMAGE, 2+ → CAROUSEL). Sem material publicável, devolve o motivo (nunca publica outra coisa).
 */
export function publishPlan(post: {
  format: Format;
  render: { status: string; url?: string };
  slides?: unknown[];
  aspect?: string;
  slideImageUrls?: Array<string | null>;
  imageTakeUrls?: Array<string | null>;
  /** Gancho e textos dos cortes: se houver texto, foto crua (sem o texto gravado) nunca vai ao ar. */
  hook?: string;
  takes?: Array<{ overlay: string }>;
}): PublishPlan {
  if (post.format === "reel") {
    if (post.render.status === "pronto" && isPublicUrl(post.render.url)) return { kind: "reel", videoUrl: post.render.url };
    return { kind: "none", reason: "o vídeo do Reel ainda não foi gerado (precisa do Shotstack)" };
  }
  let urls: string[];
  if (post.slides?.length) {
    if (!feedAspectOk(post.aspect)) return { kind: "none", reason: "slides em 9:16 não entram no feed. Troque para 4:5 ou 1:1 no editor" };
    const images = post.slideImageUrls ?? [];
    if (images.length !== post.slides.length || !images.every(isPublicUrl)) {
      return { kind: "none", reason: "as imagens dos slides não foram geradas. Abra em Posts e aprove de novo" };
    }
    urls = images as string[];
  } else {
    // Post de feed sem slides gerados: as fotos cruas perderiam o gancho e os textos que a prévia mostra.
    if (feedHasText(post)) return { kind: "none", reason: "as imagens com o texto ainda não foram geradas. Aprove de novo em Posts" };
    urls = (post.imageTakeUrls ?? []).filter(isPublicUrl);
    if (!urls.length) return { kind: "none", reason: "nenhuma imagem pública para publicar" };
  }
  urls = urls.slice(0, CAROUSEL_MAX);
  return urls.length === 1 ? { kind: "image", imageUrl: urls[0] } : { kind: "carousel", imageUrls: urls };
}

/** O post tem texto para aparecer por cima das fotos (gancho ou texto de algum corte)? */
export function feedHasText(post: { hook?: string; takes?: Array<{ overlay: string }> }): boolean {
  return Boolean(post.hook?.trim()) || (post.takes ?? []).some((t) => t.overlay.trim());
}

/**
 * M2: erro da Graph API ("Instagram HTTP 400: {"error":…}") em texto de dono, sem ponto final. O texto
 * cru vai só para o log da execução; o que aparece em Posts, na Hoje e no chat é este.
 */
export function instagramErrorText(raw: string): string {
  const m = raw.toLowerCase();
  const code = /"code"\s*:\s*(\d+)/.exec(raw)?.[1];
  if (code === "190" || /access token|session has expired|token.*expir/.test(m))
    return "a conexão com o Instagram expirou. Reconecte o Instagram em Integrações e tente de novo";
  if (code === "10" || code === "200" || code === "803" || /permission|permiss/.test(m))
    return "falta permissão para publicar no Instagram. Reconecte em Integrações e aceite todas as permissões";
  if (code === "4" || code === "17" || code === "32" || code === "613" || code === "9" || /rate limit|too many|limite de uso|http 429/.test(m))
    return "o Instagram pediu uma pausa (muitas chamadas seguidas). Tente publicar de novo daqui a pouco";
  if (code === "36003" || code === "36000" || code === "9004" || code === "2207026" || /aspect ratio|\bmedia\b|\bimage\b|\bvideo\b|dimension|\bformat\b/.test(m))
    return "o Instagram recusou a mídia (formato ou tamanho). Abra o post em Posts, gere as imagens ou o vídeo de novo e aprove";
  if (/tempo esgotado|falha de rede|timeout|http 5\d\d/.test(m)) return "o Instagram não respondeu agora. Tente publicar de novo em alguns minutos";
  // Mensagens nossas (já em português de dono) passam; o resto técnico vira um texto genérico.
  if (/http \d{3}|[{}]|error|exception/.test(m))
    return "o Instagram recusou a publicação. Tente de novo em Posts; se continuar, reconecte o Instagram em Integrações";
  return raw.replace(/[.!\s]+$/, "");
}

/**
 * A10: post de feed (foto/carrossel) que ainda precisa dos JPEGs com o texto antes de publicar: slides sem
 * todas as imagens, ou post da Nina sem slides mas com gancho/texto por cima das fotos. Reel nunca.
 */
export function feedImagesMissing(post: {
  format: string;
  slides?: unknown[];
  slideImages?: unknown[];
  hook?: string;
  takes?: Array<{ overlay: string }>;
}): boolean {
  if (post.format === "reel") return false;
  if (post.slides?.length) return (post.slideImages?.length ?? 0) !== post.slides.length;
  return feedHasText(post);
}

export const captionWithTags = (caption: string, hashtags: string[]) => (hashtags.length ? `${caption}\n\n${hashtags.join(" ")}` : caption);

/** Corpos dos POSTs em /{ig-user}/media. Filhos do carrossel não levam legenda. */
export const imagePayload = (imageUrl: string, caption: string) => ({ image_url: imageUrl, caption });
/**
 * Capa do Reel (grade do perfil): o quadro 0 é o começo da animação do gancho, ainda sem texto. Em 1,2 s
 * o gancho e o texto do 1º corte já estão inteiros na tela (composição do Estúdio).
 */
export const REEL_COVER_MS = 1200;
export const reelPayload = (videoUrl: string, caption: string) => ({
  media_type: "REELS",
  video_url: videoUrl,
  caption,
  thumb_offset: String(REEL_COVER_MS),
});
export const carouselChildPayload = (imageUrl: string) => ({ image_url: imageUrl, is_carousel_item: true });
export function carouselPayload(childIds: string[], caption: string) {
  if (childIds.length < 2) throw new Error("Carrossel precisa de pelo menos 2 imagens.");
  if (childIds.length > CAROUSEL_MAX) throw new Error(`Carrossel aceita no máximo ${CAROUSEL_MAX} itens.`);
  return { media_type: "CAROUSEL", children: childIds.join(","), caption };
}

/** Mesmo texto de perfil que a Nina usa na trava anti-promessa (objetivo + CTAs + ofertas da base). */
/**
 * M3: por padrão só as ofertas públicas (post, plano, FAQ, convite). `serviceRules`: inclui a regra de
 * atendimento ("cortesia para quem teve problema"), que só vale na resposta a avaliação (Lia/Escuta).
 */
export function profileTextOf(
  business: { goal: string; ctas: unknown },
  knowledge: Array<{ kind: string; text: string; audience?: KnowledgeAudience }>,
  opts: { serviceRules?: boolean } = {},
): string {
  return `${business.goal} ${JSON.stringify(business.ctas)} ${knowledge
    .filter((k) => k.kind === "oferta" && (opts.serviceRules || !isServiceRule(k)))
    .map((k) => k.text)
    .join(" ")}`;
}

/**
 * Trava final antes de publicar: promessa comercial que o dono não cadastrou bloqueia.
 * (Clichê é só aviso no editor; não impede a publicação.)
 */
type GatedPost = {
  caption: string;
  hook: string;
  hashtags: string[];
  takes: Array<{ overlay: string }>;
  slides?: Array<{ layers: Array<{ kind?: string; text?: string }> }>;
};

/** Só o que vai ao ar: post com slides publica legenda + textos dos slides; senão, legenda + gancho + textos dos cortes. */
export function publishTextOf(post: GatedPost): string {
  const visual = post.slides?.length
    ? post.slides.flatMap((s) => s.layers.flatMap((l) => (l.text === undefined ? [] : [l.text])))
    : [post.hook, ...post.takes.map((t) => t.overlay)];
  // Uma linha por peça: a trava lê frase a frase e não junta o fim da legenda com o gancho.
  return [post.caption, post.hashtags.join(" "), ...visual].join("\n");
}

export function publishGate(post: GatedPost, profileText: string): string | null {
  const promises = inventedPromises(publishTextOf(post), profileText);
  return promises.length
    ? `Publicação bloqueada: o texto cita ${promises.map((p) => `"${p}"`).join(", ")}, que não está nas ofertas cadastradas. Edite ou cadastre a oferta e aprove de novo.`
    : null;
}

// ---------- Idempotência da publicação ----------

/** Containers da Graph API expiram em 24h: tentativa mais velha que isso nunca vai ser publicada. */
export const CONTAINER_TTL_MS = 24 * 60 * 60 * 1000;

export type RecoveryInput = {
  /** status_code do container (undefined = não deu para ler). */
  containerStatus?: string;
  /** Mídias recentes do perfil (undefined = não deu para ler). */
  recentMedia?: Array<{ id: string; caption?: string; timestamp?: string }>;
  caption: string;
  attemptAt: number;
  now: number;
  /** O conteúdo (legenda + mídias) ainda é o mesmo do container criado? */
  contentMatches?: boolean;
};

export type RecoveryDecision =
  | { action: "already_published"; mediaId: string | null }
  | { action: "publish_existing" }
  | { action: "recreate" }
  | { action: "wait"; reason: string };

const captionKey = (c: string | undefined) =>
  corta((c ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase(), 80);

/**
 * Retomada de uma publicação interrompida (já existe container criado). Regra: NUNCA publicar duas
 * vezes. Na dúvida, espera; só recria quando o container comprovadamente morreu (ERROR/EXPIRED/24h).
 */
export function decidePublishRecovery(input: RecoveryInput): RecoveryDecision {
  const key = captionKey(input.caption);
  const match = input.recentMedia?.find((m) => {
    const at = m.timestamp ? Date.parse(m.timestamp) : NaN;
    return key.length > 0 && captionKey(m.caption) === key && (!Number.isFinite(at) || at >= input.attemptAt - 5 * 60000);
  });
  if (match) return { action: "already_published", mediaId: match.id };
  if (input.containerStatus === "PUBLISHED") return { action: "already_published", mediaId: null };
  if (input.containerStatus === "ERROR" || input.containerStatus === "EXPIRED") return { action: "recreate" };
  // O dono editou depois da tentativa: o container velho nunca vai ao ar.
  if (input.contentMatches === false) return { action: "recreate" };
  if (input.now - input.attemptAt > CONTAINER_TTL_MS) return { action: "recreate" };
  if (input.recentMedia === undefined) return { action: "wait", reason: "não deu para conferir as publicações recentes do perfil" };
  if (input.containerStatus === "FINISHED") return { action: "publish_existing" };
  if (input.containerStatus === "IN_PROGRESS") return { action: "wait", reason: "o Instagram ainda está processando a mídia" };
  return { action: "wait", reason: "não deu para ler o estado da mídia no Instagram" };
}

/** Chave do conteúdo publicado (legenda + mídias): muda quando o dono edita o post. */
export function publishContentKey(caption: string, plan: Exclude<PublishPlan, { kind: "none" }>): string {
  const urls = plan.kind === "reel" ? [plan.videoUrl] : plan.kind === "image" ? [plan.imageUrl] : plan.imageUrls;
  const raw = `${captionKey(caption)}|${urls.map((u) => u.split("?")[0]).join(",")}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
