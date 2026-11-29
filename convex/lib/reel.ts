// Linha do tempo do Reel com o personagem (lógica pura, testável): a MESMA função dá a duração do preview
// (Player), do MP4 no navegador e do render no servidor — se um deles calculasse diferente, os vídeos
// sairiam com tamanhos diferentes. Também: tempo de fala, legenda palavra a palavra e boca sem áudio.
import { CHARACTER_HOOK_MAX_MS, CHARACTER_MAX_SCREEN_SHARE, type CharacterLine } from "./contracts/character";

export const REEL_FPS = 30;
export const REEL_WIDTH = 1080;
export const REEL_HEIGHT = 1920;
/** Teto do Reel renderizado no navegador (memória do aparelho e limite prático do Instagram). */
export const REEL_MAX_SECONDS = 60;
/** Cartão final com a chamada (CTA), sem personagem falando. */
export const CTA_SECONDS = 2;
/** Cartão final com o personagem falando: nunca passa disso. */
export const CTA_MAX_SECONDS = 3.5;
/** Sobreposição entre cortes: o corte seguinte entra por cima do anterior (zoom, deslize, chicote). */
export const TRANSITION_FRAMES = 9;
/** Zonas que a interface do Instagram cobre no Reel (topo: perfil/aba; base: legenda, botões). */
export const SAFE = { top: 220, bottom: 380, side: 64 } as const;

export type TimelineTake = { start: number; end: number; hint?: string };
export type TimelineItem = { from: number; frames: number };

export function takeSeconds(t: Pick<TimelineTake, "start" | "end">): number {
  return Math.max(0.8, t.end - t.start);
}

/** Cortes em sequência (sem personagem nem cartão final), até o teto de 60 s. */
export function buildTimeline(takes: Array<Pick<TimelineTake, "start" | "end">>, fps = REEL_FPS): { items: TimelineItem[]; total: number } {
  const items: TimelineItem[] = [];
  let from = 0;
  for (const t of takes) {
    const frames = Math.round(takeSeconds(t) * fps);
    if (from + frames > REEL_MAX_SECONDS * fps) break;
    items.push({ from, frames });
    from += frames;
  }
  return { items, total: Math.max(1, from) };
}

// ---------- fala ----------

export const wordsOf = (text: string) => text.trim().split(/\s+/).filter(Boolean);

/** Duração de uma fala: áudio real quando há; sem voz, ~3 palavras por segundo + respiro. */
export function speechMs(line: Pick<CharacterLine, "text" | "audioMs">): number {
  if (line.audioMs && line.audioMs > 0) return line.audioMs;
  const words = wordsOf(line.text);
  if (!words.length) return 0;
  const chars = words.join("").length;
  return Math.round(350 + words.length * 230 + chars * 18);
}

/** Sílabas aproximadas (grupos de vogais) — só para o ritmo da boca e da legenda. */
export function syllables(word: string): number {
  const groups = word.toLowerCase().match(/[aeiouáàâãéêíóôõúü]+/g);
  return Math.max(1, groups?.length ?? 1);
}

export type WordTiming = { word: string; from: number; frames: number };

/** Divide `frames` entre as palavras proporcional às sílabas (palavra longa fica mais tempo). */
export function wordTimings(text: string, frames: number): WordTiming[] {
  const words = wordsOf(text);
  if (!words.length || frames <= 0) return [];
  const weights = words.map((w) => syllables(w) + 0.6);
  const sum = weights.reduce((a, b) => a + b, 0);
  const out: WordTiming[] = [];
  let acc = 0;
  for (const [i, word] of words.entries()) {
    const from = Math.round((acc / sum) * frames);
    acc += weights[i];
    const to = Math.round((acc / sum) * frames);
    out.push({ word, from, frames: Math.max(1, to - from) });
  }
  return out;
}

/** Índice da palavra falada no quadro (−1 antes da primeira; a última fica acesa até o fim). */
export function activeWord(timings: WordTiming[], frame: number): number {
  if (!timings.length || frame < timings[0].from) return -1;
  for (let i = timings.length - 1; i >= 0; i--) if (frame >= timings[i].from) return i;
  return -1;
}

/**
 * Boca sem áudio (voz "nenhuma"): abre e fecha uma vez por sílaba da palavra falada, fecha nas
 * pausas entre palavras e depois da última. 0 = fechada, 1 = aberta.
 */
