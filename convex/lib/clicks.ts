// Link de WhatsApp rastreado (/r/[code]): regras puras de contagem honesta.
// Usado no route handler do Next (hash do visitante, que nunca sai da Vercel com o IP cru) e no Convex
// (filtros de bot, prefetch, duplicado e rajada). Sem dependências: roda em Node, Edge e no runtime do Convex.
import { isFoodNiche } from "./niche";
import { isPlaceholderPhone, corta } from "./text";

const BOT_UA =
  /WhatsApp\/|facebookexternalhit|Facebot|TelegramBot|Slackbot|Twitterbot|Discordbot|LinkedInBot|Googlebot|bingbot|Applebot|SkypeUriPreview|curl|wget|python-requests|HeadlessChrome|bot\b|crawler|spider|preview/i;

/** Robôs e geradores de prévia (o WhatsApp busca a URL assim que o link é colado numa conversa). */
export function isBot(ua: string | null | undefined): string | null {
  const text = (ua ?? "").trim();
  if (!text) return "sem-ua";
  const m = BOT_UA.exec(text);
  return m ? m[0].replace(/\/$/, "") : null;
}

/** HEAD e prefetch do navegador nunca contam como clique. */
export function isPrefetch(input: { method: string; purpose?: string | null; secPurpose?: string | null; xMoz?: string | null }): boolean {
  if (input.method.toUpperCase() === "HEAD") return true;
  return [input.purpose, input.secPurpose, input.xMoz].some((h) => /prefetch|prerender/i.test(h ?? ""));
}

export const DUP_WINDOW_MS = 30 * 60 * 1000;
export const RATE_PER_MINUTE = 30;

/**
 * Decide se o clique conta. `lastSameVisitorAt` = último clique contado do mesmo visitante NESTE link;
 * `countedLastMinute` = cliques contados no link no último minuto.
 */
export function shouldCount(input: { lastSameVisitorAt?: number | null; countedLastMinute: number; now: number }): {
  counted: boolean;
  reason?: string;
} {
  if (input.lastSameVisitorAt != null && input.now - input.lastSameVisitorAt < DUP_WINDOW_MS) return { counted: false, reason: "dup<30min" };
  if (input.countedLastMinute >= RATE_PER_MINUTE) return { counted: false, reason: "rate" };
  return { counted: true };
}

/** Dia em Brasília (UTC−3, sem horário de verão desde 2019): "2026-11-30". */
export function brDay(ts: number): string {
  return new Date(ts - 3 * 3600000).toISOString().slice(0, 10);
}

/**
 * Visitante pseudonimizado: HMAC-SHA256(sal + dia, ip + ua), 16 hex. O sal muda por dia, então não dá
 * para seguir a pessoa entre dias nem reverter o hash. O IP cru nunca é guardado.
 */
export async function visitorHash(ip: string, ua: string, day: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(`${salt}:${day}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${ip}|${ua}`)));
  return Array.from(sig.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** IP calculado pela plataforma (`x-real-ip` na Vercel) antes de x-forwarded-for; assim um XFF forjado não reinicia rate limit. */
export function clientIp(forwardedFor: string | null | undefined, realIp: string | null | undefined): string {
  const real = (realIp ?? "").trim();
  if (real) return real;
  return (forwardedFor ?? "").split(",")[0]?.trim() || "0.0.0.0";
}

export function deviceOf(ua: string | null | undefined): "mobile" | "desktop" | "outro" {
  const text = ua ?? "";
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(text)) return "mobile";
  if (/Windows NT|Macintosh|X11|Linux x86_64|CrOS/i.test(text)) return "desktop";
  return "outro";
}

/** Só dígitos, com DDI 55 quando faltar (número brasileiro de 10 ou 11 dígitos). */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}

/** Destino do clique: wa.me com a mensagem pronta, ou a página de exemplo quando o número é de mentira. */
export function waUrl(phone: string | undefined | null, message: string): { kind: "whatsapp"; url: string } | { kind: "exemplo" } {
  if (!phone || isPlaceholderPhone(phone)) return { kind: "exemplo" };
  return { kind: "whatsapp", url: `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(message)}` };
}

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const CODE_RE = /^[0-9A-Za-z]{7}$/;

/** 7 caracteres base62 aleatórios (crypto.getRandomValues, rejeição para não enviesar). Nunca sequencial. */
export function newCode(): string {
  let out = "";
  while (out.length < 7) {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b < 248 && out.length < 7) out += ALPHABET[b % 62];
    }
  }
  return out;
}

/** Mensagem pré-preenchida com o código (o dono atribui a conversa ao post na mão). */
// A7: "quero pedir" só para comida; salão, loja e serviço recebem "quero saber mais / agendar".
// Sem nicho (chamadas antigas) fica o texto de comida.
export function linkMessage(input: { origin: "post" | "acao" | "bio"; title?: string; code: string; niche?: string }): string {
  const title = corta((input.title ?? "").replace(/["\n\r]/g, " ").replace(/\s+/g, " ").trim(), 60);
  const food = input.niche === undefined || isFoodNiche(input.niche);
  if (input.origin === "post" && title)
    return `Oi! Vi o post "${title}" e ${food ? "quero pedir" : "quero saber mais"} (cód. ${input.code})`;
  if (input.origin === "acao" && title) return `Oi! Quero falar sobre: ${title} (cód. ${input.code})`;
  return `Oi! Vim pelo link da bio e ${food ? "quero fazer um pedido" : "quero saber mais ou agendar"} (cód. ${input.code})`;
}

/** Comparação em tempo constante (segredo compartilhado Vercel ↔ Convex). */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i % (x.length || 1)] ?? 0) ^ (y[i % (y.length || 1)] ?? 0);
  return diff === 0 && x.length > 0;
}

/** Série diária dos últimos `days` dias (inclui dias zerados), mais antigo primeiro. */
export function dailySeries(rows: Array<{ day: string; counted: boolean }>, now: number, days: number): Array<{ day: string; clicks: number }> {
  const out: Array<{ day: string; clicks: number }> = [];
  for (let i = days - 1; i >= 0; i--) out.push({ day: brDay(now - i * 86400000), clicks: 0 });
  const index = new Map(out.map((d, i) => [d.day, i]));
  for (const r of rows) {
    const i = index.get(r.day);
    if (r.counted && i !== undefined) out[i].clicks += 1;
  }
  return out;
}
