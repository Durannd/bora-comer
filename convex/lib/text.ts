// Utilitários puros de texto/segurança compartilhados pelos agentes.

export const cut = (value: unknown, limit = 1500): string => (typeof value === "string" ? value.trim().slice(0, limit) : "");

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
