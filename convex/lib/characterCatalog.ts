// Catálogo do personagem/influencer digital (lógica pura, sem I/O): modelos-base, sliders, peças,
// paletas, vozes e a normalização do `CharacterConfig`. Fonte única para o criador (components/character),
// o backend (convex/characters.ts), o copiloto (patchConfig) e o Reel. Testado em tests/character.test.ts.
import { corta } from "./text";
import {
  MOUTH_SHAPES,
  UPPER_STATES,
  type CharacterAppearances,
  type CharacterConfig,
  type CharacterPortraits,
  type CharacterStyle,
  type CharacterVoice,
  type FaceKit,
  type KitBox,
  type KitPatch,
  type PortraitKey,
  type PortraitStyle,
} from "./contracts/character";

// ---------- Modelos-base ----------

export type BaseModelKind = "boneco" | "mascote" | "proprio";
export type BaseModel = { id: string; style: CharacterStyle; kind: BaseModelKind; label: string; hint: string; file?: string };

/** Ids fixos do catálogo. Qualquer outro `baseModel` é um storageId (GLB próprio, ex.: Avaturn). */
export const BASE_MODELS: BaseModel[] = [
  { id: "boneco", style: "estilizado", kind: "boneco", label: "Boneco estilizado", hint: "Estilo Sims/Pixar, 100% personalizável" },
  { id: "mascote", style: "mascote", kind: "mascote", label: "Mascote", hint: "Um bichinho ou uma comida com a cara da casa" },
];

/**
 * Modelos que saíram do catálogo (os anime VRoid) e o substituto: personagem salvo com eles abre como boneco
 * estilizado, com as mesmas cores, sliders e peças. Nunca são tratados como storageId (GLB próprio).
 */
export const RETIRED_MODELS: Record<string, string> = { "vroid-shibu": "boneco", "vroid-fumiriya": "boneco" };

export function baseModelOf(id: string): BaseModel {
  const live = RETIRED_MODELS[id] ?? id;
  return (
    BASE_MODELS.find((m) => m.id === live) ?? { id, style: "realista", kind: "proprio", label: "Meu avatar (selfie)", hint: "GLB próprio" }
  );
}

// ---------- Sliders (0..1, 0.5 = padrão) ----------

export type MorphGroup = "corpo" | "rosto";
export type MorphDef = { key: string; label: string; group: MorphGroup; min: string; max: string; def: number };

export const MORPHS: MorphDef[] = [
  { key: "altura", label: "Altura", group: "corpo", min: "baixinho", max: "alto", def: 0.5 },
  { key: "corpo", label: "Porte", group: "corpo", min: "magro", max: "largo", def: 0.5 },
  { key: "barriga", label: "Barriga", group: "corpo", min: "chapada", max: "de chope", def: 0.35 },
  { key: "ombros", label: "Ombros", group: "corpo", min: "estreitos", max: "largos", def: 0.5 },
  { key: "cabeca", label: "Cabeça", group: "corpo", min: "pequena", max: "cabeçuda", def: 0.55 },
  { key: "rostoLargura", label: "Largura do rosto", group: "rosto", min: "fino", max: "largo", def: 0.5 },
  { key: "cabecaAltura", label: "Altura da cabeça", group: "rosto", min: "baixa", max: "alta", def: 0.5 },
  { key: "macas", label: "Maçãs do rosto", group: "rosto", min: "suaves", max: "marcadas", def: 0.5 },
  { key: "queixo", label: "Queixo", group: "rosto", min: "delicado", max: "marcado", def: 0.4 },
  { key: "olhosTamanho", label: "Olhos", group: "rosto", min: "pequenos", max: "grandes", def: 0.55 },
  { key: "olhosDistancia", label: "Distância dos olhos", group: "rosto", min: "juntos", max: "separados", def: 0.5 },
  { key: "olhosAltura", label: "Altura dos olhos", group: "rosto", min: "mais baixos", max: "mais altos", def: 0.5 },
  { key: "sobrancelhas", label: "Sobrancelhas", group: "rosto", min: "finas", max: "grossas", def: 0.45 },
  { key: "nariz", label: "Nariz", group: "rosto", min: "pequeno", max: "grande", def: 0.45 },
  { key: "narizLargura", label: "Largura do nariz", group: "rosto", min: "fino", max: "largo", def: 0.5 },
  { key: "bocaLargura", label: "Largura da boca", group: "rosto", min: "pequena", max: "larga", def: 0.5 },
  { key: "labios", label: "Lábios", group: "rosto", min: "finos", max: "carnudos", def: 0.4 },
  { key: "orelhas", label: "Orelhas", group: "rosto", min: "pequenas", max: "de abano", def: 0.45 },
  { key: "bochechas", label: "Bochechas rosadas", group: "rosto", min: "nada", max: "bem coradas", def: 0.4 },
  { key: "sorriso", label: "Sorriso de repouso", group: "rosto", min: "sério", max: "sorridente", def: 0.6 },
  { key: "idade", label: "Marcas de expressão", group: "rosto", min: "nenhuma", max: "bem vividas", def: 0 },
];
export const MORPH_KEYS = MORPHS.map((m) => m.key);

