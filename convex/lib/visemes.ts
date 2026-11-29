// Lip-sync sem binário (frente D5): formas de boca a partir do PCM do TTS (energia, cruzamentos por zero e
// centróide espectral por janela de 20 ms) ou, sem áudio, a partir das letras da fala. Lógica pura: roda no
// Convex (na hora do TTS), no navegador e no vitest. Saída: cues em ms do início da fala, sem formas curtas
// demais (mínimo de 2 quadros a 30 fps).
import type { MouthCue, MouthShape } from "./contracts/character";

export const CUE_MIN_MS = 67; // 2 quadros a 30 fps
const WINDOW_MS = 20;

/** Amostras (−1..1, mono) e taxa de um WAV PCM 16 bits; null se não for WAV PCM 16. */
export function wavSamples(bytes: Uint8Array): { samples: Float32Array; sampleRate: number } | null {
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (bytes.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  let rate = 0;
  let channels = 1;
  let bits = 16;
  while (at + 8 <= bytes.byteLength) {
    const id = tag(at);
    let size = view.getUint32(at + 4, true);
    if (id === "fmt " && at + 24 <= bytes.byteLength) {
      channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
      bits = view.getUint16(at + 22, true);
    } else if (id === "data" && rate) {
      if (bits !== 16) return null;
      if (size === 0 || size === 0xffffffff || at + 8 + size > bytes.byteLength) size = bytes.byteLength - at - 8;
      const frames = Math.floor(size / (2 * channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) samples[i] = view.getInt16(at + 8 + i * 2 * channels, true) / 32768;
      return { samples, sampleRate: rate };
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/** FFT radix-2 in-place (re, im de tamanho potência de 2). */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

export type VisemeFeatures = {
  /** Energia normalizada (0..1, pelo percentil 95 da fala). */
  energy: number;
  /** Cruzamentos por zero por amostra (0..1). */
  zcr: number;
  /** Centróide da banda de formantes (300 Hz–4 kHz), Hz: vogais fechadas/arredondadas embaixo, "i/e" em cima. */
  centroid: number;
  /** Fração da energia acima de 4 kHz (fricativas: s, x, f). */
  highRatio: number;
};

/** Características por janela de 20 ms. */
export function visemeFeatures(samples: Float32Array, sampleRate: number): VisemeFeatures[] {
  const win = Math.max(64, Math.round((sampleRate * WINDOW_MS) / 1000));
  let n = 1;
  while (n < win) n <<= 1;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const raw: Array<Omit<VisemeFeatures, "energy"> & { rms: number }> = [];
  const binHz = sampleRate / n;
  for (let start = 0; start + win <= samples.length; start += win) {
    let sum = 0;
    let zc = 0;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < win; i++) {
      const x = samples[start + i];
      sum += x * x;
      if (i && (x >= 0) !== (samples[start + i - 1] >= 0)) zc++;
      re[i] = x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1))); // Hann
    }
    fft(re, im);
    let low = 0;
    let lowW = 0;
    let lowB = 0;
    let high = 0;
    for (let k = 1; k < n / 2; k++) {
      const hz = k * binHz;
      const p = re[k] * re[k] + im[k] * im[k];
      if (hz < 4000) {
        low += p;
        // Centróide sem a fundamental (abaixo de 300 Hz): os formantes é que distinguem as vogais.
        if (hz >= 300) {
          lowW += p * hz;
          lowB += p;
        }
      } else high += p;
    }
    raw.push({ rms: Math.sqrt(sum / win), zcr: zc / win, centroid: lowB > 0 ? lowW / lowB : 0, highRatio: low + high > 0 ? high / (low + high) : 0 });
  }
  const sorted = raw.map((r) => r.rms).sort((a, b) => a - b);
  const peak = sorted[Math.floor(sorted.length * 0.95)] || 1;
  return raw.map(({ rms, ...rest }) => ({ ...rest, energy: Math.min(1, rms / peak) }));
}

/** Limiares do centróide relativos à própria voz (percentis das janelas sonoras): vale para voz grave e aguda. */
export type VoiceRange = { low: number; high: number };

export function voiceRange(feats: VisemeFeatures[]): VoiceRange {
  const c = feats.filter((f) => f.energy >= 0.2 && f.highRatio < 0.35).map((f) => f.centroid).sort((a, b) => a - b);
  if (c.length < 5) return { low: 650, high: 1500 };
  let low = c[Math.floor(c.length * 0.3)];
  let high = c[Math.floor(c.length * 0.72)];
  // Voz monótona (ou fala de uma vogal só): abre a faixa para não tremer entre "o" e "ei".
  if (high - low < 400) {
    const mid = (low + high) / 2;
    low = mid - 200;
    high = mid + 200;
  }
  return { low, high };
}

/** Forma de boca de uma janela (regras simples e previsíveis). */
export function classifyWindow(f: VisemeFeatures, range: VoiceRange = { low: 650, high: 1500 }): MouthShape {
  if (f.energy < 0.05) return "repouso";
  // Fricativas: muita energia em agudos e muitos cruzamentos por zero.
  if (f.highRatio > 0.35 || (f.zcr > 0.28 && f.energy < 0.45)) return f.highRatio > 0.6 && f.energy < 0.3 ? "fv" : "entreaberta";
  // Murmúrio de nasal/bilabial (m, b, n): pouca energia, sem agudos.
  if (f.energy < 0.16) return "fechada";
  if (f.centroid <= range.low) return f.energy >= 0.4 ? "o" : "entreaberta"; // o, u: formantes baixos
  if (f.centroid >= range.high) return "ei"; // i, e: segundo formante alto
  return f.energy >= 0.6 ? "aberta" : "entreaberta";
}

/** Sequência de formas por janela → cues em ms, com suavização (mediana de 3) e mínimo de 2 quadros. */
export function cuesFromShapes(shapes: MouthShape[], stepMs: number, totalMs: number): MouthCue[] {
  // Mediana de 3 em rótulos: um vizinho diferente isolado entre dois iguais vira o igual.
  const sm = shapes.map((s, i) => (i > 0 && i < shapes.length - 1 && shapes[i - 1] === shapes[i + 1] ? shapes[i - 1] : s));
  const segs: MouthCue[] = [];
  for (const [i, s] of sm.entries()) if (!segs.length || segs[segs.length - 1].s !== s) segs.push({ t: Math.round(i * stepMs), s });
  return enforceMinimum(segs, totalMs);
}

/**
 * Tira formas mais curtas que CUE_MIN_MS e fecha a boca no fim. Uma forma curta isolada é absorvida pela
 * anterior; uma sequência de formas curtas que soma ≥ 2 quadros vira a forma dominante dela (tremido vira
 * uma forma só, sem sumir com a fala).
 */
export function enforceMinimum(segs: MouthCue[], totalMs: number): MouthCue[] {
  const out: MouthCue[] = [];
  const push = (c: MouthCue) => {
    if (out.length && out[out.length - 1].s === c.s) return;
    if (out.length && out[out.length - 1].t === c.t) out.pop();
    if (out.length && out[out.length - 1].s === c.s) return;
    out.push(c);
  };
  let run: Array<{ t: number; s: MouthShape; d: number }> = [];
  const flush = () => {
    if (!run.length) return;
    const total = run.reduce((a, r) => a + r.d, 0);
    if (total >= CUE_MIN_MS || !out.length) {
      const by = new Map<MouthShape, number>();
      for (const r of run) by.set(r.s, (by.get(r.s) ?? 0) + r.d);
      const s = [...by.entries()].sort((a, b) => b[1] - a[1])[0][0];
      push({ t: run[0].t, s });
    }
    run = [];
  };
  for (let i = 0; i < segs.length; i++) {
    const end = i + 1 < segs.length ? segs[i + 1].t : totalMs;
    const d = end - segs[i].t;
    if (d < CUE_MIN_MS) {
      run.push({ t: segs[i].t, s: segs[i].s, d });
      continue;
    }
    flush();
    push({ t: segs[i].t, s: segs[i].s });
  }
  flush();
  // A forma vinda de um tremido pode ter ficado curta diante da seguinte: segunda passada simples.
  const clean: MouthCue[] = [];
  for (let i = 0; i < out.length; i++) {
    const end = i + 1 < out.length ? out[i + 1].t : totalMs;
    if (end - out[i].t < CUE_MIN_MS && i + 1 < out.length) {
      if (!clean.length) out[i + 1] = { ...out[i + 1], t: out[i].t };
      continue;
    }
    if (clean.length && clean[clean.length - 1].s === out[i].s) continue;
    clean.push(out[i]);
  }
  if (clean.length && clean[0].t > 0) clean.unshift({ t: 0, s: "repouso" });
  if (!clean.length || clean[clean.length - 1].s !== "repouso") clean.push({ t: Math.max(totalMs, (clean[clean.length - 1]?.t ?? 0) + CUE_MIN_MS), s: "repouso" });
  return clean;
}

/** Cues da voz a partir do WAV do TTS. Sem WAV legível: []. */
export function mouthCuesFromWav(wav: Uint8Array): MouthCue[] {
  const pcm = wavSamples(wav);
  if (!pcm || pcm.samples.length < pcm.sampleRate * 0.1) return [];
  const feats = visemeFeatures(pcm.samples, pcm.sampleRate);
  const totalMs = Math.round((pcm.samples.length / pcm.sampleRate) * 1000);
  const range = voiceRange(feats);
  return cuesFromShapes(feats.map((f) => classifyWindow(f, range)), WINDOW_MS, totalMs);
}

// ---------- sem áudio: pelas letras ----------

const VOWEL = /[aeiouáàâãéêíóôõúü]/;
function vowelShape(v: string): MouthShape {
  if (/[aáàâã]/.test(v)) return "aberta";
  if (/[oóôõuúü]/.test(v)) return "o";
  return "ei";
}

/**
 * Cues pelas letras (voz "nenhuma" ou áudio antigo sem cues): a fala ocupa `totalMs`; cada palavra recebe
 * tempo pelo número de sílabas; cada sílaba abre na forma da vogal, com bilabial (m/b/p) fechando e f/v
 * mordendo o lábio antes dela; boca em repouso entre as palavras (últimos 15% de cada uma).
 */
export function mouthCuesFromText(text: string, totalMs: number): MouthCue[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length || totalMs <= 0) return [];
  const sylls = words.map((w) => w.toLowerCase().match(/[^aeiouáàâãéêíóôõúü]*[aeiouáàâãéêíóôõúü]+/g) ?? [w.toLowerCase()]);
  const weights = sylls.map((s) => s.length + 0.6);
  const sum = weights.reduce((a, b) => a + b, 0);
  const segs: MouthCue[] = [];
  let acc = 0;
  for (const [i, word] of sylls.entries()) {
    const from = (acc / sum) * totalMs;
    acc += weights[i];
    const to = (acc / sum) * totalMs;
    const body = (to - from) * 0.85;
    const per = body / word.length;
    word.forEach((syl, k) => {
      const t0 = from + k * per;
      const onset = syl.match(/^[^aeiouáàâãéêíóôõúü]*/)?.[0] ?? "";
      const vowel = syl.slice(onset.length).match(VOWEL)?.[0] ?? "e";
      if (/[mbp]/.test(onset)) segs.push({ t: Math.round(t0), s: "fechada" });
      else if (/[fv]/.test(onset)) segs.push({ t: Math.round(t0), s: "fv" });
      else if (/[sxzç]|ch/.test(onset)) segs.push({ t: Math.round(t0), s: "entreaberta" });
      const consonant = segs.length && segs[segs.length - 1].t === Math.round(t0);
      segs.push({ t: Math.round(t0 + (consonant ? Math.min(per * 0.35, 90) : 0)), s: vowelShape(vowel) });
    });
    segs.push({ t: Math.round(from + body), s: "repouso" });
  }
  return enforceMinimum(segs, totalMs);
}

