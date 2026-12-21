// Real × exemplo: quando a pesquisa de verdade (Firecrawl, Places, cadastro do dono) já trouxe dados
// suficientes, os de exemplo da semente saem de cena (telas, comparações, dossiê, copiloto). Nada é
// apagado: o concorrente de exemplo ganha `archivedAt` e o criador de exemplo só deixa de ser listado.

/** A partir de quantos itens reais os de exemplo deixam de aparecer. */
export const REAL_THRESHOLD = 3;

type CompetitorLike = { origin: string; archivedAt?: number };
type CreatorLike = { origin: string; status?: string };

const isSeedCompetitor = (c: CompetitorLike) => c.origin === "seed";

/** Há concorrentes reais (não-semente, não arquivados) suficientes para dispensar os de exemplo? */
export function hasEnoughRealCompetitors(rows: CompetitorLike[]): boolean {
  return rows.filter((c) => !isSeedCompetitor(c) && !c.archivedAt).length >= REAL_THRESHOLD;
}

/** Concorrentes que aparecem e entram em comparação: sem arquivados e, havendo reais, sem os de exemplo. */
export function activeCompetitors<T extends CompetitorLike>(rows: T[]): T[] {
  const enough = hasEnoughRealCompetitors(rows);
  return rows.filter((c) => !c.archivedAt && !(enough && isSeedCompetitor(c)));
}

/** Exemplos ainda não arquivados que podem sair (vazio se ainda não há reais suficientes). Idempotente. */
export function seedCompetitorsToArchive<T extends CompetitorLike & { _id: string }>(rows: T[]): T["_id"][] {
  if (!hasEnoughRealCompetitors(rows)) return [];
  return rows.filter((c) => isSeedCompetitor(c) && !c.archivedAt).map((c) => c._id);
}

/** Criadores listados: havendo reais suficientes (Firecrawl), os perfis fictícios de exemplo somem. */
export function activeCreators<T extends CreatorLike>(rows: T[]): T[] {
  const real = rows.filter((c) => c.origin !== "exemplo" && c.status !== "descartado").length;
  return real >= REAL_THRESHOLD ? rows.filter((c) => c.origin !== "exemplo") : rows;
}

/**
 * Sinais que sobrevivem ao reset da demo: só os coletados de verdade por API (comentários do Instagram,
 * Google Places, Apify). Semente, "Simular avaliação ruim" e qualquer outro ficam de fora.
 */
export function isRealCollectedSignal(collectedVia: string | undefined): boolean {
  if (!collectedVia) return false;
  return collectedVia === "instagram_graph" || collectedVia === "google_places_api" || collectedVia === "google_business_api" || collectedVia.startsWith("apify:");
}

/** E-mail mascarado para mostrar na demo (nunca o endereço da equipe inteiro): "ri…@g…com". */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!user || !domain) return "(destinatário da equipe)";
  const tld = domain.includes(".") ? domain.slice(domain.lastIndexOf(".") + 1) : "";
  return `${user.slice(0, 2)}…@${domain.slice(0, 1)}…${tld ? `.${tld}` : ""}`;
}
