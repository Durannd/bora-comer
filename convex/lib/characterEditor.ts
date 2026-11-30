// Criador de personagem passo a passo (frente D8): lógica pura do editor. Passos com a câmera de cada um,
// histórico com desfazer/refazer (arrastar um slider vira UM passo), sorteio "Aleatório" com semente, presets
// "Comece por um rosto" e "Comece por um bicho" e o texto dos sliders. Testado em tests/character-editor.test.ts.
import {
  baseModelOf,
  CLOTH_COLORS,
  EYE_COLORS,
  HAIR_COLORS,
  MORPHS,
  normalizeConfig,
  PARTS,
  SKIN_TONES,
  SPECIES,
  speciesOf,
  withSpecies,
  type BaseModelKind,
  type MorphDef,
} from "./characterCatalog";
import type { CharacterConfig } from "./contracts/character";

// ---------- passos ----------

export type StepId = "tipo" | "rosto" | "cabelo" | "roupa" | "voz" | "pronto";
export type Step = { id: StepId; label: string; short: string; hint: string; focus: "rosto" | "corpo" };

export const STEPS: Step[] = [
  { id: "tipo", label: "Tipo", short: "Tipo", hint: "Gente, bicho ou comida", focus: "corpo" },
  { id: "rosto", label: "Rosto", short: "Rosto", hint: "Olhos, boca e jeitão", focus: "rosto" },
  { id: "cabelo", label: "Cabelo e acessórios", short: "Cabelo", hint: "Corte, barba, óculos, chapéu", focus: "rosto" },
  { id: "roupa", label: "Roupa e marca", short: "Roupa", hint: "Uniforme e as cores da casa", focus: "corpo" },
  { id: "voz", label: "Voz e jeito", short: "Voz", hint: "Nome, bordões e voz", focus: "rosto" },
  { id: "pronto", label: "Pronto", short: "Pronto", hint: "Onde ele aparece e salvar", focus: "corpo" },
];

/** Passos de cada tipo: o avatar próprio (GLB) não tem rosto, cabelo nem roupa para editar aqui. */
export function stepsFor(kind: BaseModelKind): Step[] {
  if (kind === "proprio") return STEPS.filter((s) => s.id === "tipo" || s.id === "voz" || s.id === "pronto");
  return STEPS;
}

/** Passo vizinho (−1 volta, +1 avança), preso nas pontas. */
export function nextStep(kind: BaseModelKind, current: StepId, dir: 1 | -1): StepId {
  const list = stepsFor(kind);
  const i = Math.max(0, list.findIndex((s) => s.id === current));
  return list[Math.min(list.length - 1, Math.max(0, i + dir))].id;
}

// ---------- histórico ----------

export type History<T> = { past: T[]; present: T; future: T[]; /** Gesto em andamento (slider sendo arrastado). */ gesture?: string };
export const HISTORY_LIMIT = 60;

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/**
 * Nova versão. Com `gesture` (ex.: "morph:altura"), as mudanças seguidas do mesmo gesto viram um passo só:
 * a primeira guarda o "antes" e as próximas só trocam o presente. `endGesture` fecha o gesto.
 */
export function pushHistory<T>(h: History<T>, next: T, gesture?: string): History<T> {
  if (Object.is(next, h.present)) return h;
  if (gesture && h.gesture === gesture) return { ...h, present: next, future: [] };
  const past = [...h.past, h.present].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], gesture };
}

export function endGesture<T>(h: History<T>): History<T> {
  return h.gesture ? { ...h, gesture: undefined } : h;
}

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

/** Troca tudo (abrir outro personagem): histórico zerado. */
export function resetHistory<T>(present: T): History<T> {
  return createHistory(present);
}

// ---------- sorteio ----------

