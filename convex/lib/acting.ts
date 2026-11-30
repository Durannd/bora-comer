// Direção de atuação do personagem (frente D5), portada de scripts/expressions/build.py do vídeo de demo:
// a partir do texto da fala, da duração e das pausas (cues de boca), monta a trilha da parte de cima do rosto
// (sobrancelhas, franzir, olhos sorrindo, olhares), acenos, inclinações de cabeça e piscadas. Lógica pura,
// previsível e independente do kit: o Reel troca o estado que o kit não tem pelo mais próximo.
import type { ActingTrack, CharacterLine, MouthCue, UpperState } from "./contracts/character";

const FPS = 30;
/** 0,6 s: nenhuma expressão fica menos que isso. */
export const MIN_HOLD = 18;
const PRIO = { question: 5, problem: 4, emphasis: 3, positive: 3, bias: 2.5, glance: 2 } as const;

// Léxico genérico de pequeno comércio (por regra; fácil de ajustar). Frases em minúsculas, sem pontuação.
const EMPHASIS = ["zero", "nada", "tudo", "todo dia", "cada", "só", "nunca", "sempre", "muito", "demais", "agora", "hoje", "já", "novo", "nova", "único", "única", "mesmo", "pronto", "pronta", "na hora", "de verdade", "sozinho", "sozinha"];
const PROBLEM = ["não tem", "não dá", "nem", "problema", "demora", "demorada", "demorou", "fila", "frio", "fria", "caro", "cara demais", "difícil", "reclama", "reclamando", "chato", "cansado", "cansada", "pior", "esgotou", "acabou"];
const POSITIVE = ["bom", "boa", "gostoso", "gostosa", "delícia", "quentinho", "quentinha", "fresquinho", "fresquinha", "perfeito", "perfeita", "amei", "ama", "adora", "feliz", "bora", "vem", "obrigado", "obrigada", "saboroso", "caprichado", "caprichada", "crocante", "top", "maravilha"];
const GLANCES: UpperState[] = ["olharE", "olharCima", "olharD"];

export const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, "");

function syllables(word: string): number {
  return Math.max(1, word.toLowerCase().match(/[aeiouáàâãéêíóôõúü]+/g)?.length ?? 1);
}

type Span = { a: number; b: number }; // ms

/** Pausas dentro da fala (repouso ≥ 150 ms entre a primeira e a última forma falada). */
export function pausesFromCues(cues: MouthCue[], totalMs: number): { start: number; end: number; pauses: Span[] } {
  const talk = cues.filter((c) => c.s !== "repouso");
  if (!talk.length) return { start: 0, end: totalMs, pauses: [] };
  const start = talk[0].t;
  const lastIdx = cues.lastIndexOf(talk[talk.length - 1]);
  const end = cues[lastIdx + 1]?.t ?? totalMs;
  const pauses: Span[] = [];
  for (let i = 0; i < cues.length; i++) {
    if (cues[i].s !== "repouso" || cues[i].t <= start || cues[i].t >= end) continue;
    const b = cues[i + 1]?.t ?? totalMs;
    if (b - cues[i].t >= 150) pauses.push({ a: cues[i].t, b });
  }
  return { start, end, pauses };
}

/**
 * Tempo de cada palavra: peso por sílabas, distribuído só no tempo de fala (as pausas reais ficam fora);
 * quebras de pontuação puxam a palavra para terminar na pausa mais próxima.
 */
export function wordTimes(words: string[], start: number, end: number, pauses: Span[]): Span[] {
  const w = words.map((x) => syllables(x) + 0.6);
  const total = w.reduce((s, x) => s + x, 0) || 1;
  const pauseMs = pauses.reduce((s, p) => s + (p.b - p.a), 0);
  const speech = Math.max(1, end - start - pauseMs);
  // tempo "falado" → tempo real (pula as pausas)
  const real = (st: number) => {
    let t = start + st;
    for (const p of pauses) if (t >= p.a) t += p.b - p.a;
    return t;
  };
  const out: Span[] = [];
  let acc = 0;
  for (const x of w) {
    const a = real((acc / total) * speech);
    acc += x;
    const b = real((acc / total) * speech - 1e-6);
    out.push({ a, b });
  }
  return out;
}

function find(words: string[], phrase: string): Array<[number, number]> {
  const pw = phrase.split(" ").map(norm);
  const nw = words.map(norm);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + pw.length <= nw.length; i++) if (pw.every((p, k) => nw[i + k] === p)) out.push([i, i + pw.length - 1]);
  return out;
}

/** Frase em caixa alta (≥ 2 letras) ou com exclamação conta como ênfase. */
const shouted = (w: string) => /!$/.test(w) || (w.replace(/[^\p{L}]/gu, "").length >= 2 && w === w.toUpperCase() && /\p{Lu}/u.test(w));

