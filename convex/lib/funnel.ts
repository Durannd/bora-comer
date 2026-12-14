// Funil de aquisição/ativação: regras PURAS de sanitização (sem runtime Convex — roda em Node, Edge e testes).
// A escrita real é sempre server-side (convex/funnel.ts); o cliente é só mensageiro e nunca é confiável.
//
// Filosofia igual à dos cliques rastreados: nada de IP, user-agent cru, e-mail ou nome. Os únicos valores
// guardados são TOKENS de campanha reduzidos a caracteres de máquina — qualquer coisa com jeito de dado
// pessoal ("@", espaços livres, comprimento exagerado) é descartada inteira, não apenas cortada.

export const FUNNEL_EVENT_NAMES = [
  "demo_enter",
  "business_created",
  "first_source_sync",
  "first_media_ready",
  "first_plan_created",
  "checkout_started",
  "sale_closed",
] as const;
export type FunnelEventName = (typeof FUNNEL_EVENT_NAMES)[number];

/** Marcos de ativação persistidos por derive-and-sync (um de cada por negócio, idempotente). */
export const MILESTONE_NAMES: readonly FunnelEventName[] = ["first_source_sync", "first_media_ready", "first_plan_created"];

export type AcquisitionProps = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  referrerDomain?: string;
  step?: string;
  businessType?: string;
};

const TOKEN_MAX = 80;
const DOMAIN_MAX = 100;

/**
 * Token de campanha (utm_*, step): minúsculo, só caracteres de máquina [a-z0-9._~+-].
 * Descarta o valor INTEIRO quando tem "@" (cara de e-mail) ou passa do teto depois de limpo —
 * um token sujo não deve virar rótulo quebrado no relatório.
 */
export function cleanToken(input: unknown, max = TOKEN_MAX): string | undefined {
  if (typeof input !== "string") return undefined;
  const raw = input.trim().toLowerCase();
  if (!raw || raw.length > max * 2 || raw.includes("@")) return undefined;
  const cleaned = raw
    .replace(/[^a-z0-9._~+-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-+.~]+|[-+.~]+$/g, "")
    .slice(0, max);
  return cleaned || undefined;
}

const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
// Domínio plausível: rótulos alfanuméricos/hífen com ao menos um ponto e TLD de 2+ letras (com.br conta).
const DOMAIN_RE = /^(?=.{1,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/**
 * Domínio de referrer: aceita domínio nu ou URL completa e devolve SÓ o host (minúsculo, sem "www.",
 * sem porta, sem caminho e sem query — caminho e query de referrer costumam carregar dados pessoais).
 * IPs (v4/v6) e qualquer coisa inválida voltam undefined: o funil não guarda endereço de rede.
 */
export function cleanReferrerDomain(input: unknown): string | undefined {
  if (typeof input !== "string") return undefined;
  const raw = input.trim().toLowerCase();
  if (!raw || raw.length > 400) return undefined;
  if (raw.includes("@")) return undefined; // userinfo em URL nunca é domínio legítimo de referrer aqui
  let host: string;
  if (raw.includes("://")) {
    try {
      host = new URL(raw).hostname;
    } catch {
      return undefined;
    }
  } else {
    // Domínio nu que ainda traz caminho/query colado: corta fora antes de validar.
    host = raw.split(/[/?#]/, 1)[0];
  }
  host = host.replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.$/, "");
  if (!host || host.length > DOMAIN_MAX) return undefined;
  if (IPV4_RE.test(host) || host.includes(":") || host === "localhost") return undefined;
  if (!DOMAIN_RE.test(host)) return undefined;
  return host;
}

type RawAcquisition = Record<string, unknown> | null | undefined;

/**
 * Sanitiza o pacote de aquisição vindo do cliente. Só as chaves conhecidas passam (qualquer extra,
 * ex.: `ref` ou invenção do cliente, cai fora aqui). Objeto vazio vira undefined — não grava props à toa.
 */
export function sanitizeAcquisition(raw: RawAcquisition): AcquisitionProps | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: AcquisitionProps = {};
  const utmSource = cleanToken(raw.utm_source);
  const utmMedium = cleanToken(raw.utm_medium);
  const utmCampaign = cleanToken(raw.utm_campaign);
  const referrerDomain = cleanReferrerDomain(raw.referrerDomain);
  if (utmSource) out.utm_source = utmSource;
  if (utmMedium) out.utm_medium = utmMedium;
  if (utmCampaign) out.utm_campaign = utmCampaign;
  if (referrerDomain) out.referrerDomain = referrerDomain;
  return Object.keys(out).length ? out : undefined;
}

/** Passo do funil em props (ex.: origem do marco), mesmo regime dos tokens de campanha. */
export function cleanStep(input: unknown): string | undefined {
  return cleanToken(input, 40);
}

/** businessType em props: vale só o vocabulário conhecido do produto. */
export function cleanBusinessType(input: unknown): string | undefined {
  return input === "alimentacao" || input === "produtos_fisicos" || input === "servicos" ? input : undefined;
}
