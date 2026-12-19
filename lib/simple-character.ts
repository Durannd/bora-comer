// Personagem simples (negócio com `identidade` desligada): poucos modelos prontos sobre os presets do criador
// completo. A roupa e as cores saem do negócio; o que já estava salvo e não foi mudado continua. Puro, testável.
import { bestTextOn, contrastRatio, defaultTheme, isHex } from "../convex/lib/brandKit";
import {
  baseModelOf,
  DEFAULT_APPEARANCES,
  defaultConfig,
  lookChanged,
  normalizeConfig,
} from "../convex/lib/characterCatalog";
import { applyFacePreset, applySpecies, FACE_PRESETS } from "../convex/lib/characterEditor";
import type { BrandKit } from "../convex/lib/contracts/brand";
import type { CharacterConfig, CharacterVoice } from "../convex/lib/contracts/character";
import { isFoodNiche } from "../convex/lib/niche";

export type SimpleModel = {
  id: string;
  /** Nome sugerido (o dono pode mudar). */
  name: string;
  /** O que a foto mostra, para leitor de tela. */
  description: string;
  image: string;
  source: { preset: string } | { species: string };
  voice: CharacterVoice;
};

const image = (id: string) => `/characters/modelos/${id}.webp`;
const voice = (voiceName: string, stylePrompt: string): CharacterVoice => ({ kind: "gemini", voiceName, stylePrompt });

export const SIMPLE_MODELS: SimpleModel[] = [
  {
    id: "dona-cida",
    name: "Dona Cida",
    description: "senhora de cabelo branco preso e óculos",
    image: image("dona-cida"),
    source: { preset: "dona-cida" },
    voice: voice("Sulafat", "acolhedora e calma, como quem recebe um cliente antigo"),
  },
  {
    id: "seu-ze",
    name: "Seu Zé",
    description: "senhor careca de bigode grande",
    image: image("seu-ze"),
    source: { preset: "seu-ze" },
    voice: voice("Achird", "simpático e caloroso, como quem atende no balcão"),
  },
  {
    id: "cris",
    name: "Cris",
    description: "moça negra de cabelo black power",
    image: image("cris"),
    source: { preset: "cris" },
    voice: voice("Leda", "alegre e leve, como quem conversa com um amigo"),
  },
  {
    id: "rafa",
    name: "Rafa",
    description: "rapaz negro de cabelo curto e barba",
    image: image("rafa"),
    source: { preset: "rafa" },
    voice: voice("Puck", "animado e simpático, sem exagero"),
  },
  {
    id: "cachorro",
    name: "Pipoca",
    description: "cachorro caramelo",
    image: image("cachorro"),
    source: { species: "cachorro" },
    voice: voice("Puck", "animado e simpático, sem exagero"),
  },
  {
    id: "gato",
    name: "Mel",
    description: "gato laranja",
    image: image("gato"),
    source: { species: "gato" },
    voice: voice("Leda", "alegre e leve, como quem conversa com um amigo"),
  },
];

export type SimpleBusiness = { name: string; niche?: string; brandKit?: BrandKit | null };

/** Cor principal da casa: a do visual confirmado ou, sem ele, a que já foi achada. */
function brandColors(business: SimpleBusiness) {
  const colors = defaultTheme(business.brandKit)?.colors ?? business.brandKit?.colors;
  return colors && isHex(colors.primary) ? colors : null;
}

export const hasBrandColors = (business: SimpleBusiness) => brandColors(business) !== null;

/** Ponto de partida: uniforme com o nome e as cores do negócio. Comida usa avental; o resto, camisa polo. */
function uniformFor(business: SimpleBusiness): CharacterConfig {
  const base = defaultConfig();
  const brand = brandColors(business);
  const primary = brand?.primary ?? base.colors.avental;
  const second = brand?.secondary;
  const food = isFoodNiche(business.niche);
  return {
    ...base,
    parts: { ...base.parts, roupa: food ? "avental" : "polo" },
    colors: {
      ...base.colors,
      avental: primary,
      ...(food ? {} : { roupa: primary }),
      // Bordado e gola: a segunda cor da casa, se der para ler em cima da principal.
      detalhe: second && isHex(second) && contrastRatio(second, primary) >= 2.5 ? second : bestTextOn(primary),
    },
    logoText: business.name.trim().split(/\s+/)[0].toUpperCase().slice(0, 12),
  };
}

