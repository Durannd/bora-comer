// HTTP com timeout para os conectores de coleta. Mensagens de erro nunca carregam a chave.

import { corta } from "../lib/text";

const redact = (s: string) =>
  corta(s
    .replace(/(key|token|access_token)=[^&\s"]+/gi, "$1=•••")
    .replace(/Bearer\s+[\w.-]+/gi, "Bearer •••"), 240);

export async function fetchJson<T = unknown>(url: string, init: RequestInit = {}, timeoutMs = 30000, label = "fonte"): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    const aborted = (error as Error).name === "AbortError";
    throw new Error(aborted ? `${label}: tempo esgotado (${Math.round(timeoutMs / 1000)}s)` : `${label}: falha de rede`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const hint =
      res.status === 401 || res.status === 403
        ? " (chave inválida, sem permissão ou API não ativada no projeto)"
        : res.status === 429
          ? " (limite de uso da API atingido)"
          : "";
    throw new Error(`${label} HTTP ${res.status}${hint}: ${redact(body)}`);
  }
  return (await res.json()) as T;
}

/** Roda um ator da Apify e devolve os itens do dataset (endpoint síncrono, até ~300 s). */
export async function runApifyActor(token: string, actorId: string, input: unknown, maxItems: number): Promise<unknown[]> {
  const url = `https://api.apify.com/v2/acts/${actorId}/run-sync-get-dataset-items?timeout=240&maxItems=${maxItems}&clean=true`;
  const items = await fetchJson<unknown>(
    url,
    { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(input) },
    280000,
    `Apify (${actorId})`,
  );
  return Array.isArray(items) ? items : [];
}
