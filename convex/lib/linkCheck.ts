// Link de concorrente que não abre (erro de certificado, domínio fora do ar) não vai para a tela.
// Antes de salvar, o Theo testa cada link com um HEAD curto. Puro na decisão; o fetch é injetável para teste.

export type LinkProbe = { status: number } | { error: string };

/**
 * Mantém o link se o servidor respondeu (qualquer status HTTP: 403/405 a robô ainda abre para gente).
 * Descarta erro de rede/TLS/tempo e endereço que não é http(s).
 */
export function keepLink(url: string, probe: LinkProbe): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  return "status" in probe;
}

type Fetcher = (url: string, init: { method: string; redirect: "follow"; signal: AbortSignal }) => Promise<{ status: number }>;

/** HEAD com teto de tempo. Nunca lança: o erro vira `{ error }`. */
export async function probeLink(url: string, fetcher: Fetcher = fetch, timeoutMs = 4000): Promise<LinkProbe> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(url, { method: "HEAD", redirect: "follow", signal: controller.signal });
    return { status: res.status };
  } catch (error) {
    return { error: (error as Error)?.message || "falha" };
  } finally {
    clearTimeout(timer);
  }
}

/** Testa os links (em paralelo) e devolve o conjunto dos que abrem. */
export async function reachableLinks(urls: string[], fetcher?: Fetcher): Promise<Set<string>> {
  const unique = [...new Set(urls)];
  const probes = await Promise.all(unique.map((u) => probeLink(u, fetcher)));
  return new Set(unique.filter((u, i) => keepLink(u, probes[i])));
}
