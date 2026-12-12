// Formato do pedido de render (POST /api/render): tudo que entra passa por aqui antes de virar vídeo ou imagem.
// Campo que não está no esquema é descartado pelo Zod; por isso cada chave nova do Reel precisa entrar aqui.
import { z } from "zod";
import { direcaoSchema } from "../../convex/lib/direcao";
import { LOOK_IDS } from "../../convex/lib/lookTypes";
import { LIMITS } from "../../convex/lib/slides";

// Só http(s): o Chrome do sandbox roda sem web security, então file:, data: e afins ficam de fora.
const url = z.url({ protocol: /^https?$/ }).max(2048);
const take = z.object({
  src: url,
  kind: z.enum(["image", "video"]),
  start: z.number().min(0),
  end: z.number().min(0),
  overlay: z.string().max(500),
  hint: z.string().max(300).optional(),
});
// Personagem no Reel (convex/lib/reelCharacter → ReelCharacterInput). `config` segue como veio (o palco
// 3D lê); aqui só o tamanho do pedido e os campos que a linha do tempo usa.
const characterLine = z.object({
  slot: z.enum(["gancho", "pip", "cta"]),
  takeIndex: z.number().int().min(0).max(30).optional(),
  text: z.string().max(200),
  expression: z.enum(["feliz", "surpreso", "piscadinha", "neutro"]).optional(),
  audioStorageId: z.string().max(200).optional(),
  audioMs: z.number().min(0).max(15_000).optional(),
  audioUrl: url.optional(),
  // (D5) Boca pela voz e atuação da fala (ms do início da fala).
  mouthCues: z.array(z.object({ t: z.number().min(0).max(20_000), s: z.enum(["repouso", "fechada", "entreaberta", "aberta", "o", "ei", "fv"]) })).max(600).optional(),
  acting: z
    .object({
      track: z.array(z.object({ t: z.number().min(0).max(20_000), s: z.enum(["N", "sobrancelhas", "pergunta", "franzir", "sorriso", "semicerrado", "olharE", "olharD", "olharCima"]) })).max(200),
      nods: z.array(z.number().min(0).max(20_000)).max(100),
      tilts: z.array(z.object({ a: z.number().min(0).max(20_000), b: z.number().min(0).max(20_000) })).max(50),
      blinks: z.array(z.number().min(0).max(20_000)).max(100),
    })
    .optional(),
});
// (D5) Kit de rosto: recortes em URL com a caixa em px do retrato.
const kitBox = z.tuple([z.number().int().min(0).max(4096), z.number().int().min(0).max(4096), z.number().int().min(0).max(4096), z.number().int().min(0).max(4096)]);
const kitPatch = z.object({ src: url, box: kitBox });
const faceKit = z.object({
  size: z.number().int().min(64).max(4096),
  kind: z.enum(["humano", "mascote", "objeto"]).optional(),
  mouth: z.record(z.string(), kitPatch),
  upper: z.record(z.string(), kitPatch),
  blink: kitPatch.optional(),
});
const character = z.object({
  name: z.string().max(80),
  thumbnailUrl: url.optional(),
  thumbnailAltUrl: url.optional(),
  modelUrl: url.optional(),
  mode: z.enum(["3d", "2d"]).optional(),
  portraits: z
    .object({ neutro: url, feliz: url.optional(), falando: url.optional(), piscando: url.optional() })
    .optional(),
  faceKit: faceKit.optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  lines: z.array(characterLine).max(6),
});
// (V1) Narração contínua: blocos com o áudio (URL), a duração e o texto (falado + o da tela). `startMs` é
// informativo; a composição recalcula o início pela mesma linha do tempo.
const narrationBlock = z.object({
  slot: z.enum(["gancho", "corte", "cta"]),
  takeIndex: z.number().int().min(0).max(30).optional(),
  source: z.string().max(500),
  text: z.string().max(500),
  audioUrl: url,
  audioMs: z.number().positive().max(30_000),
  startMs: z.number().min(0).max(120_000).optional(),
});
export const reelBody = z.object({
  kind: z.literal("reel"),
  inputProps: z.object({
    takes: z.array(take).min(1).max(30),
    hook: z.string().max(500),
    cta: z.string().max(200),
    handle: z.string().max(100).optional(),
    brandName: z.string().max(120).optional(),
    brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    // S2: Identidade da Casa (sem isto o zod descartaria as chaves e o Reel sairia com as fontes do app).
    brandFonts: z.object({ heading: z.string().max(60), body: z.string().max(60) }).optional(),
    logoUrl: url.optional(),
    ctaUrl: url.optional(),
    character: character.optional(),
    narration: z.array(narrationBlock).max(34).optional(),
    // E2: estilo visual (sem ele o zod descartaria a chave e o servidor sairia no Clássico).
    look: z.enum(LOOK_IDS).optional(),
    // Direção de arte: inválida não derruba o pedido; o vídeo sai no desenho de sempre.
    direcao: direcaoSchema.optional().catch(undefined),
  }),
});
export const slidesBody = z.object({
  kind: z.literal("slides"),
  inputProps: z.object({
    aspect: z.enum(["1:1", "4:5", "9:16"]),
    // O desenho valida as camadas (convex/lib/slides); aqui só o tamanho do pedido.
    slides: z.array(z.object({ layers: z.array(z.record(z.string(), z.unknown())).max(LIMITS.layers) }).passthrough()).min(1).max(LIMITS.slides),
    media: z.record(z.string(), z.object({ url: url.nullable(), kind: z.enum(["image", "video"]) })),
  }),
});
export const renderBody = z.discriminatedUnion("kind", [reelBody, slidesBody]);

/** Pedido já conferido (o que os provedores de render recebem). */
export type RenderRequest = z.infer<typeof renderBody>;
export type ReelRequest = z.infer<typeof reelBody>;
export type SlidesRequest = z.infer<typeof slidesBody>;