// ---------- Peças por slot ----------

/** `kinds` (adição D2): em quais modelos-base a peça existe; ausente = em todos. Ex.: lápis na orelha só no boneco. */
export type PartOption = { id: string; label: string; kinds?: BaseModelKind[] };
export type PartSlot =
  | "cabelo"
  | "barba"
  | "oculos"
  | "chapeu"
  | "roupa"
  | "acessorio"
  | "especie"
  | "formato"
  | "olhosFormato"
  | "sobrancelhaFormato"
  | "marcas";

export const PARTS: Record<PartSlot, { label: string; options: PartOption[]; def: string }> = {
  cabelo: {
    label: "Cabelo",
    def: "curto",
    // D8: curtos, crespos e cacheados, médios e longos, presos e trançados.
    options: [
      { id: "careca", label: "Careca" },
      { id: "raspado", label: "Raspado (militar)" },
      { id: "degrade", label: "Degradê" },
      { id: "undercut", label: "Undercut" },
      { id: "moicano", label: "Moicano" },
      { id: "curto", label: "Curto" },
      { id: "topete", label: "Topete" },
      { id: "pixie", label: "Joãozinho" },
      { id: "crespo", label: "Crespo curto" },
      { id: "cacheado", label: "Cacheado" },
      { id: "black", label: "Black power" },
      { id: "blackFaixa", label: "Black com faixa" },
      { id: "chanel", label: "Chanel" },
      { id: "franja", label: "Chanel com franja" },
      { id: "longo", label: "Liso solto" },
      { id: "ondulado", label: "Ondulado" },
      { id: "longoFranja", label: "Longo com franja" },
      { id: "rabo", label: "Rabo de cavalo" },
      { id: "raboAlto", label: "Rabo alto" },
      { id: "coque", label: "Coque" },
      { id: "coqueSamurai", label: "Coque samurai" },
      { id: "trancas", label: "Tranças box braids" },
      { id: "duasTrancas", label: "Duas tranças" },
      { id: "dreads", label: "Dreads" },
    ],
  },
  barba: {
    label: "Barba",
    def: "nenhuma",
    options: [
      { id: "nenhuma", label: "Sem barba" },
      { id: "bigode", label: "Bigode" },
      { id: "bigodao", label: "Bigodão" },
      { id: "cavanhaque", label: "Cavanhaque" },
      { id: "rala", label: "Por fazer" },
      { id: "curta", label: "Barba curta" },
      { id: "cheia", label: "Barba cheia" },
    ],
  },
  oculos: {
    label: "Óculos",
    def: "nenhum",
    options: [
      { id: "nenhum", label: "Sem óculos" },
      { id: "redondo", label: "Redondo" },
      { id: "quadrado", label: "Quadrado" },
      { id: "gatinho", label: "Gatinho" },
      { id: "grandao", label: "Grandão" },
      { id: "sol", label: "De sol" },
    ],
  },
  chapeu: {
    label: "Chapéu",
    def: "nenhum",
    options: [
      { id: "nenhum", label: "Nada" },
      { id: "chef", label: "Chapéu de chef" },
      { id: "bone", label: "Boné" },
      { id: "boneTras", label: "Boné para trás" },
      { id: "bandana", label: "Lenço na cabeça" },
      { id: "touca", label: "Touca de cozinha" },
      { id: "palha", label: "Chapéu de palha" },
    ],
  },
  roupa: {
    label: "Roupa / uniforme",
    def: "avental",
    options: [
      { id: "camiseta", label: "Camiseta" },
      { id: "avental", label: "Camiseta + avental" },
      { id: "dolma", label: "Dólmã de chef" },
      { id: "polo", label: "Polo" },
      { id: "jardineira", label: "Jardineira" },
      { id: "nenhuma", label: "Sem roupa", kinds: ["mascote"] },
    ],
  },
  acessorio: {
    label: "Acessório",
    def: "nenhum",
    options: [
      { id: "nenhum", label: "Nada" },
      { id: "gravata", label: "Gravata-borboleta" },
      { id: "lenco", label: "Lenço no pescoço" },
      { id: "flor", label: "Flor no cabelo" },
      { id: "colher", label: "Colher de pau", kinds: ["boneco"] },
      { id: "lapis", label: "Lápis na orelha", kinds: ["boneco"] },
    ],
  },
  // Rosto (D7): o padrão de cada um reproduz o boneco de antes.
  formato: {
    label: "Formato do rosto",
    def: "oval",
    options: [
      { id: "oval", label: "Oval" },
      { id: "redondo", label: "Redondo" },
      { id: "quadrado", label: "Quadrado" },
      { id: "comprido", label: "Comprido" },
      { id: "coracao", label: "Coração" },
    ],
  },
  olhosFormato: {
    label: "Formato dos olhos",
    def: "amendoado",
    options: [
      { id: "amendoado", label: "Amendoado" },
      { id: "redondo", label: "Redondo" },
      { id: "caido", label: "Caído" },
      { id: "puxado", label: "Puxado" },
    ],
  },
  sobrancelhaFormato: {
    label: "Sobrancelhas",
    def: "arqueada",
    options: [
      { id: "arqueada", label: "Arqueada" },
      { id: "reta", label: "Reta" },
      { id: "alta", label: "Bem arqueada" },
      { id: "angulada", label: "Angulada" },
    ],
  },
  marcas: {
    label: "Sardas e pintas",
    def: "nenhuma",
    options: [
      { id: "nenhuma", label: "Nada" },
      { id: "sardas", label: "Sardas" },
      { id: "pinta", label: "Pinta" },
      { id: "sardasPinta", label: "Sardas e pinta" },
    ],
  },
  especie: {
    label: "Mascote",
    def: "gato",
    options: [],
  },
};