/** Gerador determinístico (mulberry32): a mesma semente dá o mesmo personagem. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length) % list.length];
const ids = (slot: keyof typeof PARTS) => PARTS[slot].options.map((o) => o.id);

/**
 * Personagem sorteado do mesmo tipo (gente sorteia rosto, cabelo e acessórios; mascote sorteia espécie, cores e
 * acessórios). Mantém o que não é aparência: nome, voz, personalidade, aparições, marca e cor do avental.
 */
export function randomConfig(current: CharacterConfig, seed: number): CharacterConfig {
  const r = rng(seed);
  const kind = baseModelOf(current.baseModel).kind;
  const jitter = (d: MorphDef) => Math.min(1, Math.max(0, d.def + (r() - 0.5) * 0.7));
  const morphs = Object.fromEntries(MORPHS.map((d) => [d.key, d.key === "idade" ? (r() < 0.25 ? r() * 0.6 : 0) : jitter(d)]));
  const roll = (p: number) => r() < p;
  if (kind === "mascote") {
    const sp = pick(r, SPECIES);
    const next = withSpecies({ ...current, morphs }, sp.id);
    return normalizeConfig({
      ...next,
      parts: {
        ...next.parts,
        especie: sp.id,
        olhosFormato: pick(r, ids("olhosFormato")),
        sobrancelhaFormato: pick(r, ids("sobrancelhaFormato")),
        chapeu: roll(0.4) ? pick(r, ["chef", "bone", "boneTras", "bandana"]) : "nenhum",
        oculos: roll(0.25) ? pick(r, ["redondo", "gatinho", "grandao", "sol"]) : "nenhum",
        acessorio: pick(r, ["nenhum", "gravata", "lenco", "flor"]),
        roupa: roll(0.75) ? "avental" : "nenhuma",
      },
    });
  }
  const hair = pick(r, ids("cabelo"));
  const beard = roll(0.4) ? pick(r, ids("barba").filter((b) => b !== "nenhuma")) : "nenhuma";
  return normalizeConfig({
    ...current,
    baseModel: kind === "proprio" ? "boneco" : current.baseModel,
    morphs,
    parts: {
      ...current.parts,
      cabelo: hair,
      barba: beard,
      formato: pick(r, ids("formato")),
      olhosFormato: pick(r, ids("olhosFormato")),
      sobrancelhaFormato: pick(r, ids("sobrancelhaFormato")),
      marcas: roll(0.3) ? pick(r, ids("marcas")) : "nenhuma",
      oculos: roll(0.3) ? pick(r, ids("oculos").filter((o) => o !== "nenhum")) : "nenhum",
      chapeu: roll(0.25) ? pick(r, ids("chapeu").filter((o) => o !== "nenhum")) : "nenhum",
    },
    colors: {
      ...current.colors,
      pele: pick(r, SKIN_TONES),
      cabelo: pick(r, roll(0.85) ? HAIR_COLORS.slice(0, 9) : HAIR_COLORS),
      olhos: pick(r, EYE_COLORS),
      roupa: roll(0.6) ? current.colors.roupa : pick(r, CLOTH_COLORS),
      sobrancelha: undefined,
    },
  });
}

// ---------- presets ----------

export type Preset = { id: string; label: string; patch: Record<string, unknown> };

