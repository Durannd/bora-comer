// Conteúdo de EXEMPLO da demo (lógica pura, sem banco): uma medição da Vera e criadores fictícios.
// Tudo aqui é sintético e rotulado "exemplo": os concorrentes citados são os fictícios do seed e as
// fontes são só plataformas genéricas (nenhum dado de negócio real, nenhuma lista/imprensa inventada).
import type { Doc, Id } from "../_generated/dataModel";
import { buildPrompts, domainKind, summarize, type PromptResult } from "./visibility";

/** Prefixo do `engine` que marca a medição de exemplo (a tabela não tem campo próprio para isso). */
export const EXAMPLE_ENGINE = "Exemplo da demonstração, não é uma medição real";

export function isExampleRun(run: { engine?: string }): boolean {
  return run.engine?.startsWith("Exemplo") === true;
}

type BusinessLike = Pick<Doc<"businesses">, "name" | "niche" | "neighborhood" | "city" | "menuHighlights">;
type VisibilityRow = Omit<Doc<"visibilityRuns">, "_id" | "_creationTime">;

const DOMAINS = ["google.com", "ifood.com.br", "instagram.com"];
const SAMPLES_PER_PROMPT = 2;

/**
 * Medição de exemplo coerente: as amostras passam pelo mesmo `summarize` da medição real, então
 * score, taxa de menção, intervalo e share of voice batem entre si. O negócio da demo é fictício,
 * logo aparece em 0% das respostas — o resultado correto.
 */
export function exampleVisibilityRun(
  businessId: Id<"businesses">,
  business: BusinessLike,
  competitors: Array<{ name: string; strengths: string[] }>,
  createdAt: number,
): VisibilityRow {
  const list = competitors.length ? competitors : [{ name: "Hamburgueria A", strengths: [] }];
  const names = list.map((c) => c.name);
  // O motivo citado vem das forças cadastradas do próprio concorrente fictício (coerente com o Mercado).
  const reasonOf = (name: string, i: number) => {
    const strengths = list.find((c) => c.name === name)?.strengths ?? [];
    return (strengths[i % Math.max(1, strengths.length)] ?? "bem avaliado no Google").toLowerCase();
  };
  const results: Array<PromptResult & { samples: Array<PromptResult["samples"][number] & { excerpt: string }> }> = buildPrompts(
    business,
  ).map((spec, p) => ({
    ...spec,
    samples: Array.from({ length: SAMPLES_PER_PROMPT }, (_, s) => {
      if (spec.intent === "marca") {
        return {
          mentioned: false,
          position: 0,
          restaurants: [],
          domains: [],
          excerpt: `(exemplo) Não encontrei informações confiáveis sobre o ${business.name} em ${business.neighborhood}. Vale conferir o perfil no Google e as avaliações recentes.`,
        };
      }
      // Gira os concorrentes fictícios para o share of voice ter um líder claro, sem empate artificial.
      const picked = [names[(p + s) % names.length], names[(p + s + 1) % names.length]].filter((n, i, a) => a.indexOf(n) === i);
      if (p % 2 === 0 && names[0] && !picked.includes(names[0])) picked.unshift(names[0]);
      const restaurants = picked.map((name) => ({ name, reason: reasonOf(name, p + s) }));
      return {
        mentioned: false,
        position: 0,
        restaurants,
        domains: DOMAINS.slice(0, 1 + ((p + s) % DOMAINS.length)),
        excerpt: `(exemplo) Algumas opções: ${restaurants.map((r) => `${r.name} (${r.reason})`).join("; ")}.`,
      };
    }),
  }));
  const summary = summarize(results, business.name, names);
  const dish = business.menuHighlights[0] ?? "prato principal";
  return {
    businessId,
    engine: EXAMPLE_ENGINE,
    status: "pronto",
    samplesPerPrompt: SAMPLES_PER_PROMPT,
    prompts: results,
    score: summary.score,
    brandRecognition: summary.brandRecognition,
    mentionRate: summary.mentionRate,
    interval: summary.interval,
    byIntent: summary.byIntent,
    shareOfVoice: summary.shareOfVoice,
    topDomains: summary.topDomains.map((d) => ({ ...d, kind: domainKind(d.domain) })),
    recommendations: [
      {
        title: "Completar o Perfil da Empresa no Google",
        detail: `Categoria "${business.niche}", bairro ${business.neighborhood}, horários, delivery/retirada e cardápio com preços. É a fonte que a IA mais usa para local.`,
        owner: "dono",
        impact: 3,
        effort: 1,
      },
      {
        title: `Pedir avaliações que citem o ${dish} e o bairro`,
        detail:
          "Recência e menções a pratos e bairro alimentam as respostas de IA. A Lia manda o pedido a clientes satisfeitos (sem incentivo).",
        owner: "lia",
        impact: 2,
        effort: 1,
      },
      {
        title: "Responder avaliações citando prato e bairro",
        detail: `Ex.: "Que bom que curtiu o ${dish} aqui no ${business.neighborhood}!" Reforça o que a IA associa à casa.`,
        owner: "lia",
        impact: 1,
        effort: 1,
      },
      {
        title: "Reels de bastidor com o nome do bairro na legenda",
        detail: "O Instagram aparece entre as fontes. A Nina roteiriza com a mídia real da casa.",
        owner: "nina",
        impact: 2,
        effort: 2,
      },
    ],
    createdAt,
  };
}

/** Perfis FICTÍCIOS (nomes e @ inventados, com ".exemplo" no @). */
export const EXAMPLE_CREATORS = [
  {
    name: "Carol Come Curitiba",
    handle: "@carolcomecwb.exemplo",
    niche: "hambúrguer e lanches",
    neighborhood: "Mercês / Bom Retiro",
    followers: "18 mil",
    fit: 0.92,
    why: "Público do bairro, posta reviews honestos de hamburguerias toda semana",
  },
  {
    name: "Rolê de Sexta",
    handle: "@roledesexta.exemplo",
    niche: "rolês e bares",
    neighborhood: "Centro / São Francisco",
    followers: "42 mil",
    fit: 0.81,
    why: "Público de 20 a 30 anos que sai na sexta, o mesmo do seu objetivo",
  },
  {
    name: "Gordices do Pedro",
    handle: "@gordicesdopedro.exemplo",
    niche: "comfort food",
    neighborhood: "Água Verde",
    followers: "9 mil",
    fit: 0.74,
    why: "Criador de conteúdo com público que curte e comenta muito, foco em delivery",
  },
  {
    name: "Veggie CWB",
    handle: "@veggiecwb.exemplo",
    niche: "vegetariano",
    neighborhood: "Curitiba",
    followers: "12 mil",
    fit: 0.63,
    why: "Fala com o público que pede opção vegetariana (ponto fraco apontado pela Lia)",
  },
] as const;

/** Os 3 criadores que o reset da demo já deixa na tela de Parcerias. */
export function exampleCreators(businessId: Id<"businesses">, createdAt: number): Array<Omit<Doc<"creators">, "_id" | "_creationTime">> {
  return EXAMPLE_CREATORS.slice(0, 3).map((c) => ({
    businessId,
    ...c,
    platform: "Instagram",
    origin: "exemplo" as const,
    status: "sugerido" as const,
    createdAt,
  }));
}