// ---------- Mascotes (D8) ----------

export type SpeciesGroup = "bicho" | "comida";
/**
 * Espécie de mascote: rótulo, grupo, cores-padrão (principal = `pele`, detalhe = `detalhe`), ícone para o seletor e
 * a descrição em inglês que vai na prompt do retrato por IA (D4/D5). Fonte única: o criador, o rig, os prompts e o
 * copiloto leem daqui.
 */
export type Species = { id: string; label: string; group: SpeciesGroup; icon: string; pele: string; detalhe: string; prompt: string };
export const SPECIES: Species[] = [
  { id: "cachorro", label: "Cachorro", group: "bicho", icon: "🐶", pele: "#c99a6b", detalhe: "#f5e6d3", prompt: "a cute puppy with floppy ears" },
  { id: "gato", label: "Gato", group: "bicho", icon: "🐱", pele: "#f2a65a", detalhe: "#fff3e3", prompt: "a cute kitten with pointy ears and whiskers" },
  { id: "papagaio", label: "Papagaio", group: "bicho", icon: "🦜", pele: "#3fae4a", detalhe: "#f7c948", prompt: "a cute Brazilian parrot (papagaio) with a curved hooked beak and a yellow-and-blue forehead" },
  { id: "arara", label: "Arara", group: "bicho", icon: "🪶", pele: "#e0312b", detalhe: "#1f6fd1", prompt: "a cute scarlet macaw (arara) with a white face patch, a big curved beak and long tail feathers" },
  { id: "tucano", label: "Tucano", group: "bicho", icon: "🐦", pele: "#23232b", detalhe: "#fff3d6", prompt: "a cute toucan with a big bright orange-and-yellow beak, black body and white chest" },
  { id: "coruja", label: "Coruja", group: "bicho", icon: "🦉", pele: "#8a6a4a", detalhe: "#f1dfc2", prompt: "a cute round owl with big eyes in light facial discs and small ear tufts" },
  { id: "urso", label: "Urso", group: "bicho", icon: "🐻", pele: "#8a5a3b", detalhe: "#e9c9a6", prompt: "a cute teddy bear with round ears and a light muzzle" },
  { id: "coelho", label: "Coelho", group: "bicho", icon: "🐰", pele: "#f3eee8", detalhe: "#f6b5c2", prompt: "a cute bunny with long upright ears and a pink nose" },
  { id: "porquinho", label: "Porquinho", group: "bicho", icon: "🐷", pele: "#f6b3b8", detalhe: "#f08a98", prompt: "a cute piglet with a round snout and small folded ears" },
  { id: "vaca", label: "Vaca", group: "bicho", icon: "🐮", pele: "#fbf8f2", detalhe: "#2e2826", prompt: "a cute cow with black spots, small horns and a pink muzzle" },
  { id: "pintinho", label: "Pintinho", group: "bicho", icon: "🐥", pele: "#ffd43b", detalhe: "#ff9f1c", prompt: "a cute fluffy yellow chick with a tiny orange beak and a little tuft on the head" },
  { id: "capivara", label: "Capivara", group: "bicho", icon: "🦫", pele: "#a0704a", detalhe: "#6b4a32", prompt: "a cute capybara with a big blunt rounded snout, tiny ears and a calm look" },
  { id: "macaco", label: "Macaco", group: "bicho", icon: "🐵", pele: "#7a5134", detalhe: "#f0cfa6", prompt: "a cute little monkey with a light heart-shaped face, round ears and a curly tail" },
  { id: "coxinha", label: "Coxinha", group: "comida", icon: "🍗", pele: "#d98b2b", detalhe: "#fff7e6", prompt: "a cute coxinha (Brazilian teardrop-shaped fried snack) with a face, small arms and legs" },
  { id: "hamburguer", label: "Hambúrguer", group: "comida", icon: "🍔", pele: "#de9a45", detalhe: "#6b3a22", prompt: "a cute hamburger with a sesame bun, lettuce, cheese and a patty, with a face on the bun, small arms and legs" },
  { id: "pizza", label: "Pizza", group: "comida", icon: "🍕", pele: "#f4c552", detalhe: "#c0392b", prompt: "a cute slice of pizza with melted cheese and pepperoni, a face on the cheese, small arms and legs" },
  { id: "sorvete", label: "Sorvete", group: "comida", icon: "🍦", pele: "#f7a8c4", detalhe: "#d9a066", prompt: "a cute ice cream cone with a round scoop and a face on the scoop, small arms" },
  { id: "cafe", label: "Café", group: "comida", icon: "☕", pele: "#ffffff", detalhe: "#6b3e26", prompt: "a cute coffee cup with a handle, coffee and foam on top and a face on the cup, small arms and legs" },
  { id: "paodequeijo", label: "Pão de queijo", group: "comida", icon: "🧀", pele: "#f0c36a", detalhe: "#fff3d6", prompt: "a cute round pão de queijo (Brazilian cheese bread ball) with a golden cracked crust, a face, small arms and legs" },
  { id: "brigadeiro", label: "Brigadeiro", group: "comida", icon: "🍫", pele: "#4a2a1c", detalhe: "#c2410c", prompt: "a cute brigadeiro (Brazilian chocolate truffle covered in chocolate sprinkles) in a paper cup, with a face, small arms" },
  { id: "acai", label: "Açaí", group: "comida", icon: "🫐", pele: "#5b2a6e", detalhe: "#f3e3c3", prompt: "a cute açaí bowl cup with purple açaí, banana slices and granola on top, a face on the cup, small arms and legs" },
];
export const SPECIES_IDS = SPECIES.map((s) => s.id);
PARTS.especie.options = SPECIES.map((s) => ({ id: s.id, label: s.label }));

