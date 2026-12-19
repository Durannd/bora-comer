// Seleção do playbook por tarefa: só os princípios relevantes entram no prompt (economiza tokens).
import { isFoodNiche } from "../niche";
import { PRINCIPLE_BY_ID, PRINCIPLES, principleById, type Formato, type Gatilho, type Objetivo, type Principle } from "./catalog";

export * from "./catalog";

export type SelectOptions = {
  format: Formato;
  /** Nicho do negócio: princípios de comida só entram para nicho de comida; os gerais, para os demais. */
  niche: string;
  goal: Objetivo;
  trendKind?: string;
  insightKind?: string;
  max?: number;
  /** Negócio sem avaliação: princípio que pede nota ou elogio de cliente só levaria a IA a inventar. */
  semAvaliacao?: boolean;
  /** Categorias que sempre recebem prioridade (ex.: Maya foca reputação/frequência/CTA). */
  focus?: string[];
};

/** Objetivo do post a partir do texto livre do dono + origem (insight de gap puxa reputação). */
export function goalFromText(goal: string, insightKind?: string): Objetivo {
  if (insightKind === "gap" || insightKind === "ameaca") return "reputacao";
  const t = goal.toLowerCase();
  if (/whats|pedido|delivery|ifood|venda|compra|encomend|agend|or[cç]amento/.test(t)) return "pedido";
  if (/reserva|sal[aã]o|visita|mesa|movimento na loja|loja cheia/.test(t)) return "salao";
  if (/nota|avalia|reputa/.test(t)) return "reputacao";
  if (/fideli|recorr|voltar/.test(t)) return "fidelizar";
  return "alcance";
}

/**
 * Top-k determinístico por casamento de tags: formato (+3, ou +5 se exclusivo do formato), objetivo (+2), gatilho da tendência/insight (+2),
 * foco (+3) e peso base. Princípio de outro formato é descartado. No máximo 2 por categoria, para variar.
 * Desempate: ordem do catálogo.
 */
export function selectPrinciples(opts: SelectOptions): Principle[] {
  const max = opts.max ?? 6;
  const triggers = [opts.trendKind, opts.insightKind].filter(Boolean) as Gatilho[];
  const scored = principlesForNiche(opts.niche)
    .filter((p) => !opts.semAvaliacao || p.categoria !== "prova_social")
    .map((p, order) => {
      // Princípio exclusivo do formato (ex.: estrutura de carrossel) vale mais que um genérico.
      const fmt = p.formatos.length === 0 ? 1 : !p.formatos.includes(opts.format) ? -1 : p.formatos.length === 1 ? 5 : 3;
      if (fmt < 0) return { p, order, score: -Infinity };
      const goal = p.objetivos.length === 0 ? 1 : p.objetivos.includes(opts.goal) ? 2 : 0;
      const trig = p.gatilhos.some((g) => triggers.includes(g)) ? 2 : 0;
      const focus = opts.focus?.includes(p.categoria) ? 3 : 0;
      return { p, order, score: fmt + goal + trig + focus + p.peso };
    })
    .filter((s) => s.score > -Infinity)
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const out: Principle[] = [];
  const perCat = new Map<string, number>();
  for (const { p } of scored) {
    if (out.length >= max) break;
    const n = perCat.get(p.categoria) ?? 0;
    if (n >= 2) continue;
    perCat.set(p.categoria, n + 1);
    out.push(p);
  }
  return out;
}

/** Princípios válidos para o nicho: comida não recebe os "gerais" (que duplicariam os de comida) e vice-versa. */
export function principlesForNiche(niche: string): Principle[] {
  const food = isFoodNiche(niche);
  return PRINCIPLES.filter((p) => !p.escopo || (p.escopo === "comida") === food);
}

// Categorias onde o limite ético precisa ir explícito no prompt; nas demais a linha de ética geral basta.
const RISCO = new Set([
  "prova_social",
  "escassez_etica",
  "aversao_perda",
  "ancoragem_preco",
  "reciprocidade",
  "ugc_criadores",
  "reputacao_resposta",
]);

const ETICA = "Ética: nunca escassez falsa, oferta/preço/avaliação inventados ou apelo a crianças.";

/** Bloco compacto para o prompt, cortado no orçamento de caracteres (entradas inteiras, nunca pela metade). */
export function playbookBlock(
  principles: Principle[],
  maxChars = 900,
  instrucao = "aplique os que couberem e devolva os ids usados em principios",
): string {
  if (!principles.length) return "";
  const head = `PLAYBOOK (${instrucao}):`;
  let out = `${head}\n${ETICA}`;
  for (const p of principles) {
    const line = `\n- ${p.id}: ${p.comoAplicar}${RISCO.has(p.categoria) ? ` Evite: ${p.evitar}` : ""}`;
    if (out.length + line.length > maxChars) continue;
    out += line;
  }
  return out;
}

/** Filtra ids devolvidos pela IA: só os do catálogo, sem repetição, no máximo `max`. */
export function validPrincipleIds(ids: unknown, max = 5): string[] {
  if (!Array.isArray(ids)) return [];
  const out: string[] = [];
  for (const raw of ids) {
    const id = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (PRINCIPLE_BY_ID.has(id) && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

/** Categorias de princípio que fazem sentido citar em cada tipo de ação do plano. */
const PLAN_KIND_CATEGORIES: Record<"operacional" | "conteudo" | "reputacao", ReadonlySet<string> | null> = {
  reputacao: new Set(["reputacao_resposta", "prova_social"]),
  // Conteúdo: tudo que é post (gancho, formato, CTA, horário…); resposta de avaliação não.
  conteudo: null,
  operacional: new Set(),
};

export function principleFitsKind(categoria: string, kind: "operacional" | "conteudo" | "reputacao"): boolean {
  const allowed = PLAN_KIND_CATEGORIES[kind];
  return allowed === null ? categoria !== "reputacao_resposta" : allowed.has(categoria);
}

/**
 * Troca "(princípio: id_tecnico)" pelo nome legível, só quando o princípio casa com o tipo da ação;
 * id desconhecido ou fora do tipo (ex.: "responder avaliação" numa ação de cozinha) some do texto.
 */
export function humanizePrinciple(detail: string, kind: "operacional" | "conteudo" | "reputacao"): string {
  return detail
    .replace(/\s*\(princípio:\s*([^)]*)\)/gi, (_m, raw: string) => {
      const id = raw.trim().toLowerCase();
      const p = principleById(id) ?? PRINCIPLES.find((x) => x.nome.toLowerCase() === id);
      return p && principleFitsKind(p.categoria, kind) ? ` (princípio: ${p.nome})` : "";
    })
    .trim();
}
