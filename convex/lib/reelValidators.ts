// Validators do roteiro do personagem no post (posts.characterScript). Arquivo separado: o schema não
// pode importar reelCharacter (que puxa _generated/api).
import { v } from "convex/values";

const mouthShape = v.union(
  v.literal("repouso"),
  v.literal("fechada"),
  v.literal("entreaberta"),
  v.literal("aberta"),
  v.literal("o"),
  v.literal("ei"),
  v.literal("fv"),
);
const upperState = v.union(
  v.literal("N"),
  v.literal("sobrancelhas"),
  v.literal("pergunta"),
  v.literal("franzir"),
  v.literal("sorriso"),
  v.literal("semicerrado"),
  v.literal("olharE"),
  v.literal("olharD"),
  v.literal("olharCima"),
);
/** (D5) Boca pela voz e atuação da fala (contracts/character: MouthCue, ActingTrack). */
export const mouthCuesValidator = v.array(v.object({ t: v.number(), s: mouthShape }));
export const actingValidator = v.object({
  track: v.array(v.object({ t: v.number(), s: upperState })),
  nods: v.array(v.number()),
  tilts: v.array(v.object({ a: v.number(), b: v.number() })),
  blinks: v.array(v.number()),
});

export const characterLineValidator = v.object({
  slot: v.union(v.literal("gancho"), v.literal("pip"), v.literal("cta")),
  takeIndex: v.optional(v.number()),
  text: v.string(),
  expression: v.optional(v.union(v.literal("feliz"), v.literal("surpreso"), v.literal("piscadinha"), v.literal("neutro"))),
  audioStorageId: v.optional(v.string()),
  audioMs: v.optional(v.number()),
  mouthCues: v.optional(mouthCuesValidator),
  acting: v.optional(actingValidator),
});
/** (V1) Narração contínua (contracts/character: NarrationBlock). */
export const narrationBlockValidator = v.object({
  slot: v.union(v.literal("gancho"), v.literal("corte"), v.literal("cta")),
  takeIndex: v.optional(v.number()),
  source: v.string(),
  text: v.string(),
  audioStorageId: v.optional(v.string()),
  audioMs: v.optional(v.number()),
});
/** (V2) Roteiro de locução contínuo (contracts/character: StoredVoiceScript). */
export const voiceScriptValidator = v.object({
  lines: v.array(
    v.object({
      role: v.union(v.literal("gancho"), v.literal("corte"), v.literal("pip"), v.literal("cta")),
      takeIndex: v.optional(v.number()),
      speaker: v.union(v.literal("personagem"), v.literal("narrador")),
      text: v.string(),
    }),
  ),
  by: v.union(v.literal("gemini"), v.literal("reserva")),
  method: v.union(v.literal("continua"), v.literal("por_frase"), v.literal("sem_audio"), v.literal("sem_voz")),
});
export const characterScriptValidator = v.object({
  characterId: v.string(),
  lines: v.array(characterLineValidator),
  reason: v.string(),
  narration: v.optional(v.array(narrationBlockValidator)),
  voiceScript: v.optional(voiceScriptValidator),
});
