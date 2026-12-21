// Feature flags do produto. Puro (sem Convex nem React): o app e o backend leem daqui.
// Flag desligada esconde a tela do dono; não apaga código, rota nem dado, e a inteligência por trás continua rodando.

export const FEATURES = [
  "hoje",
  "oportunidades",
  "vendas",
  "identidade",
  "parcerias",
  "ajustes_avancados",
  "nomes_agentes",
  "personagem",
  "avaliacoes",
] as const;
export type Feature = (typeof FEATURES)[number];
export type FeatureOverrides = Partial<Record<Feature, boolean>>;

/** Padrão de todo negócio real: só o essencial. */
const SIMPLE: Record<Feature, boolean> = {
  hoje: false,
  oportunidades: false,
  vendas: false,
  identidade: false,
  parcerias: false,
  ajustes_avancados: false,
  nomes_agentes: false,
  personagem: false,
  avaliacoes: false,
};

/** A demo pública mostra tudo. Para deixá-la simples, basta trocar para false. */
export const DEMO_SHOWS_EVERYTHING = true;

/** Recurso fora do ar para todos: nem a demo mostra. Tirar daqui devolve só à demo; o padrão continua em SIMPLE. */
const FORA_DA_DEMO: readonly Feature[] = ["personagem"];

type FlagSource = { isDemo?: boolean; features?: FeatureOverrides } | null | undefined;

/** Ordem: exceção gravada no negócio (`features`) > demo completa > padrão simples. */
export function hasFeature(business: FlagSource, feature: Feature): boolean {
  const own = business?.features?.[feature];
  if (own !== undefined) return own;
  if (business?.isDemo && DEMO_SHOWS_EVERYTHING && !FORA_DA_DEMO.includes(feature)) return true;
  return SIMPLE[feature];
}