// ---------- consulta (Reel) ----------

/** Forma no instante `ms` (busca binária). Antes da primeira cue/fora: repouso. */
export function shapeAtMs(cues: MouthCue[], ms: number): MouthShape {
  if (!cues.length || ms < cues[0].t) return "repouso";
  let lo = 0;
  let hi = cues.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cues[mid].t <= ms) lo = mid;
    else hi = mid - 1;
  }
  return cues[lo].s;
}

/** Abertura (0..1) de cada forma: balanço da cabeça e boca 0..1 do resto do Reel. */
export const SHAPE_OPEN: Record<MouthShape, number> = { repouso: 0, fechada: 0.05, fv: 0.3, entreaberta: 0.35, ei: 0.55, o: 0.6, aberta: 1 };

/**
 * Forma a partir do envelope (áudio antigo, sem cues): as letras dão a vogal; o volume decide se a boca
 * está fechada (silêncio), pouco aberta ou na forma da letra.
 */
export function shapeFromEnvelope(level: number, textShape: MouthShape): MouthShape {
  if (level < 0.06) return "repouso";
  if (level < 0.3) return textShape === "fechada" || textShape === "fv" ? textShape : "entreaberta";
  return textShape === "repouso" ? "entreaberta" : textShape;
}

/** Forma substituta quando o kit não tem a pedida (do mais parecido ao mais neutro). */
export const SHAPE_FALLBACK: Record<MouthShape, MouthShape[]> = {
  repouso: [],
  fechada: ["repouso"],
  entreaberta: ["ei", "aberta", "repouso"],
  aberta: ["entreaberta", "o", "ei"],
  o: ["aberta", "entreaberta"],
  ei: ["entreaberta", "aberta"],
  fv: ["entreaberta", "fechada"],
};