/** Ids antigos de espécie e o substituto (o "passarinho" de antes vira papagaio, com as mesmas cores salvas). */
export const RETIRED_SPECIES: Record<string, string> = { passaro: "papagaio" };

export function speciesOf(id: string | undefined): Species {
  const live = (id && RETIRED_SPECIES[id]) || id;
  return SPECIES.find((s) => s.id === live) ?? SPECIES[1];
}

/** Mascote de comida (objeto com rosto): sem orelhas nem focinho; o kit de rosto trata como objeto. */
export function isFoodSpecies(id: string | undefined): boolean {
  return speciesOf(id).group === "comida";
}

/** Troca de espécie com as cores-padrão dela (criador e copiloto: "vira papagaio" sai verde, não laranja de gato). */
export function withSpecies(config: CharacterConfig, id: string): CharacterConfig {
  const sp = speciesOf(id);
  return { ...config, parts: { ...config.parts, especie: sp.id }, colors: { ...config.colors, pele: sp.pele, detalhe: sp.detalhe } };
}
export const PART_SLOTS = Object.keys(PARTS) as PartSlot[];

/** A peça aparece neste modelo-base? (O valor salvo fica no config; só não é desenhado nem oferecido.) */
export function partAllowed(slot: PartSlot, id: string, kind: BaseModelKind): boolean {
  const opt = PARTS[slot].options.find((o) => o.id === id);
  return !!opt && (!opt.kinds || opt.kinds.includes(kind));
}

// ---------- Cores ----------

export type ColorSlot = "pele" | "cabelo" | "olhos" | "roupa" | "avental" | "detalhe" | "calca" | "sapato" | "chapeu" | "fundo";
export const COLOR_SLOTS: Array<{ key: ColorSlot; label: string; def: string }> = [
  { key: "pele", label: "Pele / pelagem", def: "#c68863" },
  { key: "cabelo", label: "Cabelo", def: "#2b1d16" },
  { key: "olhos", label: "Olhos", def: "#4a2f1d" },
  { key: "roupa", label: "Camisa", def: "#f5efe6" },
  { key: "avental", label: "Avental / marca", def: "#c2410c" },
  { key: "detalhe", label: "Detalhe (bordado, barriga do bicho)", def: "#e9a23b" },
  { key: "calca", label: "Calça", def: "#2f3542" },
  { key: "sapato", label: "Sapato", def: "#3b2a20" },
  { key: "chapeu", label: "Chapéu", def: "#ffffff" },
  { key: "fundo", label: "Fundo", def: "#fde8da" },
];

/**
 * Cores opcionais (D8): sem valor salvo seguem outra cor. `sobrancelha` ausente = cor do cabelo (como sempre foi;
 * personagem salvo antes não muda de cara).
 */
export const OPTIONAL_COLORS = ["sobrancelha"] as const;
export const BROW_COLORS = ["#16110e", "#2b1d16", "#4b2e1f", "#7a4b2a", "#b07a45", "#d9b27c", "#a5432a", "#9a9a9a"];

/** Cor da sobrancelha: a escolhida ou a do cabelo. */
export function browColorOf(colors: Record<string, string>): string {
  return cleanHex(colors.sobrancelha) ?? colors.cabelo;
}

/** Tons de pele brasileiros, do mais claro ao mais escuro. */
export const SKIN_TONES = ["#f6dcc8", "#efc6a5", "#e2aa84", "#c68863", "#a96d48", "#8a5233", "#6b3c24", "#4a2817"];
export const HAIR_COLORS = [
  "#16110e",
  "#2b1d16",
  "#4b2e1f",
  "#7a4b2a",
  "#b07a45",
  "#d9b27c",
  "#a5432a",
  "#9a9a9a",
  "#e8e4de",
  "#6b3fa0",
  "#1d6fa5",
];
export const EYE_COLORS = ["#2a1a10", "#4a2f1d", "#7a5426", "#5c7a3a", "#3f6f9a", "#6f7c86"];
export const CLOTH_COLORS = ["#c2410c", "#e9a23b", "#2f7d4f", "#1d6fa5", "#9f1239", "#6b3fa0", "#1f2937", "#f5efe6", "#ffffff", "#f472b6"];

