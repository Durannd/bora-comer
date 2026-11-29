// Mapa de navegação do app: 7 seções por tarefa, cada uma com as suas abas (rotas). Puro, sem React:
// menu lateral, barra do celular, "Mais" e abas de seção leem daqui. As rotas antigas continuam valendo;
// só mudou onde cada uma aparece.

export type SectionKey = "hoje" | "reputacao" | "conteudo" | "encontrado" | "plano" | "copiloto" | "ajustes";
export type NavTab = { href: string; label: string };
export type NavSection = { key: SectionKey; href: string; label: string; short?: string; tabs: NavTab[] };

export const SECTIONS: NavSection[] = [
  {
    key: "hoje",
    href: "/",
    label: "Hoje",
    tabs: [
      { href: "/", label: "Resumo" },
      { href: "/agentes", label: "Agentes" },
    ],
  },
  { key: "reputacao", href: "/escuta", label: "Reputação", tabs: [] },
  {
    key: "conteudo",
    href: "/estudio",
    label: "Conteúdo",
    tabs: [
      { href: "/estudio", label: "Estúdio" },
      { href: "/tendencias", label: "Ideias" },
      { href: "/parcerias", label: "Parcerias" },
    ],
  },
  {
    key: "encontrado",
    href: "/visibilidade",
    label: "Ser encontrado",
    short: "Encontrado",
    tabs: [
      { href: "/visibilidade", label: "Nas IAs" },
      { href: "/mercado", label: "Concorrentes" },
    ],
  },
  {
    key: "plano",
    href: "/plano",
    label: "Plano",
    tabs: [
      { href: "/plano", label: "Semana" },
      { href: "/ordens", label: "Ordens de serviço" },
    ],
  },
  { key: "copiloto", href: "/copiloto", label: "Copiloto", tabs: [] },
  {
    key: "ajustes",
    href: "/configuracoes",
    label: "Ajustes",
    tabs: [
      { href: "/configuracoes", label: "Negócio" },
      { href: "/equipe", label: "Equipe" },
    ],
  },
];

/** `/` só casa com `/`; as demais casam com a própria rota e sub-rotas (`/estudio/x`), nunca com prefixo solto (`/estudiox`). */
export function matchesRoute(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Seção e aba ativas para a rota atual. Fora do app (login, link curto, cadastro) devolve null. */
export function sectionFor(pathname: string): { section: NavSection; tab: NavTab | null } | null {
  for (const section of SECTIONS) {
    const routes = section.tabs.length ? section.tabs.map((t) => t.href) : [section.href];
    const tab = section.tabs.find((t) => matchesRoute(pathname, t.href)) ?? null;
    if (tab || routes.some((r) => matchesRoute(pathname, r))) return { section, tab };
  }
  return null;
}

/** Celular: 4 seções na barra de baixo; o resto fica em "Mais". */
export const MOBILE_MAIN: SectionKey[] = ["hoje", "reputacao", "conteudo", "plano"];

/**
 * Onde o botão "Atualizar análise" (ciclo da Maya) faz sentido: telas que mostram o resultado da análise.
 * Ajustes, equipe, copiloto, ordens e parcerias não ganham nada com ele. Página que passa a própria ação
 * principal (ex.: "Medir agora" na Visibilidade) não mostra o ciclo — uma ação principal por página.
 */
const CYCLE_ROUTES = ["/", "/agentes", "/escuta", "/mercado", "/tendencias", "/plano", "/estudio"];
export function showsCycle(pathname: string): boolean {
  return CYCLE_ROUTES.some((r) => matchesRoute(pathname, r));
}

/** Botão flutuante do copiloto: não no próprio copiloto nem no plano (que tem "Perguntar ao copiloto"). */
const NO_LAUNCHER = ["/copiloto", "/plano"];
export function hasLauncher(pathname: string): boolean {
  return !NO_LAUNCHER.some((r) => matchesRoute(pathname, r));
}