/** Só a aparência do modelo por cima de `base`. Aplicar duas vezes dá o mesmo resultado. */
function withLook(base: CharacterConfig, model: SimpleModel): CharacterConfig {
  const { source } = model;
  if ("preset" in source) return applyFacePreset(base, FACE_PRESETS.find((p) => p.id === source.preset)!);
  return applySpecies({ ...base, morphs: defaultConfig().morphs }, source.species);
}

/** Qual modelo pronto é este personagem? null quando ele foi feito no editor completo (ou por foto). */
export function simpleModelOf(config: CharacterConfig): SimpleModel | null {
  if (baseModelOf(config.baseModel).kind === "proprio") return null;
  return SIMPLE_MODELS.find((m) => !lookChanged(withLook(config, m), config)) ?? null;
}

/** Tem mais do que esta tela sabe refazer (editor completo, foto ou retrato)? Trocar pede aviso e não apaga. */
export function isDetailed(config: CharacterConfig): boolean {
  return Boolean(config.portraits) || simpleModelOf(config) === null;
}

/** Nome sugerido: o que o dono deu continua; o que era só sugestão acompanha o modelo novo. */
export function suggestedName(model: SimpleModel, current?: CharacterConfig | null): string {
  return current && !SIMPLE_MODELS.some((m) => m.name === current.name) ? current.name : model.name;
}

export const isOff = (config: CharacterConfig) => !config.appearances.gancho && !config.appearances.pip && !config.appearances.cta;

/** Liga ou desliga o personagem nos vídeos. Nada mais muda. */
export function withAppearances(config: CharacterConfig, on: boolean): CharacterConfig {
  const { gancho, pip, cta } = DEFAULT_APPEARANCES;
  return { ...config, appearances: { ...config.appearances, ...(on ? { gancho, pip, cta } : { gancho: false, pip: false, cta: false }) } };
}

const sameVoice = (a: CharacterVoice, b: CharacterVoice) => JSON.stringify(a) === JSON.stringify(b);

/** Personagem pronto para salvar. Com `current`, muda só a aparência e o nome: voz, frases, marca e aparições ficam. */
export function buildSimpleCharacter(business: SimpleBusiness, model: SimpleModel, name: string, current?: CharacterConfig | null): CharacterConfig {
  const uniform = uniformFor(business);
  let base: CharacterConfig = { ...uniform, personality: { bordoes: [], tom: "acolhedor" }, voice: model.voice };
  if (current) {
    // Bicho usa `detalhe` na barriga e foto própria não tem roupa: só de gente para gente a roupa continua.
    const dressed = baseModelOf(current.baseModel).kind === "boneco";
    // Salvo antes de o negócio ter cores (ainda com a cor padrão): agora entram as da casa.
    const uncolored = hasBrandColors(business) && current.colors.avental === defaultConfig().colors.avental;
    const { avental, roupa, detalhe } = uniform.colors;
    base = {
      ...current,
      voice: SIMPLE_MODELS.some((m) => sameVoice(normalizeConfig({ voice: m.voice }).voice, current.voice)) ? model.voice : current.voice,
      parts: dressed ? current.parts : { ...current.parts, roupa: uniform.parts.roupa, acessorio: "nenhum" },
      colors: { ...current.colors, ...(dressed && !uncolored ? {} : { roupa, detalhe }), ...(uncolored ? { avental } : {}) },
    };
    // A foto e os retratos são da aparência antiga.
    delete base.thumbnailStorageId;
    delete base.thumbnailUrl;
    delete base.portraits;
    delete base.portraitStyle;
    delete base.faceKit;
    if (isOff(base)) base = withAppearances(base, true);
  }
  return normalizeConfig({ ...withLook(base, model), name });
}
