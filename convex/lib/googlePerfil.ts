// Google Perfil da Empresa: o único lugar que sabe qual API do Google lê e responde as avaliações.
//
// Escolha (21/12/2026): v4.9 (mybusiness.googleapis.com). A Reviews API nova só existe em v1alpha, e a própria
// documentação pede para não usar alpha em produção (content/api-versions); a v4.9 segue sem data de fim
// (content/reviews-migration). O nome guardado no Ravi é o da nova (locations/x/reviews/y): trocar mexe só aqui.
import { corta } from "./text";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CONTAS_URL = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";
const LOCAIS_URL = "https://mybusinessbusinessinformation.googleapis.com/v1";
const AVALIACOES_URL = "https://mybusiness.googleapis.com/v4";

export const GOOGLE_ESCOPO = "https://www.googleapis.com/auth/business.manage";
/** Limite do Google para o texto da resposta, em bytes (referência da v4.9, ReviewReply.comment). */
export const RESPOSTA_MAX_BYTES = 4096;
/** Quantos negócios cabem na escolha. */
export const LOCAIS_MAX = 50;

export type GoogleErroTipo = "reconectar" | "sem_permissao" | "nao_achou" | "limite" | "recusado" | "fora";
/** Só o tipo e o status: o corpo do Google nunca vai para log nem para a tela. */
export class GoogleErro extends Error {
  constructor(
    readonly tipo: GoogleErroTipo,
    detalhe: string,
  ) {
    super(detalhe);
  }
}

const TIPO: Record<number, GoogleErroTipo> = { 400: "recusado", 401: "reconectar", 403: "sem_permissao", 404: "nao_achou", 429: "limite" };

async function pedir<T>(oque: string, url: string, init: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const body = (await res.json().catch(() => ({}))) as T & { error?: unknown };
    if (res.ok) return body;
    // Renovação recusada: o dono tirou o acesso ou ele venceu.
    const venceu = url === TOKEN_URL && body.error === "invalid_grant";
    throw new GoogleErro(venceu ? "reconectar" : (TIPO[res.status] ?? "fora"), `Google (${oque}): HTTP ${res.status}`);
  } catch (e) {
    if (e instanceof GoogleErro) throw e;
    throw new GoogleErro("fora", `Google (${oque}): sem resposta`);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Login ----------

export function googleApp(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function urlDeLogin(clientId: string, redirectUri: string, state: string): string {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_ESCOPO,
    // offline + consent: sem os dois o Google pode não mandar a chave que renova o acesso.
    access_type: "offline",
    prompt: "consent select_account",
    state,
  }).toString();
  return url.toString();
}

type Tokens = { access_token?: string; refresh_token?: string; scope?: string };
const pedirToken = (oque: string, campos: Record<string, string>) => {
  const app = googleApp();
  if (!app) throw new GoogleErro("fora", "Google: login não configurado");
  return pedir<Tokens>(oque, TOKEN_URL, { method: "POST", body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, ...campos }) });
};

export async function trocarCodigo(code: string, redirectUri: string): Promise<{ acesso: string; renovacao: string }> {
  const t = await pedirToken("login", { grant_type: "authorization_code", code, redirect_uri: redirectUri });
  // A pessoa pode desmarcar a permissão na tela do Google.
  if (!t.scope?.split(" ").includes(GOOGLE_ESCOPO)) throw new GoogleErro("sem_permissao", "Google (login): permissão não marcada");
  if (!t.access_token || !t.refresh_token) throw new GoogleErro("fora", "Google (login): resposta incompleta");
  return { acesso: t.access_token, renovacao: t.refresh_token };
}

/** Acesso curto, pedido na hora do uso e nunca guardado. */
export async function renovarAcesso(renovacao: string): Promise<string> {
  const t = await pedirToken("renovação", { grant_type: "refresh_token", refresh_token: renovacao });
  if (!t.access_token) throw new GoogleErro("fora", "Google (renovação): resposta incompleta");
  return t.access_token;
}

export const revogarAcesso = (renovacao: string) => pedir("saída", REVOKE_URL, { method: "POST", body: new URLSearchParams({ token: renovacao }) });

// ---------- Negócios da conta ----------

export type LocalGoogle = { conta: string; local: string; nome: string; endereco: string; placeId?: string; mapsUrl?: string };

const comAcesso = (acesso: string, init: RequestInit = {}): RequestInit => ({ ...init, headers: { ...init.headers, Authorization: `Bearer ${acesso}` } });

type Location = {
  name?: string;
  title?: string;
  storefrontAddress?: { addressLines?: string[]; sublocality?: string; locality?: string; administrativeArea?: string };
  metadata?: { placeId?: string; mapsUri?: string };
};

