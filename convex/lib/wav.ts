// Áudio do TTS (lógica pura): o Gemini TTS devolve WAV pronto (Interactions API, padrão atual) ou PCM cru
// 16-bit mono 24 kHz (modelos antigos / AUDIO_L16). `ensureWav` aceita os dois e mede a duração pelo
// bloco de dados. Testado em tests/character.test.ts.

export const TTS_SAMPLE_RATE = 24000;

/** Cabeçalho RIFF/WAVE de 44 bytes + PCM (16-bit little-endian). */
export function pcmToWav(pcm: Uint8Array, sampleRate = TTS_SAMPLE_RATE, channels = 1, bitsPerSample = 16): Uint8Array {
  const out = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[offset + i] = s.charCodeAt(i);
  };
  const blockAlign = (channels * bitsPerSample) / 8;
  ascii(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // tamanho do bloco fmt
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  ascii(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  out.set(pcm, 44);
  return out;
}

const tag = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** Lê formato e tamanho do bloco de dados de um WAV (percorre os chunks; null se não for WAV). */
export function readWav(bytes: Uint8Array): { sampleRate: number; channels: number; bitsPerSample: number; dataBytes: number } | null {
  if (bytes.byteLength < 12 || tag(bytes, 0) !== "RIFF" || tag(bytes, 8) !== "WAVE") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  let fmt: { sampleRate: number; channels: number; bitsPerSample: number } | null = null;
  while (at + 8 <= bytes.byteLength) {
    const id = tag(bytes, at);
    let size = view.getUint32(at + 4, true);
    if (id === "fmt " && at + 24 <= bytes.byteLength) {
      fmt = {
        channels: view.getUint16(at + 10, true),
        sampleRate: view.getUint32(at + 12, true),
        bitsPerSample: view.getUint16(at + 22, true),
      };
    } else if (id === "data" && fmt) {
      // Streaming às vezes grava 0 ou 0xFFFFFFFF no tamanho: usa o que sobrou do arquivo.
      if (size === 0 || size === 0xffffffff || at + 8 + size > bytes.byteLength) size = bytes.byteLength - at - 8;
      return { ...fmt, dataBytes: size };
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/** Duração em ms do PCM. */
export function pcmDurationMs(dataBytes: number, sampleRate = TTS_SAMPLE_RATE, channels = 1, bitsPerSample = 16): number {
  const bytesPerSecond = (sampleRate * channels * bitsPerSample) / 8;
  return bytesPerSecond > 0 ? Math.round((dataBytes / bytesPerSecond) * 1000) : 0;
}

/** WAV pronto para tocar/guardar + duração, venha WAV (passa direto) ou PCM cru (ganha cabeçalho). */
export function ensureWav(bytes: Uint8Array, sampleRate = TTS_SAMPLE_RATE): { wav: Uint8Array; ms: number } {
  const info = readWav(bytes);
  if (info) return { wav: bytes, ms: pcmDurationMs(info.dataBytes, info.sampleRate, info.channels, info.bitsPerSample) };
  // PCM 16-bit precisa de número par de bytes.
  const pcm = bytes.byteLength % 2 ? bytes.subarray(0, bytes.byteLength - 1) : bytes;
  return { wav: pcmToWav(pcm, sampleRate), ms: pcmDurationMs(pcm.byteLength, sampleRate) };
}

/** Taxa de amostragem de um mimeType "audio/L16;codec=pcm;rate=24000" (padrão 24 kHz). */
export function rateFromMime(mime: string | undefined): number {
  const m = /rate=(\d+)/i.exec(mime ?? "");
  const n = m ? Number(m[1]) : TTS_SAMPLE_RATE;
  return Number.isFinite(n) && n > 0 ? n : TTS_SAMPLE_RATE;
}

/** Início e tamanho do bloco "data" de um WAV PCM 16-bit mono (null para outros formatos). */
function monoPcm16(bytes: Uint8Array): { at: number; size: number; sampleRate: number } | null {
  const info = readWav(bytes);
  if (!info || info.bitsPerSample !== 16 || info.channels !== 1) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  while (at + 8 <= bytes.byteLength) {
    const size = view.getUint32(at + 4, true);
    if (tag(bytes, at) === "data") return { at: at + 8, size: info.dataBytes - (info.dataBytes % 2), sampleRate: info.sampleRate };
    at += 8 + size + (size % 2);
  }
  return null;
}

/**
 * (V1) Corta o silêncio do começo e do fim da fala do TTS (mantém `keepMs` de margem): a pausa entre blocos
 * da narração passa a ser a que a linha do tempo planejou, sem somar o silêncio que o modelo devolve.
 * Fora de PCM 16-bit mono, ou sem nada acima do limiar, devolve o WAV como veio.
 */
export function trimWavSilence(bytes: Uint8Array, keepMs = 60, threshold = 300): { wav: Uint8Array; ms: number } {
  const pcm = monoPcm16(bytes);
  if (!pcm) return ensureWav(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset + pcm.at, pcm.size);
  const n = pcm.size / 2;
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++)
    if (Math.abs(view.getInt16(i * 2, true)) > threshold) {
      first = i;
      break;
    }
  for (let i = n - 1; i >= 0; i--)
    if (Math.abs(view.getInt16(i * 2, true)) > threshold) {
      last = i;
      break;
    }
  if (first < 0) return ensureWav(bytes);
  const keep = Math.round((keepMs / 1000) * pcm.sampleRate);
  const from = Math.max(0, first - keep);
  const to = Math.min(n, last + 1 + keep);
  if (from === 0 && to === n) return ensureWav(bytes);
  const out = bytes.slice(pcm.at + from * 2, pcm.at + to * 2);
  return { wav: pcmToWav(out, pcm.sampleRate), ms: pcmDurationMs(out.byteLength, pcm.sampleRate) };
}

// ---------- (V2) locução numa chamada só: silêncios, fronteiras e fatias ----------

export type Silence = { fromMs: number; toMs: number };

/**
 * Trechos de silêncio do WAV (PCM 16-bit mono): janelas de `windowMs` com RMS abaixo de `threshold`,
 * agrupadas; só conta silêncio de pelo menos `minMs`. Fora de PCM 16-bit mono: lista vazia.
 */
export function findSilences(bytes: Uint8Array, { minMs = 110, windowMs = 10, threshold = 450 } = {}): Silence[] {
  const pcm = monoPcm16(bytes);
  if (!pcm) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset + pcm.at, pcm.size);
  const n = pcm.size / 2;
  const win = Math.max(1, Math.round((windowMs / 1000) * pcm.sampleRate));
  const out: Silence[] = [];
  let start = -1;
  const msOf = (i: number) => Math.round((i / pcm.sampleRate) * 1000);
  for (let i = 0; i < n; i += win) {
    const end = Math.min(n, i + win);
    let sum = 0;
    for (let j = i; j < end; j++) {
      const s = view.getInt16(j * 2, true);
      sum += s * s;
    }
    const quiet = Math.sqrt(sum / (end - i)) < threshold;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      if (msOf(i - start) >= minMs) out.push({ fromMs: msOf(start), toMs: msOf(i) });
      start = -1;
    }
  }
  if (start >= 0 && msOf(n - start) >= minMs) out.push({ fromMs: msOf(start), toMs: msOf(n) });
  return out;
}

/**
 * Onde cortar a locução em `weights.length` frases: escolhe `weights.length - 1` silêncios internos que
 * maximizam (tamanho do silêncio) − (distância até o ponto esperado), em ordem. O ponto esperado vem de
 * `expectedMs` (fim de cada frase segundo o Gemini ouvindo o áudio) ou, sem ele, da proporção de texto:
 * só o tamanho do silêncio não basta (a vírgula de "olha só, ..." às vezes pausa mais que o fim da frase).
 * O ponto de corte é o meio do silêncio. Devolve null quando não há silêncios suficientes ou quando
 * algum trecho sai muito fora do esperado (aí quem chama usa o fallback de uma síntese por frase).
 */
export function sentenceBoundaries(
  silences: Silence[],
  totalMs: number,
  weights: number[],
  { minRatio = 0.35, maxRatio = 2.6, expectedMs }: { minRatio?: number; maxRatio?: number; expectedMs?: number[] } = {},
): number[] | null {
  const k = weights.length - 1;
  if (k <= 0) return [];
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (!(sum > 0) || !(totalMs > 0)) return null;
  // Fala útil: sem o silêncio da ponta (o trim deixa uma margem).
  const lead = silences.length && silences[0].fromMs <= 5 ? silences[0].toMs : 0;
  const lastSil = silences[silences.length - 1];
  const tail = lastSil && lastSil.toMs >= totalMs - 5 ? lastSil.fromMs : totalMs;
  const inner = silences.filter((s) => s.fromMs > lead && s.toMs < tail);
  if (inner.length < k) return null;
  const span = tail - lead;
  const expected: number[] = [];
  let acc = 0;
  for (let i = 0; i < k; i++) {
    acc += Math.max(0, weights[i]);
    expected.push(lead + (acc / sum) * span);
  }
  // Tempos do Gemini: só valem se vierem em ordem e dentro do áudio.
  const heard = expectedMs?.slice(0, k);
  if (heard && heard.length === k && heard.every((t, i) => Number.isFinite(t) && t > lead && t < tail && (i === 0 || t > heard[i - 1])))
    heard.forEach((t, i) => (expected[i] = t));
  const mid = (s: Silence) => (s.fromMs + s.toMs) / 2;
  // Silêncio longo (fim de frase) vale mais; cada 2 ms de distância do ponto esperado custam 1 ms.
  const score = (s: Silence, b: number) => s.toMs - s.fromMs - 0.5 * Math.abs(mid(s) - expected[b]);
  // DP: best[b][c] = melhor soma usando o silêncio c para a fronteira b.
  const C = inner.length;
  const best: number[][] = Array.from({ length: k }, () => new Array<number>(C).fill(-Infinity));
  const from: number[][] = Array.from({ length: k }, () => new Array<number>(C).fill(-1));
  for (let c = 0; c < C; c++) best[0][c] = score(inner[c], 0);
  for (let b = 1; b < k; b++) {
    let runBest = -Infinity;
    let runIdx = -1;
    for (let c = 0; c < C; c++) {
      if (c - 1 >= 0 && best[b - 1][c - 1] > runBest) {
        runBest = best[b - 1][c - 1];
        runIdx = c - 1;
      }
      if (runIdx >= 0) {
        best[b][c] = runBest + score(inner[c], b);
        from[b][c] = runIdx;
      }
    }
  }
  let c = -1;
  let top = -Infinity;
  for (let i = 0; i < C; i++)
    if (best[k - 1][i] > top) {
      top = best[k - 1][i];
      c = i;
    }
  if (c < 0 || !Number.isFinite(top)) return null;
  const picked: number[] = new Array(k);
  for (let b = k - 1; b >= 0; b--) {
    picked[b] = Math.round(mid(inner[c]));
    c = from[b][c];
  }
  // Confere: cada trecho perto do tamanho esperado pela proporção de texto.
  const edges = [lead, ...picked, tail];
  for (let i = 0; i <= k; i++) {
    const got = edges[i + 1] - edges[i];
    const want = (Math.max(0, weights[i]) / sum) * span;
    if (want > 0 && (got < want * minRatio || got > want * maxRatio)) return null;
  }
  return picked;
}

/** Fatia [fromMs, toMs) de um WAV PCM 16-bit mono, como WAV novo (null fora desse formato). */
export function sliceWav(bytes: Uint8Array, fromMs: number, toMs: number): { wav: Uint8Array; ms: number } | null {
  const pcm = monoPcm16(bytes);
  if (!pcm) return null;
  const n = pcm.size / 2;
  const a = Math.max(0, Math.min(n, Math.round((fromMs / 1000) * pcm.sampleRate)));
  const b = Math.max(a, Math.min(n, Math.round((toMs / 1000) * pcm.sampleRate)));
  const out = bytes.slice(pcm.at + a * 2, pcm.at + b * 2);
  return { wav: pcmToWav(out, pcm.sampleRate), ms: pcmDurationMs(out.byteLength, pcm.sampleRate) };
}

/**
 * Locução inteira → uma fatia por frase (corte no meio do silêncio entre elas, sem o silêncio das
 * pontas de cada fatia). null = não deu para achar as fronteiras com segurança.
 */
export function splitSpeech(bytes: Uint8Array, weights: number[], expectedMs?: number[]): Array<{ wav: Uint8Array; ms: number }> | null {
  const info = ensureWav(bytes);
  if (weights.length === 1) return [trimWavSilence(info.wav)];
  // Fala emendada (o TTS às vezes não pausa entre frases) fica sem silêncios suficientes: null, e quem
  // chama sintetiza frase a frase. Procurar respiros curtos foi testado e cortou frase no lugar errado.
  const cuts = speechCuts(findSilences(info.wav), info.ms, weights, expectedMs);
  if (!cuts) return null;
  const edges = [0, ...cuts, info.ms];
  const out: Array<{ wav: Uint8Array; ms: number }> = [];
  for (let i = 0; i < weights.length; i++) {
    const part = sliceWav(info.wav, edges[i], edges[i + 1]);
    if (!part || part.ms <= 0) return null;
    out.push(trimWavSilence(part.wav));
  }
  return out;
}

function speechCuts(silences: Silence[], totalMs: number, weights: number[], expectedMs: number[] | undefined): number[] | null {
  // Duas estimativas do fim de cada frase (tempos ouvidos pelo Gemini e proporção do texto): fica a que
  // corta em silêncios mais longos (fim de frase pausa mais que vírgula). Os tempos do Gemini às vezes
  // escorregam meio segundo; a proporção erra com frase curta. Uma cobre a outra.
  const pauseAt = (cut: number) => {
    const s = silences.find((x) => x.fromMs <= cut && x.toMs >= cut);
    return s ? s.toMs - s.fromMs : 0;
  };
  const options = [expectedMs ? sentenceBoundaries(silences, totalMs, weights, { expectedMs }) : null, sentenceBoundaries(silences, totalMs, weights)]
    .filter((c): c is number[] => Boolean(c))
    .map((c) => ({ c, score: c.reduce((a, cut) => a + pauseAt(cut), 0) }))
    .sort((a, b) => b.score - a.score);
  return options[0]?.c ?? null;
}
