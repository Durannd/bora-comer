// Prompts do kit de rosto (frente D5): edições do retrato neutro que mudam SÓ a boca (formas do lip-sync) ou
// SÓ a parte de cima do rosto (expressões). Adaptados ao tipo: gente, mascote (bicho) ou objeto animado — no
// mascote/objeto a "boca" e as "sobrancelhas" são as do desenho dele; sem sobrancelha, olhos/orelhas/corpo.
import type { FaceKitKind, MouthShape, UpperState } from "./contracts/character";

export type KitMouthKey = Exclude<MouthShape, "repouso">;
/** Estados da parte de cima que o kit gerado traz (os de olhar ficam de fora: pouco confiáveis no pet/objeto). */
export const KIT_UPPER_KEYS = ["sobrancelhas", "franzir", "sorriso", "semicerrado"] as const satisfies ReadonlyArray<Exclude<UpperState, "N">>;
export type KitUpperKey = (typeof KIT_UPPER_KEYS)[number];
export const KIT_MOUTH_KEYS: KitMouthKey[] = ["fechada", "entreaberta", "aberta", "o", "ei", "fv"];
/** Unidades do orçamento diário por kit (uma por imagem gerada). */
export const FACE_KIT_BUDGET_UNITS = KIT_MOUTH_KEYS.length + KIT_UPPER_KEYS.length;

const WHO: Record<FaceKitKind, string> = {
  humano: "character",
  mascote: "mascot",
  objeto: "animated object character",
};

const KEEP_ALL =
  "Edit this image. Keep EVERYTHING else identical, pixel for pixel: same character, same pose, same head/body position, size and angle, same outline and silhouette, same framing and camera, same clothes and accessories, same lighting, same flat background color. Do not move, rotate or rescale anything.";

function keepMouth(kind: FaceKitKind): string {
  return kind === "humano"
    ? "Keep the nose, mouth, lips, mustache/beard and chin exactly as they are (mouth closed, unchanged)."
    : "Keep the mouth exactly as it is (unchanged).";
}

function keepUpper(kind: FaceKitKind): string {
  return kind === "humano"
    ? "Keep the eyes, eyebrows, forehead, hair, ears and nose exactly as they are."
    : "Keep the eyes, eyebrows (if any), ears and the top of the head exactly as they are.";
}

/** O que muda na boca (forma do lip-sync, no meio de uma palavra, natural). */
const MOUTH: Record<KitMouthKey, string> = {
  fechada: "lips gently pressed together and closed, as when saying 'M', 'B' or 'P'. No teeth visible. Neutral, not smiling.",
  entreaberta: "lips slightly parted with the teeth almost together, as when saying 'S' or 'T'. A narrow opening.",
  aberta: "mouth wide open as when saying a long 'a' ('ah'), jaw clearly dropped, tongue low and barely visible.",
  o: "lips rounded into an 'o' as when saying 'ó' or 'u', medium round opening, lips a bit forward.",
  ei: "mouth half open and a bit wider, as when saying 'é' or 'i' ('sim'), upper teeth visible, lips stretched to the sides.",
  fv: "upper teeth gently resting on the lower lip, as when saying 'F' or 'V'.",
};

/** O que muda na parte de cima, por tipo (sem sobrancelha: olhos, pálpebras, orelhas, antenas, topo do corpo). */
const UPPER: Record<KitUpperKey, Record<FaceKitKind, string>> = {
  sobrancelhas: {
    humano: "both eyebrows raised noticeably, showing interest and emphasis, eyes a bit wider open, light horizontal wrinkles on the forehead. Eyes still looking straight at the camera.",
    mascote:
      "an interested, emphatic look: eyebrows (or brow markings) raised and eyes a bit wider open; if it has ears, the ears perk up slightly WITHOUT changing the outline much. Eyes still looking at the camera.",
    objeto:
      "an interested, emphatic look: its drawn eyebrows (if any) raised and its eyes a bit wider open, like a cartoon character reacting. Eyes still looking at the camera.",
  },
  franzir: {
    humano: "eyebrows drawn together and slightly lowered in a mild, concerned frown (thinking about a problem), a small vertical crease between the brows. Not angry, just concerned.",
    mascote: "a mild, concerned frown: brows (or the skin above the eyes) drawn together and slightly lowered, eyes a little narrower. Cute, not angry.",
    objeto: "a mild, concerned cartoon frown: the eyes tilt inward and get a little narrower, like a worried cartoon character. Cute, not angry.",
  },
  sorriso: {
    humano:
      "happy smiling eyes (a genuine Duchenne smile in the eyes): lower eyelids push up into a gentle curve, eyes crescent-shaped and a bit narrower, small laugh lines at the outer corners. Eyebrows stay neutral, not worried.",
    mascote: "happy smiling eyes: the eyes become joyful upward crescents (cartoon happy eyes), cheeks under the eyes lifted a little. Warm and cheerful.",
    objeto: "happy smiling eyes: the eyes become joyful upward crescents (cartoon happy eyes). Warm and cheerful.",
  },
  semicerrado: {
    humano: "friendly, relaxed half-closed eyes (upper eyelids lowered about a third), a soft amiable look, eyebrows relaxed. Eyes looking at the camera.",
    mascote: "friendly, relaxed half-closed eyes (upper eyelids lowered about a third), a soft content look.",
    objeto: "friendly, relaxed half-closed eyes (upper eyelids lowered about a third), a soft content look.",
  },
};

export function mouthKitPrompt(key: KitMouthKey, kind: FaceKitKind): string {
  const who = WHO[kind];
  const draw = kind === "humano" ? "" : ` It is a ${who}: use its own drawn mouth, in the same style.`;
  return `${KEEP_ALL} ${keepUpper(kind)} Change ONLY the mouth (lips, teeth, jaw opening) into a lip-sync mouth shape, mid-word, relaxed natural face:${draw} ${MOUTH[key]}`;
}

export function upperKitPrompt(key: KitUpperKey, kind: FaceKitKind): string {
  const area =
    kind === "humano" ? "the eyebrows, the eyelids and the forehead skin" : "the eyes, the eyelids, the eyebrows or brow area and, if it has them, the ears";
  return `${KEEP_ALL} ${keepMouth(kind)} Change ONLY ${area}, as described (a subtle expression for a friendly animated presenter, mid-sentence): ${UPPER[key][kind]}`;
}
