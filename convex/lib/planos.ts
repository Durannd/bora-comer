// Planos do Ravi: nome, preço, textos e limites moram SÓ aqui. Puro (sem Convex nem React): o app e o backend leem daqui.
// Quem tem acesso e até quando: convex/lib/acesso.ts.

import { hasFeature } from "./features";

export const PLANOS = {
  basico: { nome: "Básico", precoMes: 89 },
  premium: { nome: "Premium", precoMes: 199 },
} as const;
export type Plano = keyof typeof PLANOS;
/** Do mais barato ao mais caro: a ordem em que aparecem na tela. */
export const ORDEM_PLANOS: Plano[] = ["basico", "premium"];

/** O que já vale hoje nos dois planos. Diferença entre eles só entra aqui depois de existir no produto. */
export const NOS_DOIS_PLANOS = [
  "O Ravi monta foto, carrossel e Reel com as fotos que você manda",
  "Nada é publicado sem o seu OK, a não ser que você libere",
  "Publica no seu Instagram, quando você conecta a conta",
  "Você pede e aprova pelo site ou pelo Telegram",
];

/**
 * Recursos e limites por plano: `false` = não tem, número = teto por mês (`posts_semana`: por semana). O que não
 * está na lista vale sem restrição. `posts` e `reels` contam o que o dono aprovou; `stories`, só os avulsos (o que
 * acompanha um post não conta). `posts_criados` e `stories_criados` são só a trava contra criar sem parar.
 */
export type Recurso = "posts" | "reels" | "posts_criados" | "posts_semana" | "stories" | "stories_criados" | "mensagens" | "personagem";
const REGRAS: Record<Plano, Partial<Record<Recurso, boolean | number>>> = {
  basico: { posts: 5, posts_criados: 15, posts_semana: 1, stories: 10, stories_criados: 30, mensagens: 200, personagem: false },
  premium: { posts: 24, reels: 12, posts_criados: 72, posts_semana: 3, stories: 30, stories_criados: 90, mensagens: 600 },
};

/** O que muda de um plano para o outro, com os números das regras. */
export function itensDoPlano(plano: Plano): string[] {
  const r = REGRAS[plano];
  return [
    `${r.posts} posts por mês${r.reels ? `, até ${r.reels} deles em vídeo` : ""}`,
    r.posts_semana === 1 ? "1 post por semana preparado sozinho" : `${r.posts_semana} posts por semana preparados sozinhos`,
    `${r.stories} stories avulsos por mês, além dos que acompanham seus posts`,
    `${r.mensagens} mensagens por mês com o Ravi`,
    ...(r.personagem !== false && hasFeature(null, "personagem") ? ["Personagem do seu negócio, com voz, nos vídeos"] : []),
  ];
}

/** Consulta única de recurso e limite. Sem plano (demo ou trava desligada): tudo liberado. */
export function recursoDoPlano(plano: Plano | null, recurso: Recurso): { liberado: boolean; limite: number | null } {
  const regra = plano ? REGRAS[plano][recurso] : undefined;
  return { liberado: regra !== false && regra !== 0, limite: typeof regra === "number" ? regra : null };
}
