// Linha do tempo do Reel com o personagem (lógica pura, testável): a MESMA função dá a duração do preview
// (Player), do MP4 no navegador e do render no servidor — se um deles calculasse diferente, os vídeos
// sairiam com tamanhos diferentes. Também: tempo de fala, legenda palavra a palavra e boca sem áudio.
import { CHARACTER_HOOK_MAX_MS, CHARACTER_MAX_SCREEN_SHARE, type CharacterLine, type NarrationBlock } from "./contracts/character";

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

export type TimelineTake = {
  start: number;
  end: number;
  hint?: string;
  /** Texto do corte na tela (a narração do corte só toca se ainda bater com ele). */
  overlay?: string;
  /** Foto narrada dura a fala; vídeo nunca encolhe. */
  kind?: "image" | "video";
};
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
/** (V1) Trecho da narração contínua: `blockIndex` aponta para o bloco de entrada (`narration[i]`). */
export type NarrationWindow = { from: number; frames: number; blockIndex: number; slot: NarrationBlock["slot"]; takeIndex?: number };

export type ReelTimeline = {
  /** Cortes (cada um começa onde o anterior termina; a transição desenha por cima). */
  items: TimelineItem[];
  /** Cartão final (CTA) depois dos cortes; frames = 0 quando não há chamada. */
  cta: { from: number; frames: number };
  hook: CharacterWindow | null;
  pips: PipWindow[];
  /** Fala do personagem no cartão final (dentro de `cta`). */
  ctaLine: CharacterWindow | null;
  /** (V1) Narração que lê a tela quando o personagem não está falando (nunca sobrepõe as falas dele). */
  narration: NarrationWindow[];
  /** Quadros com o personagem na tela (para o teto de 35%). */
  characterFrames: number;
  total: number;
};

/** Bloco de narração como a linha do tempo precisa: só conta com áudio (`audioMs` > 0). */
export type TimelineNarration = Pick<NarrationBlock, "slot" | "takeIndex" | "source"> & { audioMs?: number };

export type ReelTimelineInput = {
  takes: TimelineTake[];
  /** Texto da chamada final: vazio = sem cartão final. */
  cta?: string;
  /** Gancho na tela (para conferir se a narração do gancho ainda bate com ele). */
  hook?: string;
  /** Falas do personagem (já filtradas pelas aparições ligadas). */
  lines?: CharacterLine[];
  /** (V1) Narração contínua (blocos com áudio); sem ela a linha do tempo é a de antes. */
  narration?: TimelineNarration[];
};

const msToFrames = (ms: number, fps: number) => Math.round((ms / 1000) * fps);

/** Pausa entre dois blocos de voz no mesmo corte (≈ 200 ms: não emenda palavras). */
export const VOICE_PAUSE_FRAMES = 6;
/** A narração do corte começa este tanto depois do corte (junto com a legenda). */
export const NARRATION_LEAD_FRAMES = 4;
/**
 * Respiro depois da narração antes do próximo corte: o que faltar para a pausa mínima (+1 quadro) depois
 * do atraso de quem fala no próximo corte (narração: 4 quadros → 3 de respiro ≈ 230 ms no total; PiP ou
 * fala do CTA, que entram a 0,35 s: nenhum, ≈ 370 ms no total).
 */
export const narrationTail = (nextLead: number) => Math.max(0, VOICE_PAUSE_FRAMES + 1 - nextLead);
/** Narração da chamada final mais longa que isso não toca (o cartão final é curto). */
export const CTA_NARRATION_MAX_MS = 5000;
/** Volume do som original dos vídeos enquanto alguém fala (ducking). */
export const DUCK_VOLUME = 0.25;

/** Mínimo de leitura confortável de um texto na tela (corte narrado nunca fica mais curto que isso). */
export function readingFloorFrames(text: string, fps = REEL_FPS): number {
  return Math.round(Math.max(1.2, 0.5 + 0.22 * wordsOf(text).length) * fps);
}