/** "Comece por um rosto": pontos de partida variados (o dono ajusta depois). */
export const FACE_PRESETS: Preset[] = [
  {
    id: "seu-ze",
    label: "Seu Zé",
    patch: { morphs: { corpo: 0.62, barriga: 0.6, sorriso: 0.85, idade: 0.45 }, parts: { cabelo: "careca", barba: "bigodao", formato: "redondo" }, colors: { pele: "#c68863", cabelo: "#9a9a9a" } },
  },
  {
    id: "dona-cida",
    label: "Dona Cida",
    patch: { morphs: { idade: 0.55, bochechas: 0.7 }, parts: { cabelo: "coque", barba: "nenhuma", oculos: "redondo", formato: "oval" }, colors: { pele: "#e2aa84", cabelo: "#e8e4de" } },
  },
  {
    id: "cris",
    label: "Cris",
    patch: { morphs: { olhosTamanho: 0.7, labios: 0.7 }, parts: { cabelo: "black", barba: "nenhuma", formato: "coracao", olhosFormato: "redondo" }, colors: { pele: "#6b3c24", cabelo: "#16110e" } },
  },
  {
    id: "rafa",
    label: "Rafa",
    patch: { morphs: { queixo: 0.7, sobrancelhas: 0.7 }, parts: { cabelo: "degrade", barba: "curta", formato: "quadrado" }, colors: { pele: "#8a5233", cabelo: "#16110e" } },
  },
  {
    id: "bia",
    label: "Bia",
    patch: { morphs: { bochechas: 0.6 }, parts: { cabelo: "franja", barba: "nenhuma", marcas: "sardas", oculos: "gatinho" }, colors: { pele: "#f6dcc8", cabelo: "#a5432a", olhos: "#3f6f9a" } },
  },
  {
    id: "jow",
    label: "Jow",
    patch: { parts: { cabelo: "trancas", barba: "nenhuma", chapeu: "boneTras", formato: "oval" }, colors: { pele: "#4a2817", cabelo: "#16110e" } },
  },
  {
    id: "lu",
    label: "Lu",
    patch: { parts: { cabelo: "ondulado", barba: "nenhuma", formato: "oval", olhosFormato: "amendoado" }, colors: { pele: "#a96d48", cabelo: "#4b2e1f" } },
  },
  {
    id: "kenji",
    label: "Kenji",
    patch: { parts: { cabelo: "coqueSamurai", barba: "cavanhaque", olhosFormato: "puxado", formato: "comprido" }, colors: { pele: "#efc6a5", cabelo: "#16110e" } },
  },
];

/** Aplica um preset de rosto sobre o boneco (mantém nome, voz, marca e roupa). */
export function applyFacePreset(current: CharacterConfig, preset: Preset): CharacterConfig {
  const base = normalizeConfig({ ...current, baseModel: "boneco" });
  const p = preset.patch as { morphs?: object; parts?: object; colors?: object };
  return normalizeConfig({
    ...base,
    morphs: { ...Object.fromEntries(MORPHS.map((m) => [m.key, m.def])), ...p.morphs },
    parts: { ...base.parts, oculos: "nenhum", marcas: "nenhuma", chapeu: "nenhum", ...p.parts },
    colors: { ...base.colors, sobrancelha: undefined, ...p.colors },
  });
}

/** "Comece por um bicho": vira mascote da espécie, com as cores dela. */
export function applySpecies(current: CharacterConfig, speciesId: string): CharacterConfig {
  const wasMascot = baseModelOf(current.baseModel).kind === "mascote";
  const next = withSpecies({ ...current, baseModel: "mascote" }, speciesOf(speciesId).id);
  // Vindo da gente: sem chapéu/óculos herdados que não combinam; o avental com a marca fica.
  if (!wasMascot) next.parts = { ...next.parts, oculos: "nenhum", chapeu: "nenhum", acessorio: "nenhum", roupa: "avental" };
  return normalizeConfig(next);
}

// ---------- sliders ----------

/** Texto do slider: número de 0 a 100 e a palavra da ponta mais perto ("médio" no meio). */
export function sliderText(def: Pick<MorphDef, "min" | "max">, value: number): { value: number; word: string } {
  const v = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0.5));
  const word = v < 0.34 ? def.min : v > 0.66 ? def.max : "médio";
  return { value: Math.round(v * 100), word };
}

/** Sliders do passo (rosto do mascote não tem formato humano: sem idade, maçãs, nariz e lábios). */
export function slidersFor(group: "corpo" | "rosto", kind: BaseModelKind): MorphDef[] {
  const hiddenOnMascot = new Set(["idade", "macas", "nariz", "narizLargura", "labios", "queixo", "cabecaAltura"]);
  return MORPHS.filter((m) => m.group === group && (kind !== "mascote" || !hiddenOnMascot.has(m.key)));
}
