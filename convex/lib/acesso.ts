// Quem pode usar o Ravi: o acesso é do NEGÓCIO (não da pessoa), então a equipe convidada usa o dele e cada
// negócio do mesmo dono precisa do próprio. Os pontos que conferem: lib/tenancy (site), lib/protect (gasto de
// IA), messaging (Telegram e WhatsApp), scheduled/routine (crons), posts.claimPublish e lib/storeSlug (loja).
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { ORDEM_PLANOS, type Plano } from "./planos";

type Periodo = { plano: Plano; ate: number };
type Negocio = Pick<Doc<"businesses">, "isDemo" | "acesso">;

export const SEM_ACESSO = "Este negócio está sem plano ativo. Nada foi apagado. No site do Ravi dá para ver os planos e usar um código.";

/** Chave da trava (variável do Convex). Desligada, todo mundo usa como antes. */
export function exigePlano(): boolean {
  return ["1", "true", "yes"].includes((process.env.ACESSO_EXIGE_PLANO ?? "").trim().toLowerCase());
}

/** O período que vale agora (os períodos ficam em ordem: cada um começa quando o anterior termina). */
export function periodoAtual(negocio: Negocio, agora = Date.now()): Periodo | null {
  return negocio.acesso?.find((p) => p.ate > agora) ?? null;
}

/** A demo pública nunca depende de plano; ela só abre para a conta de demonstração (lib/tenancy.membershipOf). */
export function temAcesso(negocio: Negocio, agora = Date.now()): boolean {
  return !exigePlano() || Boolean(negocio.isDemo) || periodoAtual(negocio, agora) !== null;
}

/** O plano cujas regras valem agora; null (demo ou trava desligada) = sem limite de plano. */
export function planoEmVigor(negocio: Negocio): Plano | null {
  return exigePlano() && !negocio.isDemo ? (periodoAtual(negocio)?.plano ?? null) : null;
}

export function exigeAcesso(negocio: Negocio): void {
  if (!temAcesso(negocio)) throw new ConvexError(SEM_ACESSO);
}

/** O que a tela precisa saber. `ate`: fim de todo o tempo que o negócio tem, somando os períodos. */
export function resumoAcesso(negocio: Negocio) {
  const atual = periodoAtual(negocio);
  const ultimo = negocio.acesso?.at(-1);
  return {
    exige: exigePlano() && !negocio.isDemo,
    liberado: temAcesso(negocio),
    plano: atual?.plano ?? null,
    emVigor: planoEmVigor(negocio),
    ate: ultimo?.ate ?? null,
    // O plano muda no meio do caminho (ex.: o teste do Premium termina e o Básico pago continua).
    depois: atual && ultimo && ultimo !== atual ? { plano: ultimo.plano, em: atual.ate } : null,
  };
}

export const DIA_MS = 86400000;

/**
 * Soma dias sem perder o que já existe: o mesmo plano ganha mais prazo; de outro plano, o mais caro é usado
 * primeiro e o tempo do outro continua depois. Assim um teste do Premium não transforma meses de Básico em Premium.
 */
export function somarDias(atual: Periodo[] | undefined, plano: Plano, dias: number, agora = Date.now()): Periodo[] {
  const resta: Record<Plano, number> = { basico: 0, premium: 0 };
  let inicio = agora;
  for (const p of atual ?? []) {
    if (p.ate <= inicio) continue;
    resta[p.plano] += p.ate - inicio;
    inicio = p.ate;
  }
  resta[plano] += dias * DIA_MS;
  const out: Periodo[] = [];
  let fim = agora;
  for (const nome of [...ORDEM_PLANOS].reverse()) {
    if (resta[nome] <= 0) continue;
    fim += resta[nome];
    out.push({ plano: nome, ate: fim });
  }
  return out;
}