const sameText = (a: string | undefined, b: string | undefined) =>
  (a ?? "").replace(/\s+/g, " ").trim().toLowerCase() === (b ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Monta a linha do tempo inteira. Regras do personagem (anti-pitoresco):
 * - gancho abre o vídeo em ≤ 3 s; o 1º corte ganha tempo para a foto aparecer depois da fala;
 * - PiP só a partir do 2º corte, 1 fala por corte, até 2 falas;
 * - personagem na tela ≤ 35% do vídeo: corta primeiro os PiPs (do último para o primeiro), depois a fala
 *   do CTA; o gancho só sai se sozinho passar do teto (com áudio não dá para encurtar a fala).
 * (V1) Narração contínua: lê o texto da tela quando o personagem não fala — gancho (se ele não abre), o
 * texto de cada corte (depois do PiP, quando há) e a chamada (se ele não fala nela). Blocos em fila, nunca
 * sobrepostos, com pausa curta entre eles. Corte de foto narrado dura a fala (com mínimo de leitura); corte
 * de vídeo nunca encolhe. Passou de 60 s: sai a narração dos últimos cortes e, se preciso, os últimos cortes.
 * Bloco cujo `source` não bate mais com a tela (o dono editou o texto) não toca.
 */
export function buildReelTimeline({ takes, cta = "", hook = "", lines = [], narration = [] }: ReelTimelineInput, fps = REEL_FPS): ReelTimeline {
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

  // Narração: só blocos com áudio e que ainda batem com o texto da tela.
  const narrFrames = narration.map((b) => (b.audioMs && b.audioMs > 0 ? msToFrames(b.audioMs, fps) : 0));
  const findBlock = (ok: (b: TimelineNarration) => boolean) => narration.findIndex((b, i) => narrFrames[i] > 0 && ok(b));
  const hookNarr = hook.trim() ? findBlock((b) => b.slot === "gancho" && sameText(b.source, hook)) : -1;
  const ctaNarr = cta.trim() ? findBlock((b) => b.slot === "cta" && sameText(b.source, cta) && (b.audioMs ?? 0) <= CTA_NARRATION_MAX_MS) : -1;
  const takeNarr = new Map<number, number>();
  for (const [i] of base.items.entries()) {
    const overlay = takes[i]?.overlay ?? "";
    const bi = overlay.trim() ? findBlock((b) => b.slot === "corte" && b.takeIndex === i && sameText(b.source, overlay)) : -1;
    if (bi >= 0) takeNarr.set(i, bi);
  }
  const off = new Set<number>();
  let maxItems = base.items.length;
  const pipLead = Math.round(0.35 * fps);

  const layout = () => {
    const items: TimelineItem[] = [];
    const narr: NarrationWindow[] = [];
    const push = (bi: number, from: number) => {
      const b = narration[bi];
      narr.push({ from, frames: narrFrames[bi], blockIndex: bi, slot: b.slot, ...(b.takeIndex !== undefined ? { takeIndex: b.takeIndex } : {}) });
      return from + narrFrames[bi];
    };
    let from = 0;
    const count = Math.min(maxItems, base.items.length);
    // Atraso de quem fala primeiro no corte seguinte (ou no cartão final).
    const nextLead = (i: number) =>
      i + 1 < count ? (pips.some((p) => p.takeIndex === i + 1) ? pipLead : NARRATION_LEAD_FRAMES) : ctaSpeaks ? pipLead : NARRATION_LEAD_FRAMES;
    for (const [i, it] of base.items.slice(0, count).entries()) {
      let floor = 0;
      // Gancho: a foto do 1º corte aparece por pelo menos 1,2 s depois da fala.
      if (i === 0 && hookFrames) floor = Math.max(floor, hookFrames + Math.round(1.2 * fps));
      // PiP: o corte dura a fala + respiro (entrada/saída do personagem).
      const pip = pips.find((p) => p.takeIndex === i);
      if (pip) floor = Math.max(floor, pip.frames + Math.round(0.7 * fps));
      // Narração deste corte, em fila depois de quem já falou nele.
      let cursor = from + NARRATION_LEAD_FRAMES;
      let voiceEnd = 0;
      if (i === 0 && hookFrames) cursor = hookFrames + VOICE_PAUSE_FRAMES;
      else if (i === 0 && hookNarr >= 0 && !off.has(hookNarr)) {
        voiceEnd = push(hookNarr, 0);
        cursor = voiceEnd + VOICE_PAUSE_FRAMES;
      }
      if (pip) cursor = Math.max(cursor, from + pipLead + pip.frames + VOICE_PAUSE_FRAMES);
      const bi = takeNarr.get(i);
      if (bi !== undefined && !off.has(bi)) voiceEnd = push(bi, cursor);
      let frames = Math.max(it.frames, floor);
      if (voiceEnd) {
        const need = voiceEnd - from + narrationTail(nextLead(i));
        const reading = readingFloorFrames(takes[i]?.overlay ?? "", fps);
        // Foto narrada segue a fala (sem buraco mudo); vídeo nunca encolhe.
        frames = takes[i]?.kind === "image" ? Math.max(need, reading, floor) : Math.max(frames, need);
      }
      items.push({ from, frames });
      from += frames;
    }
    let ctaFrames = 0;
    if (cta.trim()) {
      if (ctaSpeaks) ctaFrames = Math.max(CTA_SECONDS * fps, ctaSpeech + Math.round(0.6 * fps));
      else if (ctaNarr >= 0 && !off.has(ctaNarr)) {
        push(ctaNarr, from + NARRATION_LEAD_FRAMES);
        ctaFrames = Math.max(CTA_SECONDS * fps, NARRATION_LEAD_FRAMES + narrFrames[ctaNarr] + Math.round(0.5 * fps));
      } else ctaFrames = CTA_SECONDS * fps;
    }
    const total = Math.max(1, from + ctaFrames);
    const pipFrames = pips.reduce((s, p) => s + p.frames + Math.round(0.4 * fps), 0);
    const ctaChar = ctaSpeaks ? ctaFrames : 0;
    // Gancho: conta também a saída (o personagem encolhe e sai em ~8 quadros).
    const hookChar = hookFrames ? hookFrames + 8 : 0;
    return { items, ctaFrom: from, ctaFrames, total, narr, characterFrames: hookChar + pipFrames + ctaChar };
  };

  let l = layout();
  // Teto de 60 s: primeiro sai a narração dos últimos cortes (gancho e chamada ficam), depois os últimos cortes.
  const cap = REEL_MAX_SECONDS * fps;
  const fitCap = () => {
    while (l.total > cap) {
      const last = l.narr.filter((w) => w.slot === "corte").pop();
      if (last) off.add(last.blockIndex);
      else if (maxItems > 1) {
        maxItems--;
        pips = pips.filter((p) => p.takeIndex < maxItems);
      } else break;
      l = layout();
    }
  };
  fitCap();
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
  // Sem a fala do personagem no gancho/CTA a narração assume aquele trecho: confere o teto de novo.
  fitCap();

  const pipWindows: PipWindow[] = pips.map((p, i) => ({
    from: l.items[p.takeIndex].from + pipLead,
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
      ? { from: l.ctaFrom + pipLead, frames: ctaSpeech, line: lines[ctaLineIdx], lineIndex: ctaLineIdx }
      : null,
    narration: l.narr,
    characterFrames: l.characterFrames,
    total: l.total,
  };
}

export type VoiceWindow = { from: number; frames: number; kind: "personagem" | "narracao" };

/** Todos os trechos com voz (personagem + narração), em ordem: base do ducking e dos testes de sobreposição. */
export function voiceWindows(tl: Pick<ReelTimeline, "hook" | "pips" | "ctaLine" | "narration">): VoiceWindow[] {
  const out: VoiceWindow[] = [];
  for (const w of [tl.hook, ...tl.pips, tl.ctaLine]) if (w) out.push({ from: w.from, frames: w.frames, kind: "personagem" });
  for (const w of tl.narration) out.push({ from: w.from, frames: w.frames, kind: "narracao" });
  return out.sort((a, b) => a.from - b.from);
}

/** Ducking simples: o som original do vídeo abaixa para DUCK_VOLUME enquanto alguém fala (rampa de 4 quadros). */
export function duckVolume(frame: number, windows: VoiceWindow[], ramp = 4): number {
  let v = 1;
  for (const w of windows) {
    const end = w.from + w.frames;
    const d = frame < w.from ? w.from - frame : frame > end ? frame - end : 0;
    if (d >= ramp) continue;
    v = Math.min(v, DUCK_VOLUME + (1 - DUCK_VOLUME) * (d / ramp));
  }
  return v;
}
