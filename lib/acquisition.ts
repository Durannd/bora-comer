// Aquisição no cliente: captura UTM/referrer da PRIMEIRA chegada com campanha e guarda em sessionStorage
// (sem PII — só tokens de máquina e o domínio do referrer, nunca a URL inteira com path/query).
// O servidor sanitiza tudo de novo antes de gravar (convex/lib/funnel): aqui é só transporte.
//
// Limitação conhecida: sessionStorage morre com a aba. Se o link mágico abrir em OUTRA aba (fluxo comum
// de e-mail), a atribuição se perde — aceito de propósito: atribuição é best-effort e a privacidade
// agradece. Nada de localStorage nem cookie de rastreamento.

export type Acquisition = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  ref?: string;
  referrerDomain?: string;
};

const KEY = "boca.acquisition";
const MAX_LEN = 200;

const clip = (value: string | null): string | undefined => {
  const clean = (value ?? "").trim().slice(0, MAX_LEN);
  return clean || undefined;
};

/**
 * Extrai o pacote de aquisição de uma query string + referrer. Puro (testável em Node):
 * `search` vem de location.search, `referrer` de document.referrer, `ownHost` de location.hostname.
 * Referrer do próprio site não conta (navegação interna); do referrer só sai o DOMÍNIO.
 * Devolve null quando não há nada de campanha/origem — acesso direto não grava nada.
 */
export function extractAcquisition(search: string, referrer: string, ownHost: string): Acquisition | null {
  const params = new URLSearchParams(search);
  const out: Acquisition = {};
  const utmSource = clip(params.get("utm_source"));
  const utmMedium = clip(params.get("utm_medium"));
  const utmCampaign = clip(params.get("utm_campaign"));
  const ref = clip(params.get("ref"));
  if (utmSource) out.utm_source = utmSource;
  if (utmMedium) out.utm_medium = utmMedium;
  if (utmCampaign) out.utm_campaign = utmCampaign;
  if (ref) out.ref = ref;
  const refClean = (referrer ?? "").trim();
  if (refClean) {
    try {
      const host = new URL(refClean).hostname.replace(/^www\./i, "").toLowerCase();
      const own = ownHost.replace(/^www\./i, "").toLowerCase();
      if (host && host !== own) out.referrerDomain = host.slice(0, MAX_LEN);
    } catch {
      // Referrer inválido: simplesmente não entra.
    }
  }
  return Object.keys(out).length ? out : null;
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null; // modo privado agressivo: sem captura, sem erro na cara do usuário
  }
}

/**
 * Captura a aquisição da página atual, primeira com campanha/origem vence (first-touch):
 * uma vez gravada, visitas seguintes — com ou sem UTM — não sobrescrevem. Chamada no SignInScreen
 * (a porta de entrada de quem não está logado).
 */
export function captureAcquisition(): void {
  const store = storage();
  if (!store) return;
  try {
    if (store.getItem(KEY)) return;
    const found = extractAcquisition(window.location.search, document.referrer, window.location.hostname);
    if (found) store.setItem(KEY, JSON.stringify(found));
  } catch {
    // quota/modo privado: segue sem atribuição
  }
}

/** Pacote capturado (ou undefined). Vai junto no createBusiness/joinDemo; o servidor valida e limpa. */
export function readAcquisition(): Acquisition | undefined {
  const store = storage();
  if (!store) return undefined;
  try {
    const raw = store.getItem(KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return undefined;
    // Remonta só com as chaves conhecidas: o que vai para a mutation é exatamente o contrato dela,
    // mesmo se alguém editar o sessionStorage na mão (o servidor ainda sanitiza de novo, claro).
    const source = parsed as Record<string, unknown>;
    const out: Acquisition = {};
    for (const key of ["utm_source", "utm_medium", "utm_campaign", "ref", "referrerDomain"] as const) {
      const value = source[key];
      if (typeof value === "string" && value.trim()) out[key] = value.slice(0, MAX_LEN);
    }
    return Object.keys(out).length ? out : undefined;
  } catch {
    return undefined;
  }
}