export function mouthFromWords(timings: WordTiming[], frame: number): number {
  const i = activeWord(timings, frame);
  if (i < 0) return 0;
  const t = timings[i];
  const p = (frame - t.from) / t.frames;
  if (p >= 1) return 0;
  // Últimos 15% da palavra: boca fecha (pausa natural entre palavras).
  const body = Math.min(1, p / 0.85);
  if (p > 0.85) return 0;
  const open = Math.abs(Math.sin(Math.PI * syllables(t.word) * body));
  return Math.round(Math.min(1, 0.15 + open * 0.85) * 100) / 100;
}

/** Piscada (0 aberto → 1 fechado): a cada ~3–4,5 s, 4 quadros, ritmo estável por semente. */
export function blinkAt(frame: number, fps = REEL_FPS, seed = 7): number {
  let start = Math.round(fps * (0.6 + (seed % 5) * 0.2));
  let k = seed;
  while (start <= frame) {
    const d = frame - start;
    if (d < 4) return [0.5, 1, 1, 0.4][d];
    k = (k * 9301 + 49297) % 233280;
    start += Math.round(fps * (3 + (k / 233280) * 1.5));
  }
  return 0;
}

// ---------- personagem na linha do tempo ----------

export type PipSide = "esquerda" | "direita";

/**
 * Lado do PiP: o oposto de onde a mídia diz que está o produto ("à esquerda", "lado direito"...); sem
 * dica, alterna a partir da direita (polegar e botões do Instagram ficam à direita, mas o PiP fica acima deles).
 */
export function pipSide(index: number, hint?: string): PipSide {
  const h = (hint ?? "").toLowerCase();
  const left = /\besquerd/.test(h);
  const right = /\bdireit/.test(h);
  if (left && !right) return "direita";
  if (right && !left) return "esquerda";
  return index % 2 === 0 ? "direita" : "esquerda";
}

export type CharacterWindow = { from: number; frames: number; line: CharacterLine; lineIndex: number };
export type PipWindow = CharacterWindow & { side: PipSide; takeIndex: number };

export type ReelTimeline = {
  /** Cortes (cada um começa onde o anterior termina; a transição desenha por cima). */
  items: TimelineItem[];
  /** Cartão final (CTA) depois dos cortes; frames = 0 quando não há chamada. */
  cta: { from: number; frames: number };
  hook: CharacterWindow | null;
  pips: PipWindow[];
  /** Fala do personagem no cartão final (dentro de `cta`). */
  ctaLine: CharacterWindow | null;
  /** Quadros com o personagem na tela (para o teto de 35%). */
  characterFrames: number;
  total: number;
};

export type ReelTimelineInput = {
  takes: TimelineTake[];
  /** Texto da chamada final: vazio = sem cartão final. */
  cta?: string;
  /** Falas do personagem (já filtradas pelas aparições ligadas). */
  lines?: CharacterLine[];
};

const msToFrames = (ms: number, fps: number) => Math.round((ms / 1000) * fps);

/**
 * Monta a linha do tempo inteira. Regras do personagem (anti-pitoresco):
 * - gancho abre o vídeo em ≤ 3 s; o 1º corte ganha tempo para a foto aparecer depois da fala;
 * - PiP só a partir do 2º corte, 1 fala por corte, até 2 falas;
 * - personagem na tela ≤ 35% do vídeo: corta primeiro os PiPs (do último para o primeiro), depois a fala
 *   do CTA; o gancho só sai se sozinho passar do teto (com áudio não dá para encurtar a fala).
 */
