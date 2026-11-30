// Avisos do post na fila ("⚠️ Revise: o texto …. <motivo>"): o formato que a Nina grava em `rationale`, e
// a releitura usada pela manutenção posts:recheckWarnings (T10) para refazer os avisos com a trava atual.
// Puro: roda na Nina, na manutenção e nos testes.

export const WARNING_PREFIX = "⚠️ Revise: o texto ";

import { capRatios } from "./dossie";

export type WarningKind = "acabou" | "promessa" | "cardapio" | "dia" | "confira" | "midia" | "cliche";

// Cada aviso tem um formato próprio (ver Nina); "confira" vai até o próximo aviso ou o fim da lista.
const KINDS: Array<{ kind: WarningKind; re: RegExp }> = [
  { kind: "acabou", re: /^fala de [^;]+?, que o diário de hoje diz que acabou/ },
  { kind: "promessa", re: /^cita [^;]+?, que não está nas ofertas cadastradas pelo dono/ },
  // QA2 P-02/P-07: item fora do cardápio e dia da semana trocado.
  { kind: "cardapio", re: /^fala de [^;]+?, que não está no cardápio nem nas ofertas/ },
  { kind: "dia", re: /^cita [^;]+?, mas o post sai numa? [^\s;.]+/ },
  { kind: "midia", re: /^fala de [^;]+?, mas nenhuma (?:imagem|foto) usada mostra isso/ },
  { kind: "cliche", re: /^usa clichê \(.+?\)/ },
  { kind: "confira", re: /^confira .+?(?=; (?:fala de|cita|confira|usa clichê)|\. |\.$|$)/ },
];

export type Warning = { kind: WarningKind; text: string };

/** Monta o `rationale` com os avisos (o mesmo formato da Nina). */
export function buildRationale(warnings: string[], base: string): string {
  const list = warnings.filter(Boolean);
  return list.length ? `${WARNING_PREFIX}${list.join("; ")}. ${base}`.trimEnd() : base;
}

/** Lê os avisos de um `rationale`; null quando o texto não segue o formato (aí ninguém mexe). */
export function parseRationale(rationale: string): { warnings: Warning[]; base: string } | null {
  if (!rationale.startsWith(WARNING_PREFIX)) return { warnings: [], base: rationale };
  let rest = rationale.slice(WARNING_PREFIX.length);
  const warnings: Warning[] = [];
  for (;;) {
    const hit = KINDS.map((k) => ({ kind: k.kind, m: k.re.exec(rest) })).find((x) => x.m);
    if (!hit?.m) return null;
    warnings.push({ kind: hit.kind, text: hit.m[0] });
    rest = rest.slice(hit.m[0].length);
    if (rest.startsWith("; ")) {
      rest = rest.slice(2);
      continue;
    }
    if (rest === "." || rest === "") return { warnings, base: "" };
    if (rest.startsWith(". ")) return { warnings, base: rest.slice(2) };
    return null;
  }
}

/**
 * Refaz os avisos que dá para reavaliar agora (promessa e destaque × mídia) e mantém os outros (diário do
 * dia, dúvidas, clichê). Idempotente: com os mesmos resultados, devolve o mesmo texto.
 */
export function recheckRationale(
  rationale: string,
  fresh: { promises: string[]; missingDishes: string[]; unknownItems?: string; weekday?: string },
): { rationale: string; changed: boolean } {
  const parsed = parseRationale(rationale);
  if (!parsed) return { rationale, changed: false };
  const redo: WarningKind[] = ["promessa", "midia", ...(fresh.unknownItems !== undefined ? (["cardapio"] as const) : []), ...(fresh.weekday !== undefined ? (["dia"] as const) : [])];
  const keep = parsed.warnings.filter((w) => !redo.includes(w.kind));
  // Mesma ordem da Nina: acabou, promessa, cardápio, dia, confira, mídia, clichê.
  const order: WarningKind[] = ["acabou", "promessa", "cardapio", "dia", "confira", "midia", "cliche"];
  const next: Warning[] = [...keep];
  if (fresh.promises.length)
    next.push({ kind: "promessa", text: `cita ${fresh.promises.map((p) => `"${p}"`).join(", ")}, que não está nas ofertas cadastradas pelo dono` });
  if (fresh.unknownItems) next.push({ kind: "cardapio", text: fresh.unknownItems });
  if (fresh.weekday) next.push({ kind: "dia", text: fresh.weekday });
  if (fresh.missingDishes.length)
    next.push({ kind: "midia", text: `fala de ${fresh.missingDishes.join(", ")}, mas nenhuma imagem usada mostra isso` });
  next.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  // QA2 P-04: razão de formato escrita por conta própria ("74,0x") passa pelo mesmo teto do dossiê.
  const out = buildRationale(
    next.map((w) => w.text),
    capRatios(parsed.base),
  );
  return { rationale: out, changed: out !== rationale };
}

/**
 * QA2 P-07: troca só o aviso de um tipo (ex.: "dia", refeito a cada mudança de horário) e mantém os outros.
 * `text` vazio tira o aviso. Rationale fora do formato: fica como está.
 */
export function setWarning(rationale: string, kind: WarningKind, text: string): string {
  const parsed = parseRationale(rationale);
  if (!parsed) return rationale;
  const order: WarningKind[] = ["acabou", "promessa", "cardapio", "dia", "confira", "midia", "cliche"];
  const next = parsed.warnings.filter((w) => w.kind !== kind);
  if (text) next.push({ kind, text });
  next.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return buildRationale(
    next.map((w) => w.text),
    parsed.base,
  );
}