const HEX = /^#[0-9a-f]{6}$/i;
export function cleanHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (/^#[0-9a-f]{3}$/i.test(v))
    return `#${v
      .slice(1)
      .split("")
      .map((c) => c + c)
      .join("")}`.toLowerCase();
  return HEX.test(v) ? v.toLowerCase() : null;
}

// ---------- Expressões e vozes ----------

export type Expression = "neutro" | "feliz" | "surpreso" | "piscadinha";
export const EXPRESSIONS: Array<{ id: Expression; label: string }> = [
  { id: "neutro", label: "Neutro" },
  { id: "feliz", label: "Feliz" },
  { id: "surpreso", label: "Surpreso" },
  { id: "piscadinha", label: "Piscadinha" },
];

/** Modelo TTS vigente (docs de speech generation, nov/2026); sobrescreva com GEMINI_TTS_MODEL. */
export const TTS_MODEL_DEFAULT = "gemini-3.8-flash-tts";
export const TTS_VOICES: Array<{ name: string; label: string; hint: string }> = [
  { name: "Puck", label: "Animado", hint: "Voz pra cima, de quem chama pra festa" },
  { name: "Achird", label: "Simpático", hint: "Amigável, de balcão" },
  { name: "Sulafat", label: "Acolhedor", hint: "Quente, de vó que serve mais um prato" },
  { name: "Kore", label: "Firme", hint: "Segura e direta" },
  { name: "Leda", label: "Jovial", hint: "Jovem e leve" },
  { name: "Charon", label: "Explicador", hint: "Calmo, informativo" },
];
export const TTS_VOICE_NAMES = TTS_VOICES.map((v) => v.name);
export const MAX_TTS_CHARS = 280;
export const MAX_STYLE_CHARS = 120;

export const TONES = ["animado", "acolhedor", "engraçado", "elegante", "direto", "malandro"];

// ---------- Padrões e normalização ----------

export const DEFAULT_APPEARANCES: CharacterAppearances = { gancho: true, pip: true, cta: true, ninaDecide: true };

export function defaultConfig(name = "Meu personagem"): CharacterConfig {
  return {
    name,
    style: "estilizado",
    baseModel: "boneco",
    morphs: Object.fromEntries(MORPHS.map((m) => [m.key, m.def])),
    parts: Object.fromEntries(PART_SLOTS.map((s) => [s, PARTS[s].def])),
    colors: Object.fromEntries(COLOR_SLOTS.map((c) => [c.key, c.def])),
    personality: { bordoes: [], tom: "animado" },
    voice: { kind: "nenhuma" },
    appearances: { ...DEFAULT_APPEARANCES },
  };
}

const clamp01 = (n: unknown, def: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : def);
const str = (v: unknown, max: number) => (typeof v === "string" ? corta(v.replace(/\s+/g, " ").trim(), max) : "");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ---------- miniaturas prontas (public/characters/thumbs) ----------

/** Miniatura pronta do "Seu Bora" (PNG transparente, plano médio, gerada com o palco 3D) e a versão "feliz". */
export const DEMO_THUMB = "/characters/thumbs/seu-bora.png";
export const DEMO_THUMB_FELIZ = "/characters/thumbs/seu-bora-feliz.png";
/** Variação de expressão de cada miniatura pronta (o Reel 2D troca entre as duas para piscar/sorrir). */
const THUMB_VARIANTS: Record<string, string> = { [DEMO_THUMB]: DEMO_THUMB_FELIZ };

/** Só caminhos de public/characters/thumbs (nada de URL externa vinda do cliente). */
export function isPublicThumb(path: unknown): path is string {
  return typeof path === "string" && /^\/characters\/thumbs\/[a-z0-9-]+\.png$/.test(path);
}

/** Versão "feliz" de uma miniatura pronta, se existir. */
export function thumbVariant(path: string | undefined): string | undefined {
  return path ? THUMB_VARIANTS[path] : undefined;
}

// ---------- retratos de estúdio (frente D4) ----------

export const PORTRAIT_KEYS_ALL: PortraitKey[] = ["neutro", "feliz", "falando", "piscando"];
export const PORTRAIT_STYLES: PortraitStyle[] = ["estilizado", "realista", "mascote"];
/** Conjunto pronto do "Seu Bora" (public/characters/portraits/seu-bora/*.png), gerado com o mesmo pipeline. */
export const DEMO_PORTRAITS: CharacterPortraits = {
  neutro: "/characters/portraits/seu-bora/neutro.png",
  feliz: "/characters/portraits/seu-bora/feliz.png",
  falando: "/characters/portraits/seu-bora/falando.png",
  piscando: "/characters/portraits/seu-bora/piscando.png",
};

/** Caminho público de retrato pronto (nada de URL externa vinda do cliente). */
export function isPublicPortrait(path: unknown): path is string {
  return typeof path === "string" && /^\/characters\/portraits\/[a-z0-9-]+\/(neutro|feliz|falando|piscando)\.png$/.test(path);
}
const STORAGE_ID = /^[a-z0-9]{16,64}$/i;

