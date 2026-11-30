// Validators da música do Reel (posts.audio.ig / options), compartilhados pelo schema e por convex/music.ts.
import { v } from "convex/values";

export const moodValidator = v.union(v.literal("animada"), v.literal("calma"), v.literal("emotiva"));

export const igTrackValidator = v.object({
  audioId: v.string(),
  title: v.string(),
  artist: v.string(),
  durationMs: v.optional(v.number()),
  coverUrl: v.optional(v.string()),
  previewUrl: v.optional(v.string()),
  permalink: v.optional(v.string()),
  trending: v.boolean(),
  mood: moodValidator,
  bpm: v.optional(v.number()),
  instrumental: v.optional(v.boolean()),
});

export const audioKindValidator = v.union(v.literal("em_alta"), v.literal("original"), v.literal("royalty_free"));

/**
 * Áudio do post. `kind`/`name` são os de sempre (aprendizados e lista leem); o resto é opcional e só existe
 * quando a Audio API do Instagram (Facebook Login) está conectada: `ig` é a música escolhida, `options` as
 * 3 sugestões da Nina, `off` = o dono pediu sem música, `reason` = por que a Nina escolheu (uma frase).
 */
export const postAudioValidator = v.object({
  kind: audioKindValidator,
  name: v.string(),
  ig: v.optional(igTrackValidator),
  options: v.optional(v.array(igTrackValidator)),
  off: v.optional(v.boolean()),
  reason: v.optional(v.string()),
  /** Quando as prévias (download_url, ~1,5 dia) foram buscadas. */
  fetchedAt: v.optional(v.number()),
  /** O Reel tem fala (personagem/narração): música baixa. */
  voice: v.optional(v.boolean()),
  /** Os cortes foram ajustados à batida desta faixa (audioId). */
  beatSyncedFor: v.optional(v.string()),
  /** A publicação saiu sem a música porque o Instagram recusou o áudio. */
  droppedAt: v.optional(v.number()),
  /** A última busca falhou (token vencido, Instagram fora): uma frase para a prévia. */
  pickError: v.optional(v.string()),
});
