// Prompts do retrato de estúdio (frente D4): lógica pura. O render 3D do criador entra como guia de
// identidade (cores, peças, texto do avental); o estilo (estilizado/realista/mascote) define o acabamento.
// As expressões são EDIÇÕES do neutro (mesma pose e enquadramento), para a troca no Reel ficar ao pixel.
import { baseModelOf, browColorOf, PARTS, speciesOf, type PartSlot } from "./characterCatalog";
import type { CharacterConfig, PortraitKey, PortraitStyle } from "./contracts/character";

/** Modelo de imagem vigente (docs de image generation, nov/2026: Nano Banana 2.1); sobrescreva com GEMINI_IMAGE_MODEL. */
export const IMAGE_MODEL_DEFAULT = "gemini-nano-banana-2.1";
/** Unidades do orçamento diário por conjunto (4 imagens). */
export const PORTRAIT_BUDGET_UNITS = 4;
export const PORTRAIT_KEYS: PortraitKey[] = ["neutro", "feliz", "falando", "piscando"];

const GREEN: [number, number, number] = [0, 255, 0];
const MAGENTA: [number, number, number] = [255, 0, 255];

function hsl(hex: string): { h: number; s: number; l: number } {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

/** Verde de verdade (para o fundo não "comer" a roupa): matiz 75–165°, saturado e nem preto nem branco. */
export function isGreenish(hex: string): boolean {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const { h, s, l } = hsl(hex);
  return h >= 75 && h <= 165 && s >= 0.25 && l > 0.12 && l < 0.9;
}

/** Fundo chapado do chroma key: verde, ou magenta quando o personagem tem verde (roupa, olhos, cabelo). */
export function keyColorFor(config: CharacterConfig): { name: string; hex: string; rgb: [number, number, number] } {
  const visible = ["pele", "cabelo", "olhos", "roupa", "avental", "detalhe", "chapeu"];
  const green = visible.some((k) => isGreenish(config.colors[k] ?? ""));
  return green ? { name: "magenta", hex: "#FF00FF", rgb: MAGENTA } : { name: "green", hex: "#00FF00", rgb: GREEN };
}

/** Nome aproximado de uma cor (o hex vai junto; o nome ajuda o modelo a não errar o tom). */
export function colorName(hex: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const { h, s, l } = hsl(hex);
  const tone = l < 0.22 ? "dark " : l > 0.78 ? "light " : "";
  if (s < 0.12) return l < 0.18 ? "black" : l > 0.88 ? "white" : `${tone}gray`;
  const hues: Array<[number, string]> = [
    [12, "red"],
    [30, "orange-red"],
    [45, "orange"],
    [65, "golden yellow"],
    [90, "yellow-green"],
    [160, "green"],
    [200, "teal"],
    [250, "blue"],
    [290, "purple"],
    [335, "pink"],
    [361, "red"],
  ];
  const name = hues.find(([max]) => h < max)?.[1] ?? "red";
  // Tons quentes pouco saturados (pele, cabelo castanho): "brown"/"tan".
  if (h < 50 && s < 0.6 && l < 0.5) return `${tone}brown`;
  if (h < 50 && l >= 0.5 && s < 0.7) return `${tone}tan`;
  return `${tone}${name}`;
}

const c = (hex: string | undefined) => (hex ? `${colorName(hex)} (${hex})` : "");

const HAIR: Record<string, string> = {
  careca: "bald head",
  raspado: "a military buzz cut",
  degrade: "a short fade haircut (skin fade on the sides, a little length on top)",
  undercut: "an undercut (shaved sides, longer hair on top swept to one side)",
  moicano: "a short mohawk (shaved sides, a spiky crest in the middle)",
  pixie: "a short pixie cut with side-swept bangs",
  curto: "short neat hair",
  topete: "short hair combed back with a small quiff",
  crespo: "short coily afro-textured hair",
  cacheado: "curly hair",
  black: "a big afro",
  blackFaixa: "a big afro with a wide fabric headband",
  ondulado: "long wavy hair worn loose",
  longoFranja: "long straight hair with full bangs",
  raboAlto: "a high ponytail",
  coqueSamurai: "a small samurai topknot with neat sides",
  trancas: "long box braids",
  duasTrancas: "two long braids, one over each shoulder",
  dreads: "shoulder-length dreadlocks",
  franja: "a straight bob with full bangs across the forehead",
  chanel: "a chin-length bob",
  longo: "long straight hair worn loose",
  rabo: "hair tied in a ponytail",
  coque: "hair in a bun",
};
const BEARD: Record<string, string> = {
  nenhuma: "clean-shaven",
  bigode: "a thick mustache",
  bigodao: "a big bushy handlebar mustache",
  cavanhaque: "a goatee",
  rala: "light stubble",
  curta: "a short trimmed full beard",
  cheia: "a full beard",
};
const GLASSES: Record<string, string> = {
  redondo: "round glasses",
  quadrado: "square glasses",
  gatinho: "cat-eye glasses",
  grandao: "big oversized round glasses with thick frames",
  sol: "sunglasses",
};
const HAT: Record<string, string> = {
  chef: "a white chef's toque",
  bone: "a baseball cap",
  boneTras: "a baseball cap worn backwards",
  bandana: "a headscarf tied on the head",
  touca: "a kitchen beanie",
  palha: "a straw hat",
};
const OUTFIT: Record<string, string> = {
  camiseta: "a short-sleeve t-shirt",
  avental: "a short-sleeve t-shirt under a bib apron",
  dolma: "a chef's double-breasted jacket",
  polo: "a polo shirt",
  jardineira: "overalls over a t-shirt",
};
const EXTRA: Record<string, string> = {
  gravata: "a bow tie",
  lenco: "a small neckerchief tied around the neck",
  flor: "a flower in the hair",
  colher: "a wooden spoon in the apron pocket",
  lapis: "a small yellow pencil tucked behind one ear",
};
/** Tabelas peça → descrição (o teste confere que toda peça do catálogo tem a sua, sem cair num padrão errado). */
export const PART_PROMPTS = { cabelo: HAIR, barba: BEARD, oculos: GLASSES, chapeu: HAT, roupa: OUTFIT, acessorio: EXTRA };

const part = (config: CharacterConfig, slot: PartSlot) => config.parts[slot] ?? PARTS[slot].def;

/** Avatar próprio (Avaturn/GLB): a imagem é a pessoa; as peças do boneco que sobraram no config não valem. */
const isOwnAvatar = (config: CharacterConfig) => baseModelOf(config.baseModel).kind === "proprio";

/**
 * Descrição do personagem a partir do config (o que o render 3D mostra, em palavras). Só reforço: quando
 * discorda da imagem, vale a imagem. Avatar próprio: só o nome (cabelo, barba, avental e cores do config são
 * sobras do boneco de antes e descreveriam OUTRO personagem, ex.: o Seu Bora).
 */
export function describeCharacter(config: CharacterConfig, style: PortraitStyle): string {
  if (isOwnAvatar(config))
    return `Character: "${config.name}", the face of the brand. Take the face, hair, skin tone, body and clothes ONLY from the reference image.`;
  const col = config.colors;
  const logo = config.logoText?.trim();
  const outfitId = part(config, "roupa");
  const outfit = OUTFIT[outfitId] ?? OUTFIT.camiseta;
  const brand =
    outfitId === "avental"
      ? `The t-shirt is ${c(col.roupa)} and the bib apron is ${c(col.avental)}${logo ? `, with the word "${logo}" embroidered on the chest in ${c(col.detalhe)} letters` : ""}.`
      : `The clothing is ${c(col.roupa)}${logo ? `, with the word "${logo}" embroidered on the chest in ${c(col.detalhe)} letters` : ""}.`;
  const hat = HAT[part(config, "chapeu")];
  const extra = EXTRA[part(config, "acessorio")];
  const glasses = GLASSES[part(config, "oculos")];
  if (style === "mascote") {
    const species = speciesOf(part(config, "especie")).prompt;
    return [
      `Character: "${config.name}", the brand mascot: ${species}. Main color ${c(col.pele)}, belly/detail color ${c(col.detalhe)}, eyes ${c(col.olhos)}.`,
      outfitId === "avental" ? `Wears a small ${c(col.avental)} bib apron${logo ? ` with "${logo}" embroidered on it` : ""}.` : "",
      hat ? `Wears ${hat} (${c(col.chapeu)}).` : "",
      glasses ? `Wears ${glasses}.` : "",
      extra ? `Has ${extra}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const m = config.morphs;
  const build = (m.corpo ?? 0.5) > 0.6 || (m.barriga ?? 0.35) > 0.55 ? "a sturdy, slightly chubby build" : (m.corpo ?? 0.5) < 0.35 ? "a slim build" : "an average build";
  const hair = HAIR[part(config, "cabelo")] ?? HAIR.curto;
  return [
    `Character: "${config.name}", the face of the brand. ${build[0].toUpperCase()}${build.slice(1)}.`,
    `Skin tone ${c(col.pele)}. ${hair === HAIR.careca ? "Bald head" : `${hair[0].toUpperCase()}${hair.slice(1)}, ${c(col.cabelo)}`}. ${BEARD[part(config, "barba")] ?? BEARD.nenhuma}${part(config, "barba") !== "nenhuma" ? ` (${c(col.cabelo)})` : ""}. Eyes ${c(col.olhos)}, eyebrows ${c(browColorOf(col))}.`,
    `Wears ${outfit}. ${brand}`,
    hat ? `Wears ${hat} (${c(col.chapeu)}).` : "",
    glasses ? `Wears ${glasses}.` : "",
    extra ? `Has ${extra}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

// O estilo muda o ACABAMENTO (material, luz, detalhe), nunca as formas: as proporções vêm da imagem de referência.
// (Antes o estilizado pedia "proporções de adulto, cabeça não grande" e o retrato do Seu Bora virava um
// humano genérico, sem a cabeça bem redonda do boneco.)
const STYLE: Record<PortraitStyle, string> = {
  estilizado:
    "Style: a high-end 3D animated feature-film render (the polish of a modern Pixar / Disney movie). Clearly animated, not a photo. Smooth skin with subtle subsurface scattering, hair as soft groomed strands, soft fabric with gentle folds and visible stitching, eyes with bright catchlights. The style changes only the finish (materials, lighting, fine detail), never the character's shapes or proportions. Warm soft studio key light from the front-left, soft fill, gentle rim light.",
  realista:
    "Style: a realistic professional studio photograph (photorealistic, 85mm lens, f/4, sharp focus on the eyes), natural skin texture with pores, real hair, real fabric. Soft warm key light from the front-left, soft fill, subtle rim light. Looks like a real person in a brand campaign photo shoot, friendly and approachable. No illustration, no 3D render look.",
  mascote:
    "Style: a premium 3D brand mascot render (like a mascot from a big retail or food brand's TV ads), soft velvety / matte materials (not plastic), subtle subsurface scattering, glossy eyes with catchlights. The style changes only the finish, never the mascot's shapes or proportions. Warm soft studio key light, soft fill and rim light.",
};

/** Como ler a imagem de referência (o render 3D do criador): é O personagem, não um rascunho. */
export function renderGuide(config: CharacterConfig, style: PortraitStyle): string {
  const keep =
    "head shape and size, head-to-body ratio, face width, eye size, shape and spacing, eyebrows, nose, mouth, cheeks, facial hair, hairstyle and its silhouette, body shape, colors, clothing, accessories and the text on the chest";
  if (isOwnAvatar(config))
    return "The first reference image is a 3D avatar made from a real person. It IS the character: keep this exact person (face shape, nose, eyes, eyebrows, mouth, skin tone, age, hairstyle, hair color, body type) and the same clothes and colors. Do not swap in another person and do not add a mustache, apron, glasses or accessories that are not in the image.";
  if (style === "realista")
    return `The first reference image is the character made in our 3D character creator (a stylized, toy-like figure). Show it as a real person who is unmistakably this character: same ${keep}, translated to real human anatomy.`;
  return `The first reference image IS the character, rendered in our 3D character creator. Recreate this exact same character as a final high-quality render, like a polished frame of the same 3D model. Keep exactly its ${keep}. If the head is big and very round, it stays big and very round; if the face is wide with small features, it stays that way. Do not redesign it, do not turn it into a realistic or generic human, do not slim the face, do not shrink the head. If the text below disagrees with the image, follow the image.`;
}

/** Prompt do retrato neutro (1ª imagem, referência das outras). */
export function neutralPrompt(config: CharacterConfig, style: PortraitStyle, opts: { hasSelfie: boolean; hasRender: boolean }): string {
  const key = keyColorFor(config);
  const refs = [
    opts.hasRender ? renderGuide(config, style) : "",
    opts.hasSelfie
      ? `The ${opts.hasRender ? "second" : "first"} reference image is a selfie of the real person: keep their facial identity (face shape, nose, eyes, eyebrows, smile, skin tone, age) faithfully${style === "realista" ? "" : ", translated into the character's design and the style below"}.`
      : "",
  ].filter(Boolean);
  return [
    "Create a brand character portrait.",
    ...refs,
    STYLE[style],
    describeCharacter(config, style),
    style === "mascote"
      ? "Framing: the whole mascot from the head down to the waist/lower body, centered, facing the camera, looking straight into the lens, arms relaxed. Leave space above the head."
      : "Framing: medium shot from the waist up, centered, body facing the camera, looking straight into the lens, shoulders relaxed, arms down at the sides with hands out of frame. The whole head and hair fully inside the frame with space above.",
    "Expression: friendly and confident, gentle closed-mouth smile.",
    `Background: a perfectly flat, uniform, pure chroma ${key.name} (${key.hex}) background, no gradient, no vignette, no shadow on the background, no floor, no props, no text other than what is printed or embroidered on the clothes. The character must not contain any ${key.name}.`,
  ].join("\n\n");
}

const EDIT_BASE =
  "Edit this image. Keep EVERYTHING identical: same character, same pose, same head position, size and angle, same framing and camera, same clothes, same lighting, same flat background color. Change ONLY the face as described:";

/** Prompt de edição de uma expressão (referência: o neutro gerado). */
export function expressionPrompt(key: Exclude<PortraitKey, "neutro">, style: PortraitStyle): string {
  const teeth = style === "mascote" ? "" : " Natural-looking teeth, not too many, not too white.";
  const face: Record<typeof key, string> = {
    feliz: `a big warm genuine smile with the mouth open showing the upper teeth, cheeks raised, eyes slightly squinted with joy, eyebrows relaxed and raised.${teeth}`,
    falando:
      "in the middle of speaking a word: mouth naturally open as when saying 'ah', jaw dropped slightly, upper teeth barely visible, tongue hidden, friendly eyes, eyebrows relaxed. Keep any mustache or beard shape.",
    piscando: "both eyes fully closed in a natural relaxed blink (upper eyelids down, eyelashes visible), keep the same gentle closed-mouth smile. Do not change anything else.",
  };
  return `${EDIT_BASE} ${face[key]}`;
}