/** Retratos válidos (storageId ou caminho público); sem neutro, nada. */
export function normalizePortraits(input: unknown): CharacterPortraits | undefined {
  if (!isObj(input)) return undefined;
  const ok = (v: unknown): v is string => typeof v === "string" && (STORAGE_ID.test(v) || isPublicPortrait(v));
  if (!ok(input.neutro)) return undefined;
  const out: CharacterPortraits = { neutro: input.neutro };
  for (const k of ["feliz", "falando", "piscando"] as const) if (ok(input[k])) out[k] = input[k];
  return out;
}

/** storageIds dos retratos (os caminhos públicos da demo ficam de fora: não são do storage). */
export function portraitStorageIds(p: CharacterPortraits | undefined): string[] {
  return p ? Object.values(p).filter((v): v is string => typeof v === "string" && !v.startsWith("/")) : [];
}

// ---------- kit de rosto (frente D5) ----------

/** Kit pronto do "Seu Bora" (public/characters/portraits/seu-bora/kit/): os recortes do vídeo de demo, mesmo neutro. */
const KIT = "/characters/portraits/seu-bora/kit";
const MOUTH_BOX: KitBox = [362, 314, 669, 551];
const UPPER_BOX: KitBox = [343, 134, 689, 391];
export const DEMO_FACE_KIT: FaceKit = {
  size: 1024,
  kind: "humano",
  mouth: Object.fromEntries(MOUTH_SHAPES.map((k) => [k, { src: `${KIT}/mouth-${k}.png`, box: MOUTH_BOX }])),
  upper: Object.fromEntries(UPPER_STATES.map((k) => [k, { src: `${KIT}/upper-${k}.png`, box: UPPER_BOX }])),
  blink: { src: `${KIT}/blink.png`, box: [376, 242, 655, 339] },
};

/** Caminho público de recorte de kit pronto. */
export function isPublicKitPatch(path: unknown): path is string {
  return typeof path === "string" && /^\/characters\/portraits\/[a-z0-9-]+\/kit\/[a-z0-9-]+\.png$/i.test(path);
}

function normalizePatch(input: unknown, size: number): KitPatch | undefined {
  if (!isObj(input) || !Array.isArray(input.box) || input.box.length !== 4) return undefined;
  const src = input.src;
  if (typeof src !== "string" || !(STORAGE_ID.test(src) || isPublicKitPatch(src))) return undefined;
  const box = input.box.map((n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : NaN)) as KitBox;
  if (box.some((n) => Number.isNaN(n) || n < 0 || n > size) || box[2] <= box[0] || box[3] <= box[1]) return undefined;
  return { src, box };
}

/** Kit válido (recortes conferidos); sem nenhuma boca, nada (o Reel usa o comportamento antigo). */
export function normalizeFaceKit(input: unknown): FaceKit | undefined {
  if (!isObj(input)) return undefined;
  const size = typeof input.size === "number" && input.size >= 64 && input.size <= 4096 ? Math.round(input.size) : 1024;
  const pick = <K extends string>(src: unknown, keys: readonly K[]) => {
    const out: Partial<Record<K, KitPatch>> = {};
    if (isObj(src)) for (const k of keys) {
      const p = normalizePatch(src[k], size);
      if (p) out[k] = p;
    }
    return out;
  };
  const mouth = pick(input.mouth, MOUTH_SHAPES);
  if (!Object.keys(mouth).length) return undefined;
  const kit: FaceKit = { size, mouth, upper: pick(input.upper, UPPER_STATES) };
  if (input.kind === "humano" || input.kind === "mascote" || input.kind === "objeto") kit.kind = input.kind;
  const blink = normalizePatch(input.blink, size);
  if (blink) kit.blink = blink;
  return kit;
}

/** Todos os recortes do kit (para resolver URL ou apagar do storage). */
export function faceKitPatches(kit: FaceKit | undefined): KitPatch[] {
  if (!kit) return [];
  return [...Object.values(kit.mouth), ...Object.values(kit.upper), ...(kit.blink ? [kit.blink] : [])].filter((p): p is KitPatch => Boolean(p));
}

/** storageIds dos recortes do kit (os caminhos públicos da demo ficam de fora). */
export function faceKitStorageIds(kit: FaceKit | undefined): string[] {
  return faceKitPatches(kit)
    .map((p) => p.src)
    .filter((v) => !v.startsWith("/"));
}

/** Kit com cada `src` trocado pelo que `resolve` devolver; recorte sem URL sai. */
export async function resolveFaceKit(kit: FaceKit | undefined, resolve: (src: string) => Promise<string | undefined> | string | undefined): Promise<FaceKit | undefined> {
  if (!kit) return undefined;
  const map = async <K extends string>(rec: Partial<Record<K, KitPatch>>) => {
    const out: Partial<Record<K, KitPatch>> = {};
    for (const [k, p] of Object.entries(rec) as Array<[K, KitPatch]>) {
      const src = await resolve(p.src);
      if (src) out[k] = { src, box: p.box };
    }
    return out;
  };
  const mouth = await map(kit.mouth);
  if (!Object.keys(mouth).length) return undefined;
  const out: FaceKit = { size: kit.size, mouth, upper: await map(kit.upper) };
  if (kit.kind) out.kind = kit.kind;
  if (kit.blink) {
    const src = await resolve(kit.blink.src);
    if (src) out.blink = { src, box: kit.blink.box };
  }
  return out;
}