export function buildReelTimeline({ takes, cta = "", lines = [] }: ReelTimelineInput, fps = REEL_FPS): ReelTimeline {
  const base = buildTimeline(takes, fps);
  const hookLine = lines.findIndex((l) => l.slot === "gancho" && wordsOf(l.text).length);
  const ctaLineIdx = cta.trim() ? lines.findIndex((l) => l.slot === "cta" && wordsOf(l.text).length) : -1;
  const pipCandidates = lines
    .map((line, lineIndex) => ({ line, lineIndex }))
    .filter(({ line }) => line.slot === "pip" && wordsOf(line.text).length)
    .slice(0, 2);

  const hookMs = hookLine >= 0 ? speechMs(lines[hookLine]) : 0;
  const hookHasAudio = hookLine >= 0 && Boolean(lines[hookLine].audioStorageId || lines[hookLine].audioMs);
  // Fala de gancho com áudio maior que 3 s não cabe: sai inteira (cortar a fala no meio é pior).
  let hookFrames = hookLine >= 0 && !(hookHasAudio && hookMs > CHARACTER_HOOK_MAX_MS) ? msToFrames(Math.min(hookMs, CHARACTER_HOOK_MAX_MS), fps) : 0;
  const ctaSpeech = ctaLineIdx >= 0 ? msToFrames(speechMs(lines[ctaLineIdx]), fps) : 0;
  let ctaSpeaks = ctaSpeech > 0 && ctaSpeech <= Math.round((CTA_MAX_SECONDS - 0.5) * fps);

  // PiPs: 1 por corte, do 2º corte em diante, no corte pedido (ou no próximo livre).
  const used = new Set<number>();
  let pips: Array<{ line: CharacterLine; lineIndex: number; takeIndex: number; frames: number }> = [];
  for (const { line, lineIndex } of pipCandidates) {
    const wanted = line.takeIndex !== undefined && line.takeIndex >= 1 && line.takeIndex < base.items.length ? line.takeIndex : 1;
    let ti = wanted;
    while (ti < base.items.length && used.has(ti)) ti++;
    if (ti >= base.items.length) continue;
    const frames = msToFrames(Math.min(speechMs(line), 3500), fps);
    if (!frames) continue;
    used.add(ti);
    pips.push({ line, lineIndex, takeIndex: ti, frames });
  }

  const layout = () => {
    const items: TimelineItem[] = [];
    let from = 0;
    for (const [i, it] of base.items.entries()) {
      let frames = it.frames;
      // Gancho: a foto do 1º corte aparece por pelo menos 1,2 s depois da fala.
      if (i === 0 && hookFrames) frames = Math.max(frames, hookFrames + Math.round(1.2 * fps));
      // PiP: o corte dura a fala + respiro (entrada/saída do personagem).
      const pip = pips.find((p) => p.takeIndex === i);
      if (pip) frames = Math.max(frames, pip.frames + Math.round(0.7 * fps));
      items.push({ from, frames });
      from += frames;
    }
    const ctaFrames = cta.trim() ? (ctaSpeaks ? Math.max(CTA_SECONDS * fps, ctaSpeech + Math.round(0.6 * fps)) : CTA_SECONDS * fps) : 0;
    const total = Math.max(1, from + ctaFrames);
    const pipFrames = pips.reduce((s, p) => s + p.frames + Math.round(0.4 * fps), 0);
    const ctaChar = ctaSpeaks ? ctaFrames : 0;
    // Gancho: conta também a saída (o personagem encolhe e sai em ~8 quadros).
    const hookChar = hookFrames ? hookFrames + 8 : 0;
    return { items, ctaFrom: from, ctaFrames, total, characterFrames: hookChar + pipFrames + ctaChar };
  };

  let l = layout();
  const fits = () => l.characterFrames <= CHARACTER_MAX_SCREEN_SHARE * l.total;
  while (!fits() && pips.length) {
    pips = pips.slice(0, -1);
    l = layout();
  }
  if (!fits() && ctaSpeaks) {
    ctaSpeaks = false;
    l = layout();
  }
  if (!fits() && hookFrames) {
    const budget = Math.floor(CHARACTER_MAX_SCREEN_SHARE * l.total) - 8;
    // Sem áudio dá para falar mais rápido (até 1,2 s); com áudio, ou cabe inteiro ou sai.
    hookFrames = !hookHasAudio && budget >= Math.round(1.2 * fps) ? budget : 0;
    l = layout();
    if (!fits()) {
      hookFrames = 0;
      l = layout();
    }
  }

  const pipWindows: PipWindow[] = pips.map((p, i) => ({
    from: l.items[p.takeIndex].from + Math.round(0.35 * fps),
    frames: p.frames,
    line: p.line,
    lineIndex: p.lineIndex,
    takeIndex: p.takeIndex,
    side: pipSide(i, takes[p.takeIndex]?.hint),
  }));
  return {
    items: l.items,
    cta: { from: l.ctaFrom, frames: l.ctaFrames },
    hook: hookFrames ? { from: 0, frames: hookFrames, line: lines[hookLine], lineIndex: hookLine } : null,
    pips: pipWindows,
    ctaLine: ctaSpeaks
      ? { from: l.ctaFrom + Math.round(0.35 * fps), frames: ctaSpeech, line: lines[ctaLineIdx], lineIndex: ctaLineIdx }
      : null,
    characterFrames: l.characterFrames,
    total: l.total,
  };
}
