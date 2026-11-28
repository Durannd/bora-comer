// Volta para o link original depois do login (link mágico). Só caminhos RELATIVOS do próprio site:
// nada de "//outro.site", "https://…", "\\", "javascript:" — evita open redirect. Puro: usado pela UI e
// pelo callback `redirect` do Convex Auth.

const MAX_LENGTH = 512;

/** Caminho seguro para voltar depois do login; qualquer coisa estranha vira "/". */
export function safeRedirectPath(input: unknown): string {
  if (typeof input !== "string") return "/";
  const raw = input.trim();
  if (!raw || raw.length > MAX_LENGTH) return "/";
  // Precisa começar com UMA barra seguida de algo que não seja barra/contrabarra ("//x" e "/\x" são outro host).
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  // Contrabarra, espaços e caracteres de controle não aparecem em caminhos nossos (e confundem navegadores).
  if (/[\\\s\u0000-\u001f\u007f]/.test(raw)) return "/";
  let url: URL;
  try {
    url = new URL(raw, "https://boca.invalid");
  } catch {
    return "/";
  }
  if (url.origin !== "https://boca.invalid") return "/";
  // O código do link mágico nunca volta na URL (é trocado pela sessão assim que a página abre).
  url.searchParams.delete("code");
  // Voltar para a tela de entrar não faz sentido: o destino dela vem em ?next=.
  if (url.pathname === "/entrar") return safeRedirectPath(url.searchParams.get("next") ?? "/");
  return `${url.pathname}${url.search}${url.hash}`;
}