/** Estilo padrão do retrato pelo modelo-base (o dono pode escolher outro ao gerar). */
export function defaultPortraitStyle(config: CharacterConfig): PortraitStyle {
  return config.style === "mascote" ? "mascote" : config.style === "realista" ? "realista" : "estilizado";
}

/**
 * URL absoluta para o render no servidor: URL do storage passa direto; caminho público ("/characters/...")
 * ganha a base do site (APP_URL/SITE_URL, só https público). Sem base válida, undefined (o Reel sai sem o personagem).
 */
export function absoluteThumbUrl(pathOrUrl: string | null | undefined, base: string | undefined): string | undefined {
  if (!pathOrUrl) return undefined;
  if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
  if (!pathOrUrl.startsWith("/") || !base) return undefined;
  const b = base.trim().replace(/\/+$/, "");
  // Mesma regra do banco de imagens (media.siteBase): só https público; localhost não é alcançável do servidor.
  if (!/^https:\/\/[^/]+$/.test(b) || /\/\/(localhost|127\.|0\.0\.0\.0)/.test(b)) return undefined;
  return `${b}${pathOrUrl}`;
}

/** Algo que muda a aparência mudou? (a miniatura pronta deixa de valer). */
export function lookChanged(a: CharacterConfig, b: CharacterConfig): boolean {
  // Compara a forma salva dos dois lados: o config da tela ainda não passou pelo normalizeConfig do servidor
  // (espaço no fim do texto da logo, cor em maiúscula, slider faltando, ordem das chaves) e, sem isso, o retrato
  // recém-salvo parecia "de outra cara" e sumia do painel até reabrir o personagem.
  const look = (c: CharacterConfig) => {
    const n = normalizeConfig(c);
    return JSON.stringify([n.baseModel, n.morphs, n.parts, sortKeys(n.colors), n.logoText ?? ""]);
  };
  return look(a) !== look(b);
}

function sortKeys(o: Record<string, string>): Array<[string, string]> {
  return Object.entries(o).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
}

function normalizeVoice(v: unknown): CharacterVoice {
  if (!isObj(v) || v.kind !== "gemini") return { kind: "nenhuma" };
  const voiceName = TTS_VOICE_NAMES.includes(v.voiceName as string) ? (v.voiceName as string) : TTS_VOICES[0].name;
  const stylePrompt = str(v.stylePrompt, MAX_STYLE_CHARS);
  return stylePrompt ? { kind: "gemini", voiceName, stylePrompt } : { kind: "gemini", voiceName };
}

/**
 * Config completo e seguro a partir de qualquer entrada (UI, copiloto, banco antigo): preenche o que falta,
 * prende sliders em 0..1, descarta peças/cores desconhecidas e limita textos. Idempotente.
 */
export function normalizeConfig(input: unknown): CharacterConfig {
  const base = defaultConfig();
  if (!isObj(input)) return base;
  const name = str(input.name, 40) || base.name;
  const rawModel = str(input.baseModel, 80) || base.baseModel;
  const baseModel = RETIRED_MODELS[rawModel] ?? rawModel;
  const model = baseModelOf(baseModel);
  const style: CharacterStyle = model.style;

  const morphsIn = isObj(input.morphs) ? input.morphs : {};
  const morphs = Object.fromEntries(MORPHS.map((m) => [m.key, clamp01(morphsIn[m.key], m.def)]));

  const partsIn = isObj(input.parts) ? { ...input.parts } : {};
  if (typeof partsIn.especie === "string" && RETIRED_SPECIES[partsIn.especie]) partsIn.especie = RETIRED_SPECIES[partsIn.especie];
  const parts = Object.fromEntries(
    PART_SLOTS.map((s) => {
      const id = partsIn[s];
      return [s, PARTS[s].options.some((o) => o.id === id) ? (id as string) : PARTS[s].def];
    }),
  );

  const colorsIn = isObj(input.colors) ? input.colors : {};
  const colors: Record<string, string> = Object.fromEntries(COLOR_SLOTS.map((c) => [c.key, cleanHex(colorsIn[c.key]) ?? c.def]));
  for (const k of OPTIONAL_COLORS) {
    const hex = cleanHex(colorsIn[k]);
    if (hex) colors[k] = hex;
  }

  const pIn = isObj(input.personality) ? input.personality : {};
  const bordoes = (Array.isArray(pIn.bordoes) ? pIn.bordoes : [])
    .map((b) => str(b, 80))
    .filter(Boolean)
    .slice(0, 6);
  const tom = str(pIn.tom, 60) || base.personality.tom;

  const aIn = isObj(input.appearances) ? input.appearances : {};
  const appearances = Object.fromEntries(
    (Object.keys(DEFAULT_APPEARANCES) as Array<keyof CharacterAppearances>).map((k) => [
      k,
      typeof aIn[k] === "boolean" ? aIn[k] : DEFAULT_APPEARANCES[k],
    ]),
  ) as CharacterAppearances;

  const out: CharacterConfig = {
    name,
    style,
    baseModel,
    morphs,
    parts,
    colors,
    personality: { bordoes, tom },
    voice: normalizeVoice(input.voice),
    appearances,
  };
  // Modelo aposentado: miniatura, retratos e kit de rosto eram do anime; sem eles, o Reel desenha o boneco em 3D.
  if (rawModel !== baseModel) return out;
  const thumb = str(input.thumbnailStorageId, 80);
  if (thumb) out.thumbnailStorageId = thumb;
  const pub = str(input.thumbnailUrl, 120);
  if (isPublicThumb(pub)) out.thumbnailUrl = pub;
  const logo = str(input.logoText, 18);
  if (logo) out.logoText = logo;
  const portraits = normalizePortraits(input.portraits);
  if (portraits) out.portraits = portraits;
  if (portraits && PORTRAIT_STYLES.includes(input.portraitStyle as PortraitStyle)) out.portraitStyle = input.portraitStyle as PortraitStyle;
  // Kit de rosto só junto dos retratos (os recortes são do neutro).
  const faceKit = portraits ? normalizeFaceKit(input.faceKit) : undefined;
  if (faceKit) out.faceKit = faceKit;
  return out;
}

