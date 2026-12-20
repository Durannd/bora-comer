// Utilitários puros de texto/segurança compartilhados pelos agentes.

/**
 * Corte por tamanho que nunca deixa meio emoji no fim: o Convex recusa a resposta inteira da função com meio
 * emoji dentro ("unexpected end of hex escape"). Texto de gente se corta sempre por aqui.
 */
export const corta = (text: string, limit: number): string => text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "");

export const cut = (value: unknown, limit = 1500): string => (typeof value === "string" ? corta(value.trim(), limit) : "");

/** Corte para texto exibido a pessoas: não parte palavra no meio e sinaliza a omissão. */
export const cutWords = (value: unknown, limit = 1500): string => {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (text.length <= limit) return text;
  const hard = corta(text, Math.max(1, limit - 1));
  const lastSpace = hard.lastIndexOf(" ");
  const base = (lastSpace >= Math.floor(limit * 0.55) ? hard.slice(0, lastSpace) : hard).trimEnd().replace(/[\s,.;:!?—–-]+$/u, "");
  return `${base}…`;
};

export const repairTruncatedAtLimit = (value: unknown, limit: number): string => {
  if (typeof value !== "string") return "";
  const text = value.trimEnd();
  if (text.length < limit || /[.!?…]["”')\]]?$/u.test(text)) return value;
  const withoutTail = text.replace(/\s+\S+$/u, "").trimEnd();
  return `${withoutTail.length >= Math.floor(limit * 0.55) ? withoutTail : text}…`;
};

export const stringList = (value: unknown, max = 5, itemLimit = 300): string[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .slice(0, max)
        .map((item) => cut(item, itemLimit))
    : [];

export const clamp01 = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
};

/**
 * LGPD: nunca guardamos o nome de quem avaliou. Geramos um pseudônimo estável
 * (mesmo autor → mesmo pseudônimo) sem ser reversível para o nome original.
 */
export function pseudonymize(author: string, salt = "boca-a-boca"): string {
  let hash = 2166136261;
  const input = `${salt}:${author.trim().toLowerCase()}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `Cliente #${(hash >>> 0).toString(36).slice(0, 5).toUpperCase()}`;
}

/** Remove e-mails, telefones e @menções de textos públicos antes de armazenar. */
export function scrubPersonalData(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[e-mail]")
    .replace(/(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/g, "[telefone]")
    .replace(/(^|\s)@[\w.]{2,30}/g, "$1@[perfil]");
}

// Google (não reproduzimos avaliações do Maps) e plataformas cujos termos proíbem coleta automatizada.
const BLOCKED_HOSTS = [
  "google.com",
  "google.com.br",
  "maps.google.com",
  "instagram.com",
  "facebook.com",
  "ifood.com.br",
  "reclameaqui.com.br",
  "tripadvisor.com",
  "tripadvisor.com.br",
  "tiktok.com",
  "x.com",
  "twitter.com",
];

/** Só aceitamos fontes https e fora do Google (não reproduzimos avaliações do Maps). */
export function isAllowedSource(address: unknown): address is string {
  if (typeof address !== "string") return false;
  try {
    const url = new URL(address);
    const host = url.hostname.replace(/^www\./, "");
    return url.protocol === "https:" && !BLOCKED_HOSTS.some((b) => host === b || host.endsWith(`.${b}`));
  } catch {
    return false;
  }
}

/** Extrai JSON de uma resposta de LLM, tolerando cercas de código. */
export function parseJsonResponse<T = unknown>(raw: string): T {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "")
    .trim();
  return JSON.parse(trimmed) as T;
}

export function normalizeTag(tag: string): string {
  return tag
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const WHATSAPP_FALLBACK = "nosso WhatsApp do perfil";

/** Número de exemplo (ex.: "+55 41 99999-0000"): nunca pode ir para uma resposta pública. */
export function isPlaceholderPhone(phone: string | undefined | null): boolean {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 8) return true;
  const local = digits.slice(-8);
  return /9999-?0000/.test(phone ?? "") || /99990000$/.test(digits) || /^(\d)\1{7}$/.test(local) || local === "12345678";
}

/** O WhatsApp que pode ser citado no texto, ou null quando o cadastrado é de exemplo. */
export function ctaPhone(phone: string | undefined | null): string | null {
  return phone && !isPlaceholderPhone(phone) ? phone.trim() : null;
}

/** Como o texto cita o WhatsApp: "no WhatsApp +55…" ou "no nosso WhatsApp do perfil". */
export function whatsappRef(phone: string | undefined | null): string {
  const real = ctaPhone(phone);
  return real ? `WhatsApp ${real}` : WHATSAPP_FALLBACK;
}

function hasPriorWhatsappCta(before: string): boolean {
  return /(?:chama|chame|manda|mande|peça|peca|encomende|reserve|agende|fale|faz|faça)\b[^.!?\n]{0,160}\bwhats/iu.test(before);
}

export function dedupeWhatsappCtas(text: string): string {
  let out = text.replace(/\b(no|pelo)[ \t]+whatsapp\b([^.\n!?]{0,140}?)[ \t]+(?:pelo|no)[ \t]+nosso whatsapp do perfil/giu, (_m, prep: string, middle: string) => `${prep} ${WHATSAPP_FALLBACK}${middle}`);
  out = out.replace(/\b(no|pelo)[ \t]+nosso whatsapp\b([^.\n!?]{0,140}?)[ \t]+(?:pelo|no)[ \t]+nosso whatsapp do perfil/giu, (_m, prep: string, middle: string) => `${prep} ${WHATSAPP_FALLBACK}${middle}`);
  out = out.replace(
    /([.!?…][ \t]+|\n+)(?:[^\p{L}\p{N}\n]{0,8})?(?:chama|chame|manda|mande|peça|peca|encomende|reserve|agende|fale)\b[^.!?\n]{0,140}?\bwhatsapp\b[^.!?\n]{0,100}?(?=\n|$)/giu,
    (match, boundary: string, offset: number, all: string) => (hasPriorWhatsappCta(all.slice(0, offset)) ? boundary.trimEnd() : match),
  );
  return out;
}

/**
 * T8: depois de trocar o número de exemplo, a chamada pode sobrar sem verbo ("📲 no nosso WhatsApp do perfil",
 * "WhatsApp: nosso WhatsApp do perfil"). Linha (ou frase) que é só esse pedaço vira chamada inteira, com o
 * verbo da CTA do post ("Peça pelo…", "Chama no…").
 */
export function fixDanglingWhatsapp(text: string, ctaText = "", phone?: string | null): string {
  const verb = /^\s*(pe[çc]a|encomende|reserve|agende|chama|chame|fale|manda|mande)(?!\p{L})/iu.exec(ctaText)?.[1];
  const lead = verb ? verb.charAt(0).toUpperCase() + verb.slice(1).toLowerCase() : "Chama";
  const prep = /^(pe[çc]a|encomende|reserve|agende)$/i.test(lead) ? "pelo" : "no";
  let out = text
    .replace(
      /\b(chama|chame|manda|mande|peça|peca|encomende|reserve|agende|fale)\s+(?:no|pelo)\s+whatsapp\s+([^.\n!?]{2,90}?)\s+(?:pelo|no)\s+nosso whatsapp do perfil/giu,
      (_m, verb: string, middle: string) => {
        const prep = /^(peça|peca|encomende|reserve|agende)$/i.test(verb) ? "pelo" : "no";
        return `${verb} ${prep} ${WHATSAPP_FALLBACK} ${middle.trim()}`;
      },
    )
    // QA2 P-08: "Chama no WhatsApp: nosso WhatsApp do perfil" → "Chama no nosso WhatsApp do perfil".
    .replace(/\b(no|pelo)[ \t]+whatsapp[ \t]*:[ \t]*(?=nosso WhatsApp do perfil)/giu, "$1 ")
    // "pede o seu agora mesmo: nosso WhatsApp do perfil" (a frase já tem verbo) → "… agora mesmo pelo nosso WhatsApp do perfil".
    .replace(/(\p{L})[ \t]*:[ \t]*(?=nosso WhatsApp do perfil)/gu, (m, last: string, offset: number, all: string) =>
      /whatsapp$/i.test(all.slice(Math.max(0, offset - 7), offset + 1)) ? m : `${last} pelo `,
    );
  // Linha final que é só o pedaço ("\n\nnosso WhatsApp do perfil 📲") com a chamada já feita antes: sai a linha.
  // Só conta como chamada feita a que já nomeia o canal ("Sábado pede aquele mimo" não é chamada).
  const hasCta = (before: string) => /whats|\bzap\b|\bwpp\b|direct|\bdm\b|\d{4}-?\d{4}/i.test(before);
  const tail = /\n+[^\p{L}\p{N}\n]*(?:whatsapp:?[ \t]*)?(?:(?:no|pelo)[ \t]+)?nosso WhatsApp do perfil[^\p{L}\p{N}\n]*$/iu.exec(out);
  if (tail && hasCta(out.slice(0, tail.index))) out = out.slice(0, tail.index).trimEnd();
  // Começo do texto, da linha ou da frase; enfeite (emoji, seta) opcional antes e depois; "WhatsApp:" e "no/pelo" opcionais.
  const fragment = /(^|[.!?…][ \t]+|\n)([^\p{L}\p{N}\n]*?)(?:whatsapp:?[ \t]*)?(?:(?:no|pelo)[ \t]+)?(nosso WhatsApp do perfil)([^\p{L}\p{N}\n]*?)(?=\n|$)/giu;
  out = out.replace(fragment, (_m, before: string, deco: string, ref: string, end: string) => `${before}${deco}${lead} ${prep} ${ref}${end.trimEnd()}`);
  // Com número de verdade cadastrado, a chamada leva o número.
  out = dedupeWhatsappCtas(out);
  const real = ctaPhone(phone);
  return real ? out.replace(/(?:nosso )?WhatsApp do perfil/g, `WhatsApp ${real}`) : out;
}

/** Saneia texto gerado: troca qualquer número de exemplo que o modelo copie por "nosso WhatsApp do perfil". */
export function scrubPlaceholderPhones(text: string): string {
  return text
    .replace(/(?:no |pelo |pelo nosso |no nosso )?WhatsApp:?\s*(\(?\+?\d[\d\s().-]{7,}\d)/gi, (m, num: string) =>
      isPlaceholderPhone(num) ? (/^pelo/i.test(m) ? `pelo ${WHATSAPP_FALLBACK}` : `no ${WHATSAPP_FALLBACK}`) : m,
    )
    .replace(/\(?\+?\d[\d\s().-]{7,}\d/g, (num) => (isPlaceholderPhone(num) && /9999/.test(num.replace(/\D/g, "")) ? WHATSAPP_FALLBACK : num));
}

/** Frases de um texto, uma por item, sem perder a citação entre aspas no meio. */
export const splitFrases = (text: string): string[] =>
  text
    .split("\n")
    .flatMap((l) => l.split(/(?<=[.!?…]["”]?)\s+(?=[\p{Lu}\d"“¿¡\p{Extended_Pictographic}])/u))
    .map((s) => s.trim())
    .filter(Boolean);

/** Português escrito sem acento ("voce", "Sao Paulo", "tambem"). */
export const semAcentos = (text: string): boolean => /\b(?:voce|voces|nao|tambem|sao paulo|opcoes|atencao|proximo|horario|ate (?:as|o|a))\b/i.test(text);
