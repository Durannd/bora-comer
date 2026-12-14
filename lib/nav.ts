// Mapa de navegação do app: 7 seções, cada uma com as suas abas. Puro, sem React: menu lateral, barra do
// celular, "Mais" e abas de seção leem daqui. Aba pode ser uma rota (`/estudio`) ou a rota com `?aba=`
// (`/estudio?aba=parcerias`). As rotas antigas continuam valendo: redirecionam para o lugar novo (OLD_ROUTES).

export type SectionKey = "hoje" | "reputacao" | "estudio" | "inteligencia" | "vendas" | "copiloto" | "ajustes";
/** `short`: rótulo curto no celular (390 px), quando o longo não cabe com as outras abas. */
export type NavTab = { href: string; label: string; short?: string };
export type NavSection = {
  key: SectionKey;
  href: string;
  label: string;
  short?: string;
  tabs: NavTab[];
  /** Rotas fora do menu que ainda acendem a seção (ex.: a ficha de uma ordem de serviço). */
  also?: string[];
};

export const SECTIONS: NavSection[] = [
  { key: "hoje", href: "/", label: "Hoje", tabs: [], also: ["/ordens"] },
  { key: "reputacao", href: "/escuta", label: "Avaliações", tabs: [] },
  {
    key: "estudio",
    href: "/estudio",
    label: "Posts",
    tabs: [
      // S2: Posts (fila + agenda) · Fotos e vídeos · Identidade da Casa · Personagem · Parcerias.
      // `?aba=fila` e `?aba=calendario` (links antigos) continuam caindo em Posts.
      { href: "/estudio", label: "Posts" },
      { href: "/estudio?aba=biblioteca", label: "Fotos e vídeos", short: "Fotos" },
      { href: "/estudio?aba=identidade", label: "Identidade da Casa", short: "Identidade" },
      { href: "/estudio?aba=personagem", label: "Personagem" },
      { href: "/estudio?aba=parcerias", label: "Parcerias" },
    ],
  },
  {
    key: "inteligencia",
    href: "/inteligencia",
    label: "Oportunidades",
    tabs: [
      { href: "/inteligencia", label: "Resumo" },
      { href: "/inteligencia?aba=ias", label: "Presença nas IAs" },
      { href: "/inteligencia?aba=concorrentes", label: "Concorrentes" },
      { href: "/inteligencia?aba=tendencias", label: "Assuntos em alta" },
    ],
  },
  // Vendas (Ravi Close): carteira, catálogo e pedidos com checkout Solana. Sem abas — a página organiza
  // recebimento, catálogo e pedidos em seções próprias. A vitrine (/loja) e o checkout (/checkout) são
  // públicos, fora do shell, então não acendem a seção.
  { key: "vendas", href: "/vendas", label: "Vendas", tabs: [] },
  { key: "copiloto", href: "/copiloto", label: "Assistente", tabs: [] },
  {
    key: "ajustes",
    href: "/configuracoes",
    label: "Ajustes",
    tabs: [
      { href: "/configuracoes", label: "Meu negócio" },
      { href: "/configuracoes?aba=equipe", label: "Equipe" },
      { href: "/configuracoes?aba=agentes", label: "Agentes de IA" },
    ],
  },
];

/**
 * Rotas antigas → lugar novo (cada app/<rota>/page.tsx antiga só redireciona). Links já salvos no banco,
 * em e-mails e no copiloto continuam funcionando.
 */
export const OLD_ROUTES = {
  "/plano": "/#plano",
  "/ordens": "/",
  "/mercado": "/inteligencia?aba=concorrentes",
  "/visibilidade": "/inteligencia?aba=ias",
  "/tendencias": "/inteligencia?aba=tendencias",
  "/parcerias": "/estudio?aba=parcerias",
  "/equipe": "/configuracoes?aba=equipe",
  "/agentes": "/configuracoes?aba=agentes",
} as const;

/** `/` só casa com `/`; as demais casam com a própria rota e sub-rotas (`/estudio/x`), nunca com prefixo solto (`/estudiox`). */
export function matchesRoute(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Separa `/estudio?aba=parcerias` em rota e aba. */
export function splitTab(href: string): { path: string; aba: string | null } {
  const [path, query] = href.split("?");
  return { path, aba: query ? new URLSearchParams(query).get("aba") : null };
}

/**
 * Seção e aba ativas para a rota atual. Aba com `?aba=x` acende só com aquele `aba`; a aba sem `aba`
 * (a primeira) acende com qualquer outro valor — inclusive as abas internas da página (Estúdio: fila,
 * calendário, biblioteca). Fora do app (login, link curto, página pública) devolve null.
 */
export function sectionFor(pathname: string, aba?: string | null): { section: NavSection; tab: NavTab | null } | null {
  for (const section of SECTIONS) {
    const routes = [section.href, ...(section.also ?? [])];
    if (!section.tabs.length) {
      if (routes.some((r) => matchesRoute(pathname, r))) return { section, tab: null };
      continue;
    }
    const parsed = section.tabs.map((t) => ({ tab: t, ...splitTab(t.href) }));
    const own = new Set(parsed.map((p) => p.aba).filter(Boolean));
    const current = aba && own.has(aba) ? aba : null;
    const hit = parsed.find((p) => matchesRoute(pathname, p.path) && p.aba === current);
    if (hit) return { section, tab: hit.tab };
    if (routes.some((r) => matchesRoute(pathname, r))) return { section, tab: null };
  }
  return null;
}

/** Celular: 4 seções na barra de baixo; o resto (Vendas, Copiloto, Ajustes) fica em "Mais". */
export const MOBILE_MAIN: SectionKey[] = ["hoje", "reputacao", "estudio", "inteligencia"];

/**
 * Onde o botão "Atualizar análise" (ciclo da Maya) faz sentido: telas que mostram o resultado da análise.
 * Ajustes e copiloto não ganham nada com ele. Página que passa a própria ação principal (ex.: "Medir agora"
 * na aba Nas IAs) não mostra o ciclo — uma ação principal por página.
 */
const CYCLE_ROUTES = ["/", "/escuta", "/inteligencia", "/estudio"];
export function showsCycle(pathname: string): boolean {
  return CYCLE_ROUTES.some((r) => matchesRoute(pathname, r));
}

/** Botão flutuante do copiloto: não no próprio copiloto. */
const NO_LAUNCHER = ["/copiloto"];
export function hasLauncher(pathname: string): boolean {
  return !NO_LAUNCHER.some((r) => matchesRoute(pathname, r));
}