export type CharacterPatch = {
  name?: string;
  baseModel?: string;
  morphs?: Record<string, number>;
  parts?: Record<string, string>;
  colors?: Record<string, string>;
  personality?: { bordoes?: string[]; tom?: string };
  voice?: CharacterVoice;
  appearances?: Partial<CharacterAppearances>;
  logoText?: string;
};

/** Aplica um patch parcial (copiloto/WhatsApp: "deixa o avental verde") e normaliza o resultado. */
export function mergeConfigPatch(config: CharacterConfig, patch: unknown): CharacterConfig {
  const p = isObj(patch) ? patch : {};
  const sub = (k: string) => (isObj(p[k]) ? (p[k] as Record<string, unknown>) : {});
  // Troca de espécie sem cor explícita: leva as cores-padrão da nova espécie.
  const sp = sub("parts").especie;
  const toModel = typeof p.baseModel === "string" ? p.baseModel : config.baseModel;
  const mascot = baseModelOf(toModel).kind === "mascote";
  if (mascot && typeof sp === "string" && sp !== config.parts.especie && (speciesOf(sp).id === sp || RETIRED_SPECIES[sp])) {
    const sc = sub("colors");
    const s = speciesOf(sp);
    config = { ...config, colors: { ...config.colors, pele: s.pele, detalhe: s.detalhe, ...(sc as Record<string, string>) } };
  }
  const personality = { ...config.personality, ...sub("personality") };
  const merged: Record<string, unknown> = {
    ...config,
    ...(typeof p.name === "string" ? { name: p.name } : {}),
    ...(typeof p.baseModel === "string" ? { baseModel: p.baseModel } : {}),
    ...(typeof p.logoText === "string" ? { logoText: p.logoText } : {}),
    morphs: { ...config.morphs, ...sub("morphs") },
    parts: { ...config.parts, ...sub("parts") },
    colors: { ...config.colors, ...sub("colors") },
    personality,
    voice: isObj(p.voice) ? p.voice : config.voice,
    appearances: { ...config.appearances, ...sub("appearances") },
  };
  return normalizeConfig(merged);
}

/** Personagem de exemplo da demo Bora Comer: o "Seu Bora", dono boa-praça de avental laranja. */
export function demoConfig(): CharacterConfig {
  return normalizeConfig({
    name: "Seu Bora",
    baseModel: "boneco",
    morphs: {
      altura: 0.45,
      corpo: 0.62,
      barriga: 0.6,
      cabeca: 0.62,
      rostoLargura: 0.7,
      olhosTamanho: 0.6,
      sobrancelhas: 0.7,
      nariz: 0.55,
      bochechas: 0.65,
      sorriso: 0.85,
    },
    parts: {
      cabelo: "topete",
      barba: "bigode",
      oculos: "nenhum",
      chapeu: "nenhum",
      roupa: "avental",
      acessorio: "lapis",
      especie: "coxinha",
    },
    colors: {
      pele: "#c68863",
      cabelo: "#2b1d16",
      olhos: "#4a2f1d",
      roupa: "#f5efe6",
      avental: "#c2410c",
      detalhe: "#e9a23b",
      calca: "#2f3542",
      sapato: "#3b2a20",
      chapeu: "#ffffff",
      fundo: "#fde8da",
    },
    personality: { bordoes: ["Bora comer?", "Saiu quentinho agora!", "Aqui é tudo feito na hora, meu povo"], tom: "animado" },
    voice: { kind: "gemini", voiceName: "Achird", stylePrompt: "animado e caloroso, como quem chama o cliente no balcão" },
    appearances: { ...DEFAULT_APPEARANCES },
    logoText: "BORA",
  });
}
