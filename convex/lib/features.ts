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
};

/** A demo pública mostra tudo. Para deixá-la simples, basta trocar para false. */
export const DEMO_SHOWS_EVERYTHING = true;

type FlagSource = { isDemo?: boolean; features?: FeatureOverrides } | null | undefined;

/** Ordem: exceção gravada no negócio (`features`) > demo completa > padrão simples. */
export function hasFeature(business: FlagSource, feature: Feature): boolean {
  const own = business?.features?.[feature];
  if (own !== undefined) return own;
  if (business?.isDemo && DEMO_SHOWS_EVERYTHING) return true;
  return SIMPLE[feature];
}
