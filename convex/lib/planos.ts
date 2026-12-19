// Planos do Ravi: nome, preço, textos e limites moram SÓ aqui. Puro (sem Convex nem React): o app e o backend leem daqui.
// Quem tem acesso e até quando: convex/lib/acesso.ts.

export const PLANOS = {
  basico: { nome: "Básico", precoMes: 89 },
  premium: { nome: "Premium", precoMes: 199 },
} as const;
export type Plano = keyof typeof PLANOS;
/** Do mais barato ao mais caro: a ordem em que aparecem na tela. */
export const ORDEM_PLANOS: Plano[] = ["basico", "premium"];

/** O que já vale hoje nos dois planos. Diferença entre eles só entra aqui depois de existir no produto. */
export const NOS_DOIS_PLANOS = [
  "O Ravi monta o post com a foto que você manda",
  "Nada é publicado sem o seu OK, a não ser que você libere",
  "Publica no seu Instagram, quando você conecta a conta",
  "Você pede e aprova pelo site ou pelo Telegram",
];

/**
 * Recursos e limites por plano: `false` = não tem, número = teto por mês. O que não está na lista vale sem
 * restrição. Vazio até o Ricael fechar o que entra em cada plano.
 */
const REGRAS: Record<Plano, Record<string, boolean | number>> = { basico: {}, premium: {} };

/** Consulta única de recurso e limite. Sem plano (demo ou trava desligada): tudo liberado. */
export function recursoDoPlano(plano: Plano | null, recurso: string): { liberado: boolean; limite: number | null } {
  const regra = plano ? REGRAS[plano][recurso] : undefined;
  return { liberado: regra !== false && regra !== 0, limite: typeof regra === "number" ? regra : null };
}