export type ActingInput = {
  text: string;
  /** Duração total da fala (ms). */
  durationMs: number;
  /** Cues de boca (pausas reais). Sem elas, a fala ocupa a duração toda, sem pausas. */
  cues?: MouthCue[];
  expression?: CharacterLine["expression"];
  /** Semente estável (variação de olhares/piscadas entre falas). */
  seed?: number;
};

/** Trilha de atuação de uma fala (ms do início da fala). */
export function buildActing(input: ActingInput): ActingTrack {
  const words = input.text.trim().split(/\s+/).filter(Boolean);
  const dur = Math.max(0, input.durationMs);
  const seed = input.seed ?? words.length;
  const empty: ActingTrack = { track: [{ t: 0, s: "N" }], nods: [], tilts: [], blinks: [] };
  if (!words.length || dur < 300) return empty;
  const F = (ms: number) => Math.round((ms * FPS) / 1000);
  const fromCues = input.cues?.length ? pausesFromCues(input.cues, dur) : null;
  const start = fromCues?.start ?? Math.min(150, dur * 0.05);
  const end = fromCues?.end ?? dur * 0.97;
  const pauses = fromCues?.pauses ?? [];
  const times = wordTimes(words, start, end, pauses);
  const iv: Array<{ f0: number; f1: number; s: UpperState; p: number }> = [];
  const nods: number[] = [];
  const tilts: Array<{ a: number; b: number }> = [];

  // Pergunta: das 3 últimas palavras até 0,55 s depois → sobrancelha (uma) e inclinação de cabeça.
  let qstart = 0;
  words.forEach((x, k) => {
    if (x.endsWith("?")) {
      const a = Math.max(qstart, k - 3);
      // Pergunta logo no começo da fala: o início não pode ficar antes do zero (o render recusa tempo negativo).
      const f0 = Math.max(0, F(times[a].a - 100));
      const f1 = F(times[k].b + 550);
      iv.push({ f0, f1, s: "pergunta", p: PRIO.question });
      tilts.push({ a: Math.round((f0 * 1000) / FPS), b: Math.round((f1 * 1000) / FPS) });
    }
    if (/[.?!:]$/.test(x)) qstart = k + 1;
  });
  for (const ph of PROBLEM)
    for (const [i, j] of find(words, ph)) iv.push({ f0: F(times[i].a - 120), f1: Math.max(F(times[j].b + 350), F(times[i].a) + 26), s: "franzir", p: PRIO.problem });
  const emph = new Set<number>();
  for (const ph of EMPHASIS) for (const [i] of find(words, ph)) emph.add(i);
  words.forEach((w, i) => shouted(w) && emph.add(i));
  for (const i of emph) {
    const f0 = F(times[i].a - 120);
    iv.push({ f0, f1: Math.max(F(times[i].b + 300), f0 + MIN_HOLD + 2), s: "sobrancelhas", p: PRIO.emphasis });
    nods.push(F(times[i].a));
  }
  for (const ph of POSITIVE)
    for (const [i, j] of find(words, ph)) {
      let e = j;
      while (e < words.length - 1 && !/[.?!,:;]$/.test(words[e])) e++;
      iv.push({ f0: F(times[i].a - 50), f1: F(times[e].b + 700), s: "sorriso", p: PRIO.positive });
      nods.push(F(times[i].a));
    }
  // Expressão da fala (Nina) como tendência: surpreso abre com as sobrancelhas; feliz/piscadinha fecham sorrindo.
  if (input.expression === "surpreso") iv.push({ f0: 0, f1: Math.max(MIN_HOLD + 4, F(times[Math.min(1, words.length - 1)].b)), s: "sobrancelhas", p: PRIO.bias });
  if (input.expression === "feliz" || input.expression === "piscadinha")
    iv.push({ f0: F(times[words.length - 1].a), f1: F(dur) + 45, s: "sorriso", p: PRIO.bias });

  // Pausas: olhar suave de lado/para cima e piscada (a volta do olhar também pisca).
  const blinks: number[] = [];
  pauses.forEach((p, g) => {
    if (p.b - p.a >= 180) {
      const f0 = F(p.a - 50);
      iv.push({ f0, f1: f0 + Math.max(MIN_HOLD, F(Math.min(600, Math.max(400, p.b - p.a + 250)))), s: GLANCES[(g + seed) % GLANCES.length], p: PRIO.glance });
    }
    blinks.push(F(p.a + 40));
  });

  // Achata por prioridade (empate: quem começou depois) e aplica a permanência mínima.
  const last = F(dur) + 30;
  const seq: Array<[number, UpperState]> = [];
  for (let fr = 0; fr < last; fr++) {
    let best: { s: UpperState; p: number; f0: number } | null = null;
    for (const x of iv) if (x.f0 <= fr && fr < x.f1 && (!best || x.p > best.p || (x.p === best.p && x.f0 >= best.f0))) best = x;
    const s = best?.s ?? "N";
    if (!seq.length || seq[seq.length - 1][1] !== s) seq.push([fr, s]);
  }
  const pr: Partial<Record<UpperState, number>> = { N: 0 };
  for (const x of iv) pr[x.s] = Math.max(pr[x.s] ?? 0, x.p);
  let n = 1;
  while (n < seq.length) {
    const nxt = seq[n + 1]?.[0] ?? last;
    if (nxt - seq[n][0] >= MIN_HOLD) {
      n++;
      continue;
    }
    const nxt2 = seq[n + 2]?.[0] ?? last;
    if ((pr[seq[n][1]] ?? 0) >= 2 && n + 1 < seq.length && nxt2 - (seq[n][0] + MIN_HOLD) >= MIN_HOLD) {
      seq[n + 1][0] = seq[n][0] + MIN_HOLD; // expressão importante: empurra a próxima
      n++;
    } else {
      seq.splice(n, 1); // curta/irrelevante: a anterior continua
      if (n < seq.length && seq[n][1] === seq[n - 1][1]) seq.splice(n, 1);
    }
  }
  // Piscadas de base a cada 2,5–4,5 s, sem duas em menos de 1,2 s; pisca na volta de um olhar.
  for (let t = F(start) + 45, k = 0; t < last; k++) {
    blinks.push(t);
    t += 75 + ((k * 37 + seed * 13) % 60);
  }
  seq.forEach(([, s], i) => {
    if (s.startsWith("olhar")) blinks.push((seq[i + 1]?.[0] ?? last) - 1);
  });
  const kept: number[] = [];
  for (const b of blinks.sort((a, b) => a - b)) if (b >= 0 && b < last && (!kept.length || b - kept[kept.length - 1] >= 36)) kept.push(b);
  const nodsK = [...new Set(nods)].sort((a, b) => a - b).filter((x, i, arr) => i === 0 || x - arr[i - 1] >= 20);
  const ms = (f: number) => Math.round((f * 1000) / FPS);
  return {
    track: seq.map(([f, s]) => ({ t: ms(f), s })),
    nods: nodsK.map(ms),
    tilts,
    blinks: kept.map(ms),
  };
}