/** Os negócios que a pessoa administra, direto ou por grupo, sem repetir. */
export async function listarLocais(acesso: string): Promise<LocalGoogle[]> {
  const contas: string[] = [];
  let pagina: string | undefined;
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({ pageSize: "20", ...(pagina ? { pageToken: pagina } : {}) });
    const r = await pedir<{ accounts?: Array<{ name?: string }>; nextPageToken?: string }>("contas", `${CONTAS_URL}?${q}`, comAcesso(acesso));
    for (const c of r.accounts ?? []) if (/^accounts\/[^/]+$/.test(c.name ?? "")) contas.push(c.name!);
    if (!(pagina = r.nextPageToken)) break;
  }
  const locais = new Map<string, LocalGoogle>();
  for (const conta of contas) {
    pagina = undefined;
    do {
      const q = new URLSearchParams({ pageSize: "100", readMask: "name,title,storefrontAddress,metadata", ...(pagina ? { pageToken: pagina } : {}) });
      const r: { locations?: Location[]; nextPageToken?: string } = await pedir("negócios", `${LOCAIS_URL}/${conta}/locations?${q}`, comAcesso(acesso));
      for (const l of r.locations ?? []) {
        if (!/^locations\/[^/]+$/.test(l.name ?? "") || locais.has(l.name!)) continue;
        const a = l.storefrontAddress;
        locais.set(l.name!, {
          conta,
          local: l.name!,
          nome: corta(l.title ?? "Sem nome", 160),
          endereco: corta([...(a?.addressLines ?? []), a?.sublocality, a?.locality, a?.administrativeArea].filter(Boolean).join(", "), 240),
          ...(l.metadata?.placeId ? { placeId: l.metadata.placeId } : {}),
          ...(l.metadata?.mapsUri ? { mapsUrl: l.metadata.mapsUri } : {}),
        });
        if (locais.size >= LOCAIS_MAX) return [...locais.values()];
      }
      pagina = r.nextPageToken;
    } while (pagina);
  }
  return [...locais.values()];
}

// ---------- Avaliações ----------

type ReviewV4 = {
  reviewId?: string;
  reviewer?: { displayName?: string };
  starRating?: string;
  comment?: string;
  createTime?: string;
  updateTime?: string;
  reviewReply?: { comment?: string; updateTime?: string; reviewReplyState?: string };
  reviewReplyUrl?: string;
};
export type AvaliacaoGoogle = {
  /** locations/{local}/reviews/{avaliação} */
  nome: string;
  autor: string;
  nota?: number;
  texto: string;
  criada: string;
  mudou: string;
  link?: string;
  resposta?: { texto: string; quando?: string; recusada: boolean };
};
const NOTA: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

type Alvo = Pick<LocalGoogle, "conta" | "local">;

/** Uma página (50, o máximo do Google), das que mudaram por último para as mais antigas. */
export async function lerPagina(acesso: string, { conta, local }: Alvo, pagina?: string) {
  const q = new URLSearchParams({ pageSize: "50", orderBy: "updateTime desc", ...(pagina ? { pageToken: pagina } : {}) });
  const r = await pedir<{ reviews?: ReviewV4[]; averageRating?: number; totalReviewCount?: number; nextPageToken?: string }>(
    "avaliações",
    `${AVALIACOES_URL}/${conta}/${local}/reviews?${q}`,
    comAcesso(acesso),
  );
  const itens = (r.reviews ?? []).flatMap((v): AvaliacaoGoogle[] => {
    if (!v.reviewId || !v.createTime) return [];
    const resposta = v.reviewReply?.comment;
    return [
      {
        nome: `${local}/reviews/${v.reviewId}`,
        autor: v.reviewer?.displayName ?? "",
        nota: NOTA[v.starRating ?? ""],
        texto: v.comment ?? "",
        criada: v.createTime,
        mudou: v.updateTime ?? v.createTime,
        link: v.reviewReplyUrl,
        ...(resposta ? { resposta: { texto: resposta, quando: v.reviewReply?.updateTime, recusada: v.reviewReply?.reviewReplyState === "REJECTED" } } : {}),
      },
    ];
  });
  return { itens, media: r.averageRating, total: r.totalReviewCount, proxima: r.nextPageToken };
}

const urlDaAvaliacao = (conta: string, nome: string) => `${AVALIACOES_URL}/${conta}/${nome.split("/").map(encodeURIComponent).join("/")}`;

/** A resposta que já está no Google, ou null. */
export async function lerResposta(acesso: string, conta: string, nome: string): Promise<string | null> {
  return (await pedir<ReviewV4>("avaliação", urlDaAvaliacao(conta, nome), comAcesso(acesso))).reviewReply?.comment ?? null;
}

/** Cria ou troca a resposta: repetir a mesma chamada não gera uma segunda. */
export async function publicarResposta(acesso: string, conta: string, nome: string, texto: string): Promise<void> {
  if (new TextEncoder().encode(texto).length > RESPOSTA_MAX_BYTES) throw new GoogleErro("recusado", "Google (resposta): texto grande demais");
  await pedir("resposta", `${urlDaAvaliacao(conta, nome)}/reply`, comAcesso(acesso, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ comment: texto }) }));
}
