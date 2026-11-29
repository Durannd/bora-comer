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