// ---------- consulta (Reel) ----------

/** Estado substituto quando o kit não tem o pedido. */
export const UPPER_FALLBACK: Record<UpperState, UpperState[]> = {
  N: [],
  sobrancelhas: ["pergunta"],
  pergunta: ["sobrancelhas"],
  franzir: [],
  sorriso: ["semicerrado"],
  semicerrado: [],
  olharE: [],
  olharD: [],
  olharCima: ["sobrancelhas"],
};

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
/** Ease mais macio (velocidade e aceleração zero nas pontas): movimento de cabeça. */
const smoother = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (6 * t - 15) + 10);
};

/** Aceno: desce e volta em ~0,45 s (sin², sem tranco no começo nem no fim). */
export const NOD_S = 0.45;
/** Entrada/saída da inclinação de cabeça na pergunta. */
export const TILT_RAMP_S = 0.45;

/** Aceno (0..1) e inclinação (0..1) no quadro, com curvas suaves (derivada zero nas pontas). */
export function headAt(acting: ActingTrack, frame: number, fps: number): { nod: number; tilt: number } {
  const f = (ms: number) => (ms * fps) / 1000;
  const nodLen = NOD_S * fps;
  let nod = 0;
  for (const n of acting.nods) {
    const d = frame - f(n);
    if (d > 0 && d < nodLen) nod = Math.max(nod, Math.sin((Math.PI * d) / nodLen) ** 2);
  }
  const ramp = TILT_RAMP_S * fps;
  const lead = 0.27 * fps;
  let tilt = 0;
  for (const { a, b } of acting.tilts) {
    const fa = f(a) - lead;
    const fb = f(b) + lead;
    if (frame > fa && frame < fb) tilt = Math.max(tilt, Math.min(smoother((frame - fa) / ramp), smoother((fb - frame) / ramp)));
  }
  return { nod, tilt };
}

/** Piscada (0 aberto … 1 fechado) `d` quadros depois do início: fecha em 2, fica 1 fechado e abre em 3, com ease. */
export function blinkCurve(d: number): number {
  if (d < 0) return 0;
  if (d < 2) return smooth((d + 1) / 2);
  if (d < 3) return 1;
  return 1 - smooth((d - 2) / 3);
}

/** Piscada da trilha (0..1, blinkCurve) no quadro. */
export function actingBlinkAt(acting: ActingTrack, frame: number, fps: number): number {
  let v = 0;
  for (const b of acting.blinks) {
    const d = Math.floor(frame - (b * fps) / 1000);
    if (d >= 0 && d < 6) v = Math.max(v, blinkCurve(d));
  }
  return v;
}
